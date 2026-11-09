"""Research tools backed by ALTAIR's internal algorithm catalogue.

These tools retrieve from the curated catalogue in `app.core.algorithms` - they
do not browse the internet. That is deliberate: the Research Agent's claims must
be reproducible and attributable to a versioned local knowledge base.
"""
from __future__ import annotations

from ..core import algorithms as algo
from .registry import ToolContext, ToolError, registry


def _spec_payload(spec: algo.AlgorithmSpec) -> dict:
    library = algo.LIBRARIES.get(spec.library)
    return {
        "algorithm": spec.key,
        "name": spec.name,
        "family": spec.family,
        "tasks": list(spec.tasks),
        "library": spec.library,
        "library_name": library.name if library else spec.library,
        "library_available": algo.library_available(spec.library),
        "library_rationale": library.rationale if library else "",
        "documentation": library.homepage if library else "",
        "estimator": spec.estimator_path,
        "strengths": list(spec.strengths),
        "weaknesses": list(spec.weaknesses),
        "data_requirements": list(spec.data_requirements),
        "preprocessing": list(spec.preprocessing),
        "compute_notes": spec.compute_notes,
        "interpretability": spec.interpretability,
        "training_cost": spec.training_cost,
        "handles_missing_natively": spec.handles_missing_natively,
        "requires_scaling": spec.requires_scaling,
        "captures_nonlinearity": spec.captures_nonlinearity,
        "supports_class_weight": spec.supports_class_weight,
        "practical_row_ceiling": spec.scales_to_rows,
        "default_hyperparameters": dict(spec.hyperparameters),
    }


@registry.tool(
    "search_algorithm", "research",
    "Search ALTAIR's algorithm catalogue by name, family or supported task.",
    {"type": "object",
     "properties": {"query": {"type": "string"}, "task": {"type": "string"}},
     "additionalProperties": False},
)
def search_algorithm(ctx: ToolContext, query: str = "", task: str = "") -> dict:
    matches = []
    q = (query or "").lower().strip()
    for spec in algo.CATALOG.values():
        if task and task not in spec.tasks:
            continue
        if q and q not in spec.key.lower() and q not in spec.name.lower() and q not in spec.family.lower():
            continue
        matches.append(_spec_payload(spec))
    return {"matches": matches, "count": len(matches),
            "_summary": f"{len(matches)} catalogue entries matched."}


@registry.tool(
    "retrieve_documentation", "research",
    "Retrieve the catalogue entry for one algorithm: strengths, weaknesses, data requirements, "
    "preprocessing needs, computational profile and the recommended implementation library.",
    {"type": "object", "properties": {"algorithm": {"type": "string"}},
     "required": ["algorithm"], "additionalProperties": False},
)
def retrieve_documentation(ctx: ToolContext, algorithm: str) -> dict:
    spec = algo.get(algorithm)
    if spec is None:
        raise ToolError(f"'{algorithm}' is not in the ALTAIR algorithm catalogue.")
    payload = _spec_payload(spec)
    return {**payload, "_summary": f"Retrieved documentation for {spec.name} ({spec.library})."}


@registry.tool(
    "compare_algorithms", "research",
    "Compare two or more catalogue algorithms across capability dimensions, and - when a dataset "
    "profile is attached - their deterministic suitability scores for it.",
    {"type": "object",
     "properties": {"algorithms": {"type": "array", "items": {"type": "string"}, "minItems": 2}},
     "required": ["algorithms"], "additionalProperties": False},
)
def compare_algorithms(ctx: ToolContext, algorithms: list[str]) -> dict:
    specs = []
    for key in algorithms:
        spec = algo.get(key)
        if spec is None:
            raise ToolError(f"'{key}' is not in the ALTAIR algorithm catalogue.")
        specs.append(spec)

    dimensions = ["interpretability", "training_cost", "handles_missing_natively", "requires_scaling",
                  "captures_nonlinearity", "captures_interactions", "robust_to_outliers",
                  "supports_class_weight", "scales_to_rows"]
    comparison = {
        dim: {spec.key: getattr(spec, dim) for spec in specs} for dim in dimensions
    }
    suitability = {}
    if ctx.profile:
        for spec in specs:
            scored = algo.score_algorithm(spec, ctx.profile)
            suitability[spec.key] = {
                "suitability": scored["suitability"],
                "supporting_reasons": scored["supporting_reasons"],
                "limiting_reasons": scored["limiting_reasons"],
            }
    return {
        "algorithms": [_spec_payload(s) for s in specs],
        "comparison": comparison,
        "suitability_for_this_dataset": suitability,
        "_summary": f"Compared {len(specs)} algorithms across {len(dimensions)} dimensions.",
    }
