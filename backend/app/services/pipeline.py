"""Pipeline driver: wires tools, services and the orchestrator, then runs it.

Expensive work (profiling, training, the whole agent pipeline) runs off the
request thread in a background worker with its own database session.
"""
from __future__ import annotations

import logging
import threading
from typing import Any

from sqlalchemy.orm import Session

from ..db import session_scope
from ..errors import AltairError, NotFoundError, ProfileNotReadyError, WorkflowStateError
from ..mcp import ToolContext
from ..models import Dataset, Project
from . import datasets as dataset_service
from . import experiments as experiment_service
from . import reports as report_service

log = logging.getLogger("altair.pipeline")

# Tracks which projects have a pipeline in flight, so a double-click cannot
# start two concurrent analyses on the same project.
_running: set[str] = set()
_lock = threading.Lock()


def is_running(project_id: str) -> bool:
    with _lock:
        return project_id in _running


def _acquire(project_id: str) -> bool:
    with _lock:
        if project_id in _running:
            return False
        _running.add(project_id)
        return True


def _release(project_id: str) -> None:
    with _lock:
        _running.discard(project_id)


def build_tool_context(db: Session, project: Project, dataset: Dataset, profile_row) -> ToolContext:
    """Assemble the MCP tool context, including the persistence-backed services."""
    cache: dict[str, Any] = {}

    def load_frame():
        if "frame" not in cache:
            cache["frame"] = dataset_service.load_frame(dataset)
        return cache["frame"]

    ctx = ToolContext(
        project_id=project.id,
        dataset_id=dataset.id,
        profile=profile_row.profile,
        columns=profile_row.columns,
        load_frame=load_frame,
    )

    def create_experiment(*, candidates: list[str], name: str = "") -> dict:
        experiment = experiment_service.create_experiment(
            db, project=project, dataset=dataset, profile=profile_row.profile,
            candidates=candidates, name=name, iteration=project.current_iteration or 1,
        )
        return {"experiment_id": experiment.id, "sequence": experiment.sequence,
                "primary_metric": experiment.primary_metric, "candidates": candidates}

    def run_experiment(*, experiment_id: str) -> dict:
        experiment = experiment_service.get_experiment(db, experiment_id)
        outcome = experiment_service.run_experiment(db, experiment, load_frame(), profile_row.profile)
        # Publish the raw outcome so downstream agents and tools can read
        # measured results without re-running anything.
        ctx.extras["experiment_outcome"] = outcome
        state = ctx.extras.get("_state")
        if isinstance(state, dict):
            state["experiment_outcome"] = outcome
        return {
            "experiment_id": experiment_id,
            "primary_metric": outcome["primary_metric"],
            "winner": outcome["winner"],
            "n_completed": outcome["n_completed"],
            "n_failed": outcome["n_failed"],
            "n_skipped": outcome["n_skipped"],
            "summary": f"Evaluated {outcome['n_completed']} model(s); "
                       f"winner {outcome['winner']} on {outcome['primary_metric']}.",
        }

    def track_experiment(*, experiment_id: str) -> dict:
        experiment = experiment_service.get_experiment(db, experiment_id)
        return experiment_service.track_experiment(db, experiment)

    ctx.services = {
        "create_experiment": create_experiment,
        "run_experiment": run_experiment,
        "track_experiment": track_experiment,
    }
    return ctx


def run_pipeline(db: Session, project: Project) -> dict:
    """Run the full multi-agent pipeline synchronously in the caller's session."""
    from ..agents.orchestrator import AgentOrchestrator

    dataset = project.active_dataset
    if dataset is None:
        raise WorkflowStateError(
            "This project has no dataset yet.",
            remedy="Upload a CSV dataset before starting the analysis.",
        )
    profile_row = dataset_service.require_profile(db, dataset)

    tool_ctx = build_tool_context(db, project, dataset, profile_row)
    orchestrator = AgentOrchestrator(db, project, tool_ctx, profile_row.profile, profile_row.columns)
    # Share the orchestrator's blackboard with the tool services.
    tool_ctx.extras["_state"] = orchestrator.state

    result = orchestrator.run()
    try:
        report_service.generate_report(db, project)
    except Exception as exc:  # noqa: BLE001 - a report failure must not void the analysis
        log.warning("Report generation failed for project %s: %s", project.id, exc, exc_info=True)
    return result


def start_pipeline_async(project_id: str) -> bool:
    """Kick off the pipeline in a background thread. Returns False if already running."""
    if not _acquire(project_id):
        return False

    def worker() -> None:
        try:
            with session_scope() as db:
                project = db.get(Project, project_id)
                if project is None:
                    log.error("Pipeline worker: project %s disappeared", project_id)
                    return
                run_pipeline(db, project)
        except AltairError as exc:
            log.warning("Pipeline failed for project %s: %s", project_id, exc.message)
            _fail_project(project_id, exc.message)
        except Exception as exc:  # noqa: BLE001
            log.exception("Pipeline crashed for project %s", project_id)
            _fail_project(project_id, f"{exc.__class__.__name__}: {exc}")
        finally:
            _release(project_id)

    threading.Thread(target=worker, name=f"altair-pipeline-{project_id[:8]}", daemon=True).start()
    return True


def profile_dataset_async(dataset_id: str, *, then_analyze: bool = False) -> None:
    """Profile a dataset off the request thread, optionally chaining the analysis."""

    def worker() -> None:
        project_id: str | None = None
        try:
            with session_scope() as db:
                dataset = db.get(Dataset, dataset_id)
                if dataset is None:
                    log.error("Profiling worker: dataset %s disappeared", dataset_id)
                    return
                project_id = dataset.project_id
                dataset_service.profile_dataset(db, dataset)
        except AltairError as exc:
            log.warning("Profiling failed for dataset %s: %s", dataset_id, exc.message)
            if project_id:
                _fail_project(project_id, f"Dataset profiling failed: {exc.message}")
            return
        except Exception as exc:  # noqa: BLE001
            log.exception("Profiling crashed for dataset %s", dataset_id)
            if project_id:
                _fail_project(project_id, f"Dataset profiling failed: {exc}")
            return
        if then_analyze and project_id:
            start_pipeline_async(project_id)

    threading.Thread(target=worker, name=f"altair-profile-{dataset_id[:8]}", daemon=True).start()


def _fail_project(project_id: str, message: str) -> None:
    try:
        with session_scope() as db:
            project = db.get(Project, project_id)
            if project:
                project.status = "failed"
                project.status_detail = message[:1000]
    except Exception:  # noqa: BLE001
        log.exception("Could not record failure for project %s", project_id)
