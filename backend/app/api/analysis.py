"""Analysis and agent-activity endpoints."""
from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..agents.orchestrator import AGENT_CLASSES
from ..auth import current_user
from ..db import get_db
from ..errors import AltairError, WorkflowStateError
from ..models import Agent, AgentRun, User
from ..schemas import AnalysisStart
from ..services import datasets as dataset_service
from ..services import pipeline
from .deps import get_project

router = APIRouter(tags=["analysis"])

_TERMINAL = ("complete", "failed")


@router.post("/analysis/{project_id}/start", status_code=202)
def start_analysis(project_id: str, payload: AnalysisStart | None = None,
                   db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    """Start (or restart) the multi-agent analysis for a project."""
    project = get_project(db, project_id, user)
    force = bool(payload.force) if payload else False

    if pipeline.is_running(project.id):
        return {"started": False, "status": project.status,
                "message": "An analysis is already running for this project."}

    dataset = project.active_dataset
    if dataset is None:
        raise WorkflowStateError(
            "This project has no dataset.",
            remedy="Upload a CSV dataset before starting the analysis.",
        ).as_http()
    if dataset.profiling_status == "failed":
        raise WorkflowStateError(
            f"The dataset could not be profiled: {dataset.profiling_error}",
            remedy="Upload a corrected dataset.",
        ).as_http()
    if dataset.profiling_status != "profiled":
        return {"started": False, "status": project.status,
                "message": "Dataset profiling is still running; the analysis will be startable when "
                           "it completes."}
    if project.status not in ("profiled", *_TERMINAL) and not force:
        return {"started": False, "status": project.status,
                "message": f"The project is currently '{project.status}'. Pass force=true to restart."}

    if force:
        for run in list(project.agent_runs):
            db.delete(run)
        project.current_iteration = 0
        db.commit()

    project.status = "analyzing"
    project.status_detail = "Starting multi-agent analysis."
    db.commit()

    started = pipeline.start_pipeline_async(project.id)
    return {"started": started, "status": project.status,
            "message": "Multi-agent analysis started." if started
                       else "An analysis is already running for this project."}


@router.get("/analysis/{project_id}")
def get_analysis(project_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    """Current analysis state: status, iteration, per-agent progress."""
    project = get_project(db, project_id, user)
    runs = sorted(project.agent_runs, key=lambda r: (r.iteration, r.started_at))
    expected = [cls.key for cls in AGENT_CLASSES]
    latest_iteration = max((r.iteration for r in runs), default=0)
    completed = {r.agent_key for r in runs if r.iteration == latest_iteration and r.status == "complete"}
    progress = len(completed) / len(expected) if expected else 0.0

    return {
        "project_id": project.id,
        "status": project.status,
        "status_detail": project.status_detail,
        "running": pipeline.is_running(project.id),
        "iteration": project.current_iteration,
        "detected_task": project.detected_task,
        "task_confidence": project.task_confidence,
        "progress": round(progress, 4),
        "agents_completed": sorted(completed),
        "agents_expected": expected,
        "dataset_status": project.active_dataset.profiling_status if project.active_dataset else None,
    }


@router.post("/agents/{project_id}/run", status_code=202)
def run_agents(project_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    """Alias for starting the agent pipeline."""
    return start_analysis(project_id, AnalysisStart(force=False), db, user)


@router.get("/agents/{project_id}/activity")
def agent_activity(project_id: str, db: Session = Depends(get_db), user: User = Depends(current_user)) -> dict:
    """Per-agent status, task, output summary and expandable reasoning."""
    project = get_project(db, project_id, user)
    registry_rows = {a.key: a for a in db.query(Agent).order_by(Agent.order_index).all()}
    runs = sorted(project.agent_runs, key=lambda r: (r.iteration, r.started_at))
    runs_by_agent: dict[str, list[AgentRun]] = {}
    for run in runs:
        runs_by_agent.setdefault(run.agent_key, []).append(run)

    activity = []
    for cls in AGENT_CLASSES:
        meta = registry_rows.get(cls.key)
        agent_runs = runs_by_agent.get(cls.key, [])
        latest = agent_runs[-1] if agent_runs else None
        activity.append({
            "agent": cls.key,
            "name": cls.name,
            "role": cls.role,
            "description": cls.description,
            "tools": list(cls.tools),
            "order": meta.order_index if meta else 0,
            "status": latest.status if latest else "pending",
            "current_task": latest.current_task if latest else "Waiting",
            "summary": latest.summary if latest else "",
            "iteration": latest.iteration if latest else None,
            "reasoning_source": latest.reasoning_source if latest else None,
            "llm_model": latest.llm_model if latest else None,
            "duration_ms": latest.duration_ms if latest else None,
            "started_at": latest.started_at.isoformat() if latest and latest.started_at else None,
            "finished_at": latest.finished_at.isoformat() if latest and latest.finished_at else None,
            "error": latest.error if latest else None,
            "run_count": len(agent_runs),
            # Expandable detail - decision rationale, evidence and findings only.
            "detail": {
                "rationale": latest.rationale if latest else [],
                "evidence": latest.evidence if latest else [],
                "findings": latest.findings if latest else [],
                "tool_calls": latest.tool_calls if latest else [],
                "output": latest.output if latest else {},
            } if latest else None,
            "history": [
                {"iteration": r.iteration, "status": r.status, "summary": r.summary,
                 "duration_ms": r.duration_ms,
                 "finished_at": r.finished_at.isoformat() if r.finished_at else None}
                for r in agent_runs
            ],
        })

    return {
        "project_id": project.id,
        "status": project.status,
        "status_detail": project.status_detail,
        "running": pipeline.is_running(project.id),
        "iteration": project.current_iteration,
        "agents": activity,
    }


@router.get("/agents")
def list_agents(db: Session = Depends(get_db)) -> dict:
    rows = db.query(Agent).order_by(Agent.order_index).all()
    return {"agents": [
        {"key": a.key, "name": a.name, "role": a.role, "description": a.description,
         "tools": a.tools, "order": a.order_index, "enabled": a.enabled}
        for a in rows
    ]}
