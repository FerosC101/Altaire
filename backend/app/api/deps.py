"""Shared API dependencies and serialisers."""
from __future__ import annotations

from sqlalchemy.orm import Session

from ..errors import NotFoundError
from ..models import Dataset, Experiment, Project, User

# Ownership checks. Another user's record is reported exactly like a missing
# one (404, same message), so ids cannot be probed to learn what exists.


def get_project(db: Session, project_id: str, user: User) -> Project:
    project = db.get(Project, project_id)
    if project is None or project.owner_id != user.id:
        raise NotFoundError(f"No project with id '{project_id}'.").as_http()
    return project


def get_dataset(db: Session, dataset_id: str, user: User) -> Dataset:
    dataset = db.get(Dataset, dataset_id)
    if dataset is None or dataset.project is None or dataset.project.owner_id != user.id:
        raise NotFoundError(f"No dataset with id '{dataset_id}'.").as_http()
    return dataset


def get_experiment(db: Session, experiment_id: str, user: User) -> Experiment:
    experiment = db.get(Experiment, experiment_id)
    if experiment is None or experiment.project is None or experiment.project.owner_id != user.id:
        raise NotFoundError(f"No experiment with id '{experiment_id}'.").as_http()
    return experiment


def serialize_dataset(dataset: Dataset | None, *, include_profile: bool = False) -> dict | None:
    if dataset is None:
        return None
    payload = {
        "id": dataset.id,
        "project_id": dataset.project_id,
        "name": dataset.name,
        "original_filename": dataset.original_filename,
        "size_bytes": dataset.size_bytes,
        "file_format": dataset.file_format,
        "n_rows": dataset.n_rows,
        "n_columns": dataset.n_columns,
        "target_column": dataset.target_column,
        "target_source": dataset.target_source,
        "profiling_status": dataset.profiling_status,
        "profiling_error": dataset.profiling_error,
        "created_at": dataset.created_at.isoformat() if dataset.created_at else None,
    }
    if dataset.profile:
        payload["summary"] = {
            "rows": dataset.profile.n_rows,
            "columns": dataset.profile.n_columns,
            "numerical_features": dataset.profile.n_numerical,
            "categorical_features": dataset.profile.n_categorical,
            "datetime_features": dataset.profile.n_datetime,
            "text_features": dataset.profile.n_text,
            "missing_ratio": dataset.profile.missing_ratio,
            "duplicate_rows": dataset.profile.duplicate_rows,
            "detected_task": dataset.profile.detected_task,
            "task_confidence": dataset.profile.task_confidence,
            "task_reason": dataset.profile.task_reason,
            "imbalance_ratio": dataset.profile.imbalance_ratio,
        }
    if include_profile and dataset.profile:
        profile = dict(dataset.profile.profile or {})
        # Internal keys carry pandas-derived metadata for the engines, not the UI.
        profile.pop("_columns", None)
        profile.pop("_column_outliers", None)
        payload["profile"] = profile
        payload["columns"] = dataset.profile.columns
        payload["correlations"] = dataset.profile.correlations
        payload["warnings"] = dataset.profile.warnings
    return payload


def serialize_project(project: Project, *, include_dataset: bool = True) -> dict:
    final = next((r for r in reversed(sorted(project.recommendations, key=lambda r: r.iteration))
                  if r.stage == "final"), None)
    latest = final or (project.recommendations[-1] if project.recommendations else None)
    return {
        "id": project.id,
        "name": project.name,
        "description": project.description,
        "status": project.status,
        "status_detail": project.status_detail,
        "detected_task": project.detected_task,
        "task_confidence": project.task_confidence,
        "current_iteration": project.current_iteration,
        "is_demo": project.is_demo,
        "created_at": project.created_at,
        "updated_at": project.updated_at,
        "dataset": serialize_dataset(project.active_dataset) if include_dataset else None,
        "experiment_count": len(project.experiments),
        "agent_run_count": len(project.agent_runs),
        "recommendation": {
            "algorithm": latest.algorithm_key,
            "algorithm_name": latest.algorithm_name,
            "library": latest.library,
            "confidence": latest.confidence,
            "stage": latest.stage,
        } if latest else None,
    }
