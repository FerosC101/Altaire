"""Experiment endpoints."""
from __future__ import annotations

import logging
import threading

from fastapi import APIRouter, Depends, Query
from sqlalchemy import desc
from sqlalchemy.orm import Session

from ..core import algorithms as algo
from ..auth import current_user
from ..db import get_db, session_scope
from ..errors import AltairError, NotFoundError, WorkflowStateError
from ..models import Experiment, Project, User
from ..schemas import ExperimentCreate
from ..services import datasets as dataset_service
from ..services import experiments as experiment_service
from .deps import get_experiment, get_project

log = logging.getLogger("altair.api.experiments")
router = APIRouter(prefix="/experiments", tags=["experiments"])


@router.post("", status_code=201)
def create_experiment(payload: ExperimentCreate, db: Session = Depends(get_db),
                      user: User = Depends(current_user)) -> dict:
    """Define an experiment manually. Training happens on POST /experiments/{id}/run."""
    project = get_project(db, payload.project_id, user)
    dataset = project.active_dataset
    if dataset is None:
        raise WorkflowStateError("This project has no dataset.").as_http()
    try:
        profile_row = dataset_service.require_profile(db, dataset)
    except AltairError as exc:
        raise exc.as_http() from exc

    unknown = [c for c in payload.candidates if algo.get(c) is None]
    if unknown:
        raise NotFoundError(
            f"Unknown algorithm(s): {', '.join(unknown)}.",
            remedy="Use GET /api/system/algorithms to list valid algorithm keys.",
            details={"unknown": unknown},
        ).as_http()

    task = profile_row.profile.get("task")
    wrong_task = [c for c in payload.candidates if task not in (algo.get(c).tasks if algo.get(c) else ())]
    if wrong_task:
        raise WorkflowStateError(
            f"These algorithms do not support the detected task '{task}': {', '.join(wrong_task)}.",
            remedy="Choose algorithms whose supported tasks include the detected task.",
        ).as_http()

    experiment = experiment_service.create_experiment(
        db, project=project, dataset=dataset, profile=profile_row.profile,
        candidates=payload.candidates, name=payload.name,
        iteration=project.current_iteration or 1,
        seed=payload.random_seed, cv_folds=payload.cv_folds,
    )
    return experiment_service.serialize_experiment(experiment)


@router.get("")
def list_experiments(
    db: Session = Depends(get_db),
    project_id: str | None = None,
    limit: int = Query(default=25, ge=1, le=100),
    user: User = Depends(current_user),
) -> dict:
    query = (db.query(Experiment).join(Project, Experiment.project_id == Project.id)
             .filter(Project.owner_id == user.id).order_by(desc(Experiment.created_at)))
    if project_id:
        query = query.filter(Experiment.project_id == project_id)
    rows = query.limit(limit).all()
    out = []
    for experiment in rows:
        project = db.get(Project, experiment.project_id)
        payload = experiment_service.serialize_experiment(experiment)
        payload["project_name"] = project.name if project else None
        out.append(payload)
    return {"experiments": out, "count": len(out)}


@router.get("/{experiment_id}")
def get_experiment_detail(experiment_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    experiment = get_experiment(db, experiment_id, user)
    return experiment_service.serialize_experiment(experiment)


@router.get("/{experiment_id}/results")
def get_results(experiment_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    experiment = get_experiment(db, experiment_id, user)
    payload = experiment_service.serialize_experiment(experiment, include_extras=True)
    completed = [m for m in payload["models"] if m["status"] == "complete"]
    payload["comparison"] = {
        "metric": experiment.primary_metric,
        "metric_label": payload["primary_metric_label"],
        "higher_is_better": payload["higher_is_better"],
        "ranking": completed,
        "winner": completed[0] if completed else None,
        "incomplete": [m for m in payload["models"] if m["status"] != "complete"],
    }
    return payload


@router.post("/{experiment_id}/run", status_code=202)
def run_experiment(experiment_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    """Execute a persisted experiment in the background."""
    experiment = get_experiment(db, experiment_id, user)
    if experiment.status == "running":
        return {"started": False, "status": "running",
                "message": "This experiment is already running."}

    project = db.get(Project, experiment.project_id)
    dataset = project.active_dataset if project else None
    if dataset is None:
        raise WorkflowStateError("The experiment's project no longer has a dataset.").as_http()

    experiment.status = "queued"
    experiment.stage = "queued"
    experiment.progress = 0.0
    db.commit()

    def worker() -> None:
        try:
            with session_scope() as worker_db:
                row = worker_db.get(Experiment, experiment_id)
                if row is None:
                    return
                worker_project = worker_db.get(Project, row.project_id)
                worker_dataset = worker_project.active_dataset
                profile_row = worker_dataset.profile
                frame = dataset_service.load_frame(worker_dataset)
                experiment_service.run_experiment(worker_db, row, frame, profile_row.profile)
                experiment_service.track_experiment(worker_db, row)
        except Exception:  # noqa: BLE001 - failure is already recorded on the row
            log.exception("Standalone experiment %s failed", experiment_id)

    threading.Thread(target=worker, name=f"altair-exp-{experiment_id[:8]}", daemon=True).start()
    return {"started": True, "status": "queued", "experiment_id": experiment_id}
