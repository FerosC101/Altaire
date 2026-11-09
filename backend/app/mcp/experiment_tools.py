"""Experiment tools: create_experiment, run_experiment, track_experiment.

These are the persistence-facing tools. The handlers delegate to service
callables injected by the orchestrator so this module has no database import of
its own and stays independently testable.
"""
from __future__ import annotations

from .registry import ToolContext, ToolError, registry


def _service(ctx: ToolContext, name: str):
    fn = ctx.services.get(name)
    if fn is None:
        raise ToolError(f"The '{name}' service is not available in this context.")
    return fn


@registry.tool(
    "create_experiment", "experiment",
    "Persist a new experiment definition for a set of candidate algorithms and return its identifier.",
    {"type": "object",
     "properties": {"candidates": {"type": "array", "items": {"type": "string"}, "minItems": 1},
                    "name": {"type": "string"}},
     "required": ["candidates"], "additionalProperties": False},
    side_effects=True,
)
def create_experiment(ctx: ToolContext, candidates: list[str], name: str = "") -> dict:
    experiment = _service(ctx, "create_experiment")(candidates=candidates, name=name)
    return {**experiment, "_summary": f"Created experiment with {len(candidates)} candidate(s)."}


@registry.tool(
    "run_experiment", "experiment",
    "Execute a persisted experiment: preprocess, split, cross-validate, train and evaluate every "
    "candidate, then store the measured metrics.",
    {"type": "object", "properties": {"experiment_id": {"type": "string"}},
     "required": ["experiment_id"], "additionalProperties": False},
    side_effects=True,
)
def run_experiment(ctx: ToolContext, experiment_id: str) -> dict:
    result = _service(ctx, "run_experiment")(experiment_id=experiment_id)
    return {**result, "_summary": result.get("summary", f"Ran experiment {experiment_id}.")}


@registry.tool(
    "track_experiment", "experiment",
    "Record experiment parameters and metrics with the configured tracking backend (MLflow when "
    "ALTAIR_MLFLOW_TRACKING_URI is set; otherwise ALTAIR's own database).",
    {"type": "object", "properties": {"experiment_id": {"type": "string"}},
     "required": ["experiment_id"], "additionalProperties": False},
    side_effects=True,
)
def track_experiment(ctx: ToolContext, experiment_id: str) -> dict:
    result = _service(ctx, "track_experiment")(experiment_id=experiment_id)
    return {**result, "_summary": result.get("summary", "Tracking updated.")}
