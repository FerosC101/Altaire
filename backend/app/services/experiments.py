"""Experiment persistence and execution service."""
from __future__ import annotations

import logging
from datetime import datetime, timezone

from sqlalchemy import func
from sqlalchemy.orm import Session

from ..config import settings
from ..core import algorithms as algo
from ..core import experiments as engine
from ..errors import AltairError, NotFoundError
from ..models import Dataset, Experiment, ExperimentMetric, ExperimentModel, Project
from ..tracking import mlflow_tracking

log = logging.getLogger("altair.experiments")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def get_experiment(db: Session, experiment_id: str) -> Experiment:
    row = db.get(Experiment, experiment_id)
    if row is None:
        raise NotFoundError(f"No experiment with id '{experiment_id}'.")
    return row


def create_experiment(
    db: Session,
    *,
    project: Project,
    dataset: Dataset,
    profile: dict,
    candidates: list[str],
    name: str = "",
    iteration: int = 1,
    seed: int | None = None,
    cv_folds: int | None = None,
) -> Experiment:
    """Persist an experiment definition. Nothing is trained here."""
    task = profile.get("task")
    metric, reason = engine.select_primary_metric(task, profile)
    sequence = int(
        db.query(func.coalesce(func.max(Experiment.sequence), 0))
        .filter(Experiment.project_id == project.id).scalar() or 0
    ) + 1

    experiment = Experiment(
        project_id=project.id,
        dataset_id=dataset.id,
        sequence=sequence,
        iteration=iteration,
        name=name or f"Experiment #{sequence:02d}",
        status="queued",
        stage="queued",
        task_type=task,
        primary_metric=metric,
        primary_metric_reason=reason,
        random_seed=seed if seed is not None else settings.experiment_random_seed,
        cv_folds=cv_folds if cv_folds is not None else settings.experiment_cv_folds,
        config={
            "candidates": candidates,
            "target": profile.get("target"),
            "task": task,
            "test_size": 0.2,
        },
    )
    db.add(experiment)
    db.flush()

    for position, key in enumerate(candidates):
        spec = algo.get(key)
        db.add(ExperimentModel(
            experiment_id=experiment.id,
            algorithm_key=key,
            algorithm_name=spec.name if spec else key,
            library=spec.library if spec else "unknown",
            position=position,
            status="queued",
            hyperparameters=dict(spec.hyperparameters) if spec else {},
        ))
    db.commit()
    return experiment


def run_experiment(db: Session, experiment: Experiment, frame, profile: dict) -> dict:
    """Execute the experiment and persist measured metrics. Returns the raw outcome."""
    experiment.status = "running"
    experiment.stage = "starting"
    experiment.progress = 0.0
    experiment.started_at = _now()
    experiment.error = None
    db.commit()

    def progress(pct: float, stage: str) -> None:
        experiment.progress = pct
        experiment.stage = stage
        db.commit()

    candidates = experiment.config.get("candidates", [])
    try:
        outcome = engine.run_experiment(
            frame, profile,
            target=experiment.config.get("target") or profile.get("target"),
            task=experiment.task_type,
            candidates=candidates,
            seed=experiment.random_seed,
            cv_folds=experiment.cv_folds,
            progress=progress,
        )
    except AltairError as exc:
        experiment.status = "failed"
        experiment.stage = "failed"
        experiment.error = exc.message
        experiment.finished_at = _now()
        db.commit()
        raise
    except Exception as exc:  # noqa: BLE001
        log.exception("Experiment %s failed", experiment.id)
        experiment.status = "failed"
        experiment.stage = "failed"
        experiment.error = f"{exc.__class__.__name__}: {exc}"
        experiment.finished_at = _now()
        db.commit()
        raise

    models = {m.algorithm_key: m for m in experiment.models}
    for result in outcome["results"]:
        model = models.get(result.algorithm_key)
        if model is None:
            spec = algo.get(result.algorithm_key)
            model = ExperimentModel(
                experiment_id=experiment.id, algorithm_key=result.algorithm_key,
                algorithm_name=result.algorithm_name, library=result.library,
                position=len(models),
            )
            db.add(model)
            db.flush()
            models[result.algorithm_key] = model

        model.status = result.status
        model.hyperparameters = result.hyperparameters
        model.train_seconds = result.train_seconds
        model.predict_seconds = result.predict_seconds
        model.cv_mean = result.cv_mean
        model.cv_std = result.cv_std
        model.primary_score = result.primary_score
        model.holdout_score = result.holdout_score
        model.rank = outcome["ranks"].get(result.algorithm_key)
        model.error = result.error
        model.extras = result.extras

        db.query(ExperimentMetric).filter_by(experiment_model_id=model.id).delete()
        for metric_name, value in (result.metrics or {}).items():
            if value is None:
                continue
            db.add(ExperimentMetric(
                experiment_model_id=model.id, name=metric_name, value=float(value), split="test",
                higher_is_better=engine.METRIC_DIRECTION.get(metric_name, True),
            ))
        if result.cv_mean is not None:
            db.add(ExperimentMetric(
                experiment_model_id=model.id, name=experiment.primary_metric,
                value=float(result.cv_mean), split="cv", std=result.cv_std,
                higher_is_better=engine.METRIC_DIRECTION.get(experiment.primary_metric, True),
            ))

    experiment.primary_metric = outcome["primary_metric"]
    experiment.primary_metric_reason = outcome["primary_metric_reason"]
    experiment.config = {**(experiment.config or {}),
                         "selection_basis": outcome["selection_basis"],
                         "ranking_agreement": outcome["ranking_agreement"]}
    experiment.preprocessing = outcome["preprocessing"]
    experiment.cv_folds = outcome["cv_folds"]
    experiment.n_train_rows = outcome["n_train_rows"]
    experiment.n_test_rows = outcome["n_test_rows"]
    experiment.duration_ms = outcome["duration_ms"]
    experiment.progress = 1.0
    experiment.stage = "complete"
    experiment.finished_at = _now()
    experiment.status = "complete" if outcome["n_completed"] else "failed"
    if outcome["n_completed"] and (outcome["n_failed"] or outcome["n_skipped"]):
        experiment.status = "partial"
    if not outcome["n_completed"]:
        experiment.error = "No candidate produced a usable score."
    db.commit()
    return outcome


def track_experiment(db: Session, experiment: Experiment) -> dict:
    payload = mlflow_tracking.log_experiment(
        run_name=f"{experiment.name} ({experiment.id[:8]})",
        params={
            "task": experiment.task_type,
            "primary_metric": experiment.primary_metric,
            "cv_folds": experiment.cv_folds,
            "random_seed": experiment.random_seed,
            "n_train_rows": experiment.n_train_rows,
            "n_test_rows": experiment.n_test_rows,
            "target": (experiment.config or {}).get("target"),
        },
        models=[
            {"algorithm": m.algorithm_key, "library": m.library,
             "hyperparameters": m.hyperparameters,
             "metrics": {metric.name: metric.value for metric in m.metrics if metric.split == "test"},
             "cv_mean": m.cv_mean, "cv_std": m.cv_std}
            for m in experiment.models if m.status == "complete"
        ],
        tags={"project_id": experiment.project_id, "iteration": str(experiment.iteration)},
    )
    if payload.get("run_id"):
        experiment.mlflow_run_id = payload["run_id"]
        db.commit()
    payload["summary"] = (
        f"Metrics recorded via {payload.get('backend', 'database')}."
    )
    return payload


def serialize_experiment(experiment: Experiment, *, include_extras: bool = False) -> dict:
    models = []
    for model in sorted(experiment.models, key=lambda m: (m.rank or 999, m.position)):
        metrics = {m.name: m.value for m in model.metrics if m.split == "test"}
        cv = next((m for m in model.metrics if m.split == "cv"), None)
        entry = {
            "id": model.id,
            "algorithm": model.algorithm_key,
            "name": model.algorithm_name,
            "library": model.library,
            "status": model.status,
            "rank": model.rank,
            "hyperparameters": model.hyperparameters,
            "metrics": metrics,
            "cv_mean": model.cv_mean,
            "cv_std": model.cv_std,
            "cv_metric": cv.name if cv else None,
            "train_seconds": model.train_seconds,
            "predict_seconds": model.predict_seconds,
            "primary_score": model.primary_score,
            "holdout_score": model.holdout_score,
            "error": model.error,
        }
        if include_extras:
            entry["extras"] = model.extras
        models.append(entry)

    return {
        "id": experiment.id,
        "project_id": experiment.project_id,
        "dataset_id": experiment.dataset_id,
        "sequence": experiment.sequence,
        "iteration": experiment.iteration,
        "name": experiment.name,
        "status": experiment.status,
        "progress": experiment.progress,
        "stage": experiment.stage,
        "task_type": experiment.task_type,
        "primary_metric": experiment.primary_metric,
        "primary_metric_label": engine.METRIC_LABELS.get(experiment.primary_metric,
                                                         experiment.primary_metric),
        "primary_metric_reason": experiment.primary_metric_reason,
        "higher_is_better": engine.METRIC_DIRECTION.get(experiment.primary_metric, True),
        "metric_directions": engine.METRIC_DIRECTION,
        "metric_labels": engine.METRIC_LABELS,
        "cv_folds": experiment.cv_folds,
        "random_seed": experiment.random_seed,
        "n_train_rows": experiment.n_train_rows,
        "n_test_rows": experiment.n_test_rows,
        "preprocessing": experiment.preprocessing,
        "selection_basis": (experiment.config or {}).get("selection_basis", "cross_validation"),
        "ranking_agreement": (experiment.config or {}).get("ranking_agreement"),
        "duration_ms": experiment.duration_ms,
        "error": experiment.error,
        "mlflow_run_id": experiment.mlflow_run_id,
        "created_at": experiment.created_at.isoformat() if experiment.created_at else None,
        "started_at": experiment.started_at.isoformat() if experiment.started_at else None,
        "finished_at": experiment.finished_at.isoformat() if experiment.finished_at else None,
        "models": models,
    }
