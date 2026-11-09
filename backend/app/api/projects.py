"""Project endpoints."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy import desc
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Project
from ..schemas import ProjectCreate, ProjectUpdate
from ..services import reports as report_service
from .deps import get_project, serialize_project

router = APIRouter(prefix="/projects", tags=["projects"])


@router.post("", status_code=201)
def create_project(payload: ProjectCreate, db: Session = Depends(get_db)) -> dict:
    project = Project(name=payload.name, description=payload.description, status="created",
                      status_detail="Awaiting dataset upload.")
    db.add(project)
    db.commit()
    return serialize_project(project)


@router.get("")
def list_projects(
    db: Session = Depends(get_db),
    limit: int = Query(default=50, ge=1, le=200),
    status: str | None = None,
) -> dict:
    query = db.query(Project).order_by(desc(Project.updated_at))
    if status:
        query = query.filter(Project.status == status)
    projects = query.limit(limit).all()
    return {"projects": [serialize_project(p) for p in projects], "count": len(projects)}


@router.get("/{project_id}")
def get_project_detail(project_id: str, db: Session = Depends(get_db)) -> dict:
    project = get_project(db, project_id)
    return serialize_project(project)


@router.patch("/{project_id}")
def update_project(project_id: str, payload: ProjectUpdate, db: Session = Depends(get_db)) -> dict:
    project = get_project(db, project_id)
    if payload.name is not None:
        project.name = payload.name.strip() or project.name
    if payload.description is not None:
        project.description = payload.description
    db.commit()
    return serialize_project(project)


@router.delete("/{project_id}", status_code=204)
def delete_project(project_id: str, db: Session = Depends(get_db)) -> None:
    project = get_project(db, project_id)
    db.delete(project)
    db.commit()


@router.get("/{project_id}/history")
def get_history(project_id: str, db: Session = Depends(get_db)) -> dict:
    """The complete decision trail: recommendations, rejections, experiments, reflections."""
    project = get_project(db, project_id)
    return {
        "project_id": project.id,
        "iterations": project.current_iteration,
        "timeline": report_service.build_timeline(project),
        "recommendations": [
            report_service.serialize_recommendation(r)
            for r in sorted(project.recommendations, key=lambda r: (r.iteration, r.stage))
        ],
        "reflections": [
            {"iteration": r.iteration, "verdict": r.verdict, "supported": r.supported,
             "should_change": r.should_change, "original_algorithm": r.original_algorithm,
             "revised_algorithm": r.revised_algorithm, "failure_mode": r.failure_mode,
             "explanation": r.explanation, "evidence": r.evidence,
             "triggered_new_iteration": r.triggered_new_iteration,
             "created_at": r.created_at.isoformat() if r.created_at else None}
            for r in sorted(project.reflection_runs, key=lambda r: r.iteration)
        ],
    }
