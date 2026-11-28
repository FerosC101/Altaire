"""Dataset upload and profiling endpoints."""
from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile
from sqlalchemy import desc
from sqlalchemy.orm import Session

from ..config import settings
from ..core import dataset_io
from ..auth import current_user
from ..db import get_db
from ..errors import AltairError, FileTooLargeError, NotFoundError
from ..models import Dataset, Project, User
from ..schemas import TargetUpdate
from ..services import datasets as dataset_service
from ..services import pipeline
from .deps import get_dataset, get_project, serialize_dataset

log = logging.getLogger("altair.api.datasets")
router = APIRouter(prefix="/datasets", tags=["datasets"])

_CHUNK = 1024 * 1024


@router.post("/upload", status_code=201)
async def upload_dataset(
    file: UploadFile = File(...),
    project_id: str = Form(...),
    name: str = Form(default=""),
    target_column: str = Form(default=""),
    auto_analyze: bool = Form(default=False),
    db: Session = Depends(get_db),
    user: User = Depends(current_user),
) -> dict:
    """Accept a CSV upload, store it content-addressed, and start profiling."""
    project = get_project(db, project_id, user)

    # Read with a hard cap so an oversized upload cannot exhaust memory or disk.
    max_bytes = settings.max_upload_mb * 1024 * 1024
    chunks: list[bytes] = []
    total = 0
    while True:
        chunk = await file.read(_CHUNK)
        if not chunk:
            break
        total += len(chunk)
        if total > max_bytes:
            raise FileTooLargeError(
                f"The upload exceeded the {settings.max_upload_mb} MB limit.",
                details={"limit_bytes": max_bytes},
            ).as_http()
        chunks.append(chunk)
    raw = b"".join(chunks)

    try:
        suffix = dataset_io.validate_upload(file.filename or "", file.content_type or "", total)
    except AltairError as exc:
        raise exc.as_http() from exc

    content_hash = dataset_io.hash_bytes(raw)
    path = dataset_service.storage_path_for(content_hash, suffix)
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        path.write_bytes(raw)

    safe_name = dataset_io.sanitize_filename(file.filename or "dataset.csv")
    dataset = Dataset(
        project_id=project.id,
        name=(name.strip() or safe_name)[:200],
        original_filename=safe_name,
        storage_path=str(path),
        content_hash=content_hash,
        size_bytes=total,
        file_format=suffix.lstrip("."),
        target_column=target_column.strip() or None,
        target_source="user" if target_column.strip() else "pending",
        profiling_status="pending",
    )
    db.add(dataset)
    project.status = "profiling"
    project.status_detail = "Profiling the uploaded dataset."
    db.commit()

    # Validate parseability synchronously so the user gets an immediate, useful
    # error instead of a background failure they have to go looking for.
    try:
        dataset_io.load_csv(path, max_rows=1000)
    except AltairError as exc:
        dataset.profiling_status = "failed"
        dataset.profiling_error = exc.message
        project.status = "failed"
        project.status_detail = exc.message
        db.commit()
        raise exc.as_http() from exc

    pipeline.profile_dataset_async(dataset.id, then_analyze=auto_analyze)
    return {**serialize_dataset(dataset), "auto_analyze": auto_analyze}


@router.get("")
def list_datasets(db: Session = Depends(get_db), limit: int = Query(default=20, ge=1, le=100),
                  user: User = Depends(current_user)) -> dict:
    datasets = (db.query(Dataset).join(Project, Dataset.project_id == Project.id)
                .filter(Project.owner_id == user.id)
                .order_by(desc(Dataset.created_at)).limit(limit).all())
    out = []
    for dataset in datasets:
        project = db.get(Project, dataset.project_id)
        out.append({**serialize_dataset(dataset),
                    "project_name": project.name if project else None})
    return {"datasets": out, "count": len(out)}


@router.get("/{dataset_id}")
def get_dataset_detail(dataset_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    return serialize_dataset(get_dataset(db, dataset_id, user))


@router.get("/{dataset_id}/profile")
def get_profile(dataset_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    dataset = get_dataset(db, dataset_id, user)
    payload = serialize_dataset(dataset, include_profile=True)
    if dataset.profile is None:
        payload["profile"] = None
        payload["message"] = (
            f"Profiling is {dataset.profiling_status}."
            if dataset.profiling_status != "failed"
            else f"Profiling failed: {dataset.profiling_error}"
        )
    return payload


@router.get("/{dataset_id}/preview")
def get_preview(dataset_id: str, rows: int = Query(default=20, ge=1, le=100),
                db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    dataset = get_dataset(db, dataset_id, user)
    try:
        frame = dataset_service.load_frame(dataset, max_rows=rows)
    except AltairError as exc:
        raise exc.as_http() from exc
    return {"dataset_id": dataset_id, **dataset_io.peek_head(frame, rows)}


@router.patch("/{dataset_id}/target")
def set_target(dataset_id: str, payload: TargetUpdate, db: Session = Depends(get_db),
               user: User = Depends(current_user)) -> dict:
    """Override the target column and re-profile against it."""
    dataset = get_dataset(db, dataset_id, user)

    target = (payload.target_column or "").strip()
    if target:
        columns = [c["name"] for c in (dataset.profile.columns if dataset.profile else [])]
        if columns and target not in columns:
            raise NotFoundError(
                f"'{target}' is not a column in this dataset.",
                remedy=f"Choose one of: {', '.join(columns[:12])}",
                details={"columns": columns},
            ).as_http()
        dataset.target_column = target
        dataset.target_source = "user"
    else:
        dataset.target_column = None
        dataset.target_source = "pending"
    db.commit()

    pipeline.profile_dataset_async(dataset.id)
    return {**serialize_dataset(dataset), "message": "Re-profiling against the new target."}
