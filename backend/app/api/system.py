"""System introspection endpoints.

Everything here is deliberately redacted: the frontend learns *whether* an LLM
provider is configured and which model is in use, never the API key.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..auth import current_user
from ..config import settings
from ..core import algorithms as algo
from ..db import ACTIVE_DATABASE_URL, USING_SQLITE_FALLBACK, get_db
from ..llm.provider import provider_status
from ..mcp import registry
from ..models import Dataset, Experiment, Project, Recommendation, User
from ..tracking import mlflow_tracking

router = APIRouter(prefix="/system", tags=["system"])
# Liveness only; mounted without the sign-in requirement (see app.main).
public_router = APIRouter(prefix="/system", tags=["system"])


def _redact(url: str) -> str:
    if "@" in url:
        scheme, _, rest = url.partition("://")
        return f"{scheme}://***@{rest.split('@', 1)[1]}"
    return url


@router.get("/status")
def system_status(db: Session = Depends(get_db)) -> dict:
    return {
        "app": settings.app_name,
        "environment": settings.environment,
        "database": {
            "engine": "sqlite" if USING_SQLITE_FALLBACK else "postgresql",
            "url": _redact(ACTIVE_DATABASE_URL),
            "using_fallback": USING_SQLITE_FALLBACK,
            "note": ("PostgreSQL was unreachable, so ALTAIR fell back to a local SQLite file. "
                     "Start PostgreSQL (docker compose up db) for the production schema."
                     if USING_SQLITE_FALLBACK else "Connected to PostgreSQL."),
        },
        "llm": provider_status(),
        "tracking": mlflow_tracking.status(),
        "libraries": algo.library_status(),
        "limits": {
            "max_upload_mb": settings.max_upload_mb,
            "max_rows_hard_limit": settings.max_rows_hard_limit,
            "profiling_sample_rows": settings.profiling_sample_rows,
            "experiment_max_train_rows": settings.experiment_max_train_rows,
            "max_reflection_iterations": settings.max_reflection_iterations,
            "cv_folds": settings.experiment_cv_folds,
            "random_seed": settings.experiment_random_seed,
        },
    }


@router.get("/tools")
def list_tools() -> dict:
    """The MCP-compatible tool catalogue exposed to agents."""
    return registry.catalog()


@router.get("/algorithms")
def list_algorithms(task: str | None = None) -> dict:
    specs = algo.for_task(task, only_available=False) if task else list(algo.CATALOG.values())
    return {
        "libraries": algo.library_status(),
        "algorithms": [
            {
                "key": s.key, "name": s.name, "family": s.family, "library": s.library,
                "tasks": list(s.tasks), "available": algo.library_available(s.library),
                "interpretability": s.interpretability, "training_cost": s.training_cost,
                "strengths": list(s.strengths), "weaknesses": list(s.weaknesses),
                "preprocessing": list(s.preprocessing),
                "data_requirements": list(s.data_requirements),
                "compute_notes": s.compute_notes,
                "default_hyperparameters": dict(s.hyperparameters),
            }
            for s in specs
        ],
    }


@router.get("/stats")
def dashboard_stats(db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    """Counts for the signed-in user's own work only."""
    owned = db.query(Project.id).filter(Project.owner_id == user.id).subquery()

    def count(model, *filters) -> int:
        query = db.query(func.count(model.id))
        if model is not Project:
            query = query.filter(model.project_id.in_(db.query(owned.c.id)))
        else:
            query = query.filter(Project.owner_id == user.id)
        return int(query.filter(*filters).scalar() or 0)

    return {
        "projects": count(Project),
        "datasets": count(Dataset),
        "experiments": count(Experiment),
        "recommendations": count(Recommendation, Recommendation.stage == "final"),
        "completed_projects": count(Project, Project.status == "complete"),
    }


@public_router.get("/health")
def health() -> dict:
    return {"status": "ok", "app": settings.app_name}
