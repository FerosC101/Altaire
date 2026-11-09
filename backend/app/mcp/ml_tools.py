"""ML tools: train_model, evaluate_model, cross_validate, compare_models.

These wrap the deterministic engine in `app.core.experiments`. Nothing here
estimates or invents a metric.
"""
from __future__ import annotations

import numpy as np

from ..core import algorithms as algo
from ..core import experiments as exp
from .registry import ToolContext, ToolError, registry


def _require_profile(ctx: ToolContext) -> dict:
    if not ctx.profile:
        raise ToolError("No dataset profile is attached; run profile_dataset first.")
    if not ctx.profile.get("target"):
        raise ToolError("The dataset profile has no target column, so no model can be trained.")
    return ctx.profile


@registry.tool(
    "train_model", "ml",
    "Train one catalogue algorithm on a held-out split of the attached dataset and return its "
    "measured metrics.",
    {"type": "object",
     "properties": {"algorithm": {"type": "string"}, "seed": {"type": "integer"}},
     "required": ["algorithm"], "additionalProperties": False},
    side_effects=True,
)
def train_model(ctx: ToolContext, algorithm: str, seed: int | None = None) -> dict:
    profile = _require_profile(ctx)
    spec = algo.get(algorithm)
    if spec is None:
        raise ToolError(f"'{algorithm}' is not in the ALTAIR algorithm catalogue.")
    if not algo.library_available(spec.library):
        raise ToolError(f"The {spec.library} library is not installed, so {spec.name} cannot be trained.")

    outcome = exp.run_experiment(
        ctx.frame(), profile, target=profile["target"], task=profile["task"],
        candidates=[algorithm], seed=seed,
    )
    result = outcome["results"][0]
    if result.status != "complete":
        raise ToolError(result.error or f"{spec.name} failed to train.")
    return {
        "algorithm": algorithm,
        "metrics": result.metrics,
        "cv_mean": result.cv_mean,
        "cv_std": result.cv_std,
        "train_seconds": result.train_seconds,
        "primary_metric": outcome["primary_metric"],
        "primary_score": result.primary_score,
        "_summary": f"{spec.name}: {outcome['primary_metric']}="
                    f"{result.primary_score:.4f}" if result.primary_score is not None else spec.name,
    }


@registry.tool(
    "evaluate_model", "ml",
    "Report the full metric set for a trained candidate in an experiment result, including the "
    "metrics that were NOT used for selection.",
    {"type": "object",
     "properties": {"algorithm": {"type": "string"}},
     "required": ["algorithm"], "additionalProperties": False},
)
def evaluate_model(ctx: ToolContext, algorithm: str) -> dict:
    outcome = ctx.extras.get("experiment_outcome")
    if not outcome:
        raise ToolError("No experiment results are attached to this context.")
    match = next((r for r in outcome["results"] if r.algorithm_key == algorithm), None)
    if match is None:
        raise ToolError(f"'{algorithm}' was not part of this experiment.")
    if match.status != "complete":
        return {"algorithm": algorithm, "status": match.status, "error": match.error,
                "_summary": f"{algorithm} did not produce metrics ({match.status})."}
    return {
        "algorithm": algorithm,
        "status": match.status,
        "metrics": match.metrics,
        "cv_mean": match.cv_mean,
        "cv_std": match.cv_std,
        "cv_scores": match.cv_scores,
        "train_seconds": match.train_seconds,
        "extras": {k: v for k, v in match.extras.items() if k != "residual_sample"},
        "_summary": f"{algorithm}: " + ", ".join(f"{k}={v:.4f}" for k, v in list(match.metrics.items())[:4]),
    }


@registry.tool(
    "cross_validate", "ml",
    "Run k-fold cross-validation for one algorithm and return per-fold scores with mean and "
    "standard deviation.",
    {"type": "object",
     "properties": {"algorithm": {"type": "string"}, "folds": {"type": "integer", "minimum": 2, "maximum": 10}},
     "required": ["algorithm"], "additionalProperties": False},
    side_effects=True,
)
def cross_validate(ctx: ToolContext, algorithm: str, folds: int = 5) -> dict:
    profile = _require_profile(ctx)
    outcome = exp.run_experiment(
        ctx.frame(), profile, target=profile["target"], task=profile["task"],
        candidates=[algorithm], cv_folds=int(folds),
    )
    result = outcome["results"][0]
    if result.status != "complete":
        raise ToolError(result.error or f"Cross-validation failed for '{algorithm}'.")
    return {
        "algorithm": algorithm,
        "folds": outcome["cv_folds"],
        "scoring": outcome["primary_metric"],
        "fold_scores": result.cv_scores,
        "mean": result.cv_mean,
        "std": result.cv_std,
        "_summary": f"{algorithm}: {result.cv_mean:.4f} +/- {result.cv_std:.4f} "
                    f"over {outcome['cv_folds']} folds.",
    }


@registry.tool(
    "compare_models", "ml",
    "Rank the models in an experiment by the task-appropriate selection metric, and report whether "
    "the gap between the top two exceeds cross-validation noise.",
    {"type": "object", "properties": {}, "additionalProperties": False},
)
def compare_models(ctx: ToolContext) -> dict:
    outcome = ctx.extras.get("experiment_outcome")
    if not outcome:
        raise ToolError("No experiment results are attached to this context.")
    metric = outcome["primary_metric"]
    higher = outcome["higher_is_better"]
    completed = [r for r in outcome["results"] if r.status == "complete" and r.primary_score is not None]
    completed.sort(key=lambda r: r.primary_score, reverse=higher)

    rows = [
        {"algorithm": r.algorithm_key, "name": r.algorithm_name, "library": r.library,
         "primary_score": r.primary_score, "cv_mean": r.cv_mean, "cv_std": r.cv_std,
         "train_seconds": r.train_seconds, "metrics": r.metrics}
        for r in completed
    ]

    separation = None
    if len(completed) >= 2:
        top, second = completed[0], completed[1]
        gap = abs((top.primary_score or 0) - (second.primary_score or 0))
        noise = float(np.mean([top.cv_std or 0.0, second.cv_std or 0.0]))
        separation = {
            "leader": top.algorithm_key,
            "runner_up": second.algorithm_key,
            "gap": round(gap, 6),
            "cv_noise": round(noise, 6),
            "statistically_separated": bool(gap > noise),
            "interpretation": (
                f"The {gap:.4f} {metric} gap between {top.algorithm_name} and {second.algorithm_name} "
                f"{'exceeds' if gap > noise else 'is within'} the {noise:.4f} cross-validation "
                f"standard deviation, so the ranking {'is' if gap > noise else 'is not'} "
                "supported by the evidence."
            ),
        }
    return {
        "metric": metric,
        "higher_is_better": higher,
        "ranking": rows,
        "separation": separation,
        "failed": [{"algorithm": r.algorithm_key, "status": r.status, "error": r.error}
                   for r in outcome["results"] if r.status != "complete"],
        "_summary": f"Ranked {len(rows)} models by {metric}."
                    + (f" Leader: {rows[0]['name']}." if rows else ""),
    }
