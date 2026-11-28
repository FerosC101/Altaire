"""Recommendation and report endpoints."""
from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..auth import current_user
from ..db import get_db
from ..errors import AltairError, NotFoundError
from ..models import User
from ..services import reports as report_service
from .deps import get_project

router = APIRouter(prefix="/projects", tags=["recommendations"])


@router.get("/{project_id}/recommendation")
def get_recommendation(project_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    project = get_project(db, project_id, user)
    recommendations = sorted(project.recommendations, key=lambda r: (r.iteration, r.stage))
    if not recommendations:
        raise NotFoundError(
            "No recommendation has been produced for this project yet.",
            remedy="Run the multi-agent analysis first (POST /api/analysis/{project_id}/start).",
        ).as_http()

    final = next((r for r in reversed(recommendations) if r.stage == "final"), None)
    initial = next((r for r in recommendations if r.stage == "initial"), None)
    current = final or recommendations[-1]

    return {
        "project_id": project.id,
        "status": project.status,
        "is_final": final is not None,
        "iteration": project.current_iteration,
        "initial": report_service.serialize_recommendation(initial),
        "final": report_service.serialize_recommendation(final),
        "current": report_service.serialize_recommendation(current),
        "decision_changed": bool(initial and final and initial.algorithm_key != final.algorithm_key),
        "history": [report_service.serialize_recommendation(r) for r in recommendations],
    }


@router.get("/{project_id}/report")
def get_report(project_id: str, regenerate: bool = Query(default=False),
               db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    project = get_project(db, project_id, user)
    try:
        report = (report_service.generate_report(db, project) if regenerate
                  else report_service.latest_report(db, project))
    except AltairError as exc:
        raise exc.as_http() from exc
    return {
        "id": report.id,
        "project_id": project.id,
        "title": report.title,
        "version": report.version,
        "summary": report.summary,
        "sections": report.sections,
        "markdown": report.markdown,
        "initial_recommendation": report.initial_recommendation,
        "final_recommendation": report.final_recommendation,
        "decision_changed": report.decision_changed,
        "created_at": report.created_at.isoformat() if report.created_at else None,
    }


@router.get("/{project_id}/reports")
def list_reports(project_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    project = get_project(db, project_id, user)
    return {"reports": [
        {"id": r.id, "title": r.title, "version": r.version, "summary": r.summary,
         "decision_changed": r.decision_changed,
         "created_at": r.created_at.isoformat() if r.created_at else None}
        for r in sorted(project.reports, key=lambda r: r.version, reverse=True)
    ]}
