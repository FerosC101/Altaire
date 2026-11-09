"""Dataset ingestion and profiling services."""
from __future__ import annotations

import logging
from pathlib import Path

from sqlalchemy.orm import Session

from ..config import settings
from ..core import dataset_io, profiling
from ..errors import AltairError, NotFoundError, ProfileNotReadyError
from ..models import Dataset, DatasetProfile, Project

log = logging.getLogger("altair.datasets")


def storage_path_for(content_hash: str, suffix: str) -> Path:
    """Content-addressed storage - the client filename never reaches the filesystem."""
    root = Path(settings.storage_dir)
    return root / content_hash[:2] / f"{content_hash}{suffix}"


def get_dataset(db: Session, dataset_id: str) -> Dataset:
    dataset = db.get(Dataset, dataset_id)
    if dataset is None:
        raise NotFoundError(f"No dataset with id '{dataset_id}'.")
    return dataset


def load_frame(dataset: Dataset, *, max_rows: int | None = None):
    return dataset_io.load_csv(dataset.storage_path, max_rows=max_rows).frame


def profile_dataset(db: Session, dataset: Dataset) -> DatasetProfile:
    """Run deterministic profiling and persist the Dataset Profile."""
    dataset.profiling_status = "profiling"
    dataset.profiling_error = None
    db.commit()

    try:
        loaded = dataset_io.load_csv(dataset.storage_path)
        frame = loaded.frame
        requested_target = dataset.target_column if dataset.target_source == "user" else None
        result = profiling.build_profile(
            frame,
            target=requested_target,
            truncated=loaded.truncated,
            source_rows=loaded.total_rows_scanned,
        )
    except AltairError as exc:
        dataset.profiling_status = "failed"
        dataset.profiling_error = exc.message
        db.commit()
        raise
    except Exception as exc:  # noqa: BLE001
        log.exception("Profiling failed for dataset %s", dataset.id)
        dataset.profiling_status = "failed"
        dataset.profiling_error = f"{exc.__class__.__name__}: {exc}"
        db.commit()
        raise

    profile = result["profile"]
    # Column metadata travels with the profile so downstream engines do not
    # have to re-infer types.
    profile["_columns"] = result["columns"]
    profile["_column_outliers"] = [c.get("outliers") for c in result["columns"]]

    existing = dataset.profile
    row = existing or DatasetProfile(dataset_id=dataset.id)
    row.n_rows = profile["rows"]
    row.n_columns = profile["features"]
    row.n_numerical = profile["numerical_features"]
    row.n_categorical = profile["categorical_features"]
    row.n_datetime = profile["datetime_features"]
    row.n_text = profile["text_features"]
    row.missing_ratio = profile["missing_ratio"]
    row.duplicate_rows = profile["duplicate_rows"]
    row.detected_task = profile["task"]
    row.task_confidence = profile["task_confidence"]
    row.task_reason = profile["task_reason"]
    row.target_column = profile["target"]
    row.imbalance_ratio = (profile.get("imbalance") or {}).get("ratio")
    row.profile = profile
    row.columns = result["columns"]
    row.correlations = result["correlations"]
    row.warnings = result["warnings"]
    row.profiling_seconds = profile.get("profiling_seconds", 0.0)
    if existing is None:
        # Assign through the relationship so callers holding this Dataset
        # instance see the new profile without an explicit refresh.
        dataset.profile = row
        db.add(row)

    dataset.n_rows = profile["rows"]
    dataset.n_columns = profile["features"]
    dataset.target_column = profile["target"]
    dataset.target_source = profile["target_source"]
    dataset.profiling_status = "profiled"

    project = db.get(Project, dataset.project_id)
    if project:
        project.detected_task = profile["task"]
        project.task_confidence = profile["task_confidence"]
        if project.status in ("created", "profiling", "failed"):
            project.status = "profiled"
            project.status_detail = (
                f"{profile['task'].replace('_', ' ').title()} detected on target "
                f"'{profile['target']}'." if profile["target"] else "Profiling complete."
            )
    db.commit()
    return row


def require_profile(db: Session, dataset: Dataset) -> DatasetProfile:
    if dataset.profiling_status == "failed":
        raise ProfileNotReadyError(
            f"Profiling failed for this dataset: {dataset.profiling_error}",
            remedy="Fix the dataset and upload it again.",
        )
    if dataset.profile is None or dataset.profiling_status != "profiled":
        raise ProfileNotReadyError(
            "The dataset profile is not ready yet.",
        )
    return dataset.profile
