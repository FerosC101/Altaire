"""Dataset tools: inspect_dataset, profile_dataset, analyze_features, detect_target."""
from __future__ import annotations

from ..core import profiling
from ..core.dataset_io import peek_head
from .registry import ToolContext, ToolError, registry

_NO_ARGS = {"type": "object", "properties": {}, "additionalProperties": False}


@registry.tool(
    "inspect_dataset", "dataset",
    "Return the shape, column names, inferred types and a small preview of the attached dataset.",
    {"type": "object", "properties": {"n_preview_rows": {"type": "integer", "minimum": 1, "maximum": 50}},
     "additionalProperties": False},
)
def inspect_dataset(ctx: ToolContext, n_preview_rows: int = 10) -> dict:
    frame = ctx.frame()
    preview = peek_head(frame, min(int(n_preview_rows), 50))
    return {
        "rows": int(frame.shape[0]),
        "columns": int(frame.shape[1]),
        "column_names": [str(c) for c in frame.columns],
        "dtypes": {str(c): str(frame[c].dtype) for c in frame.columns},
        "preview": preview,
        "_summary": f"Inspected {frame.shape[0]:,} rows x {frame.shape[1]} columns.",
    }


@registry.tool(
    "profile_dataset", "dataset",
    "Compute the full deterministic Dataset Profile: types, missingness, duplicates, cardinality, "
    "descriptive statistics, correlations, outliers, class balance, leakage risks and warnings.",
    {"type": "object", "properties": {"target": {"type": ["string", "null"]}}, "additionalProperties": False},
)
def profile_dataset(ctx: ToolContext, target: str | None = None) -> dict:
    if ctx.profile and (target is None or ctx.profile.get("target") == target):
        profile = ctx.profile
        return {"profile": profile, "cached": True,
                "_summary": f"Loaded cached profile ({profile['rows']:,} rows, {profile['features']} columns)."}
    frame = ctx.frame()
    result = profiling.build_profile(frame, target=target)
    return {"profile": result["profile"], "columns": result["columns"], "cached": False,
            "_summary": f"Profiled {result['profile']['rows']:,} rows x {result['profile']['features']} columns."}


@registry.tool(
    "analyze_features", "dataset",
    "Return per-feature statistics and each feature's measured association with the target "
    "(Pearson r, correlation ratio or Cramer's V, chosen by variable type).",
    {"type": "object",
     "properties": {"top_k": {"type": "integer", "minimum": 1, "maximum": 100},
                    "kind": {"type": "string", "enum": ["all", "numerical", "categorical"]}},
     "additionalProperties": False},
)
def analyze_features(ctx: ToolContext, top_k: int = 15, kind: str = "all") -> dict:
    if not ctx.profile:
        raise ToolError("No dataset profile is available; run profile_dataset first.")
    columns = ctx.columns or []
    if kind != "all":
        columns = [c for c in columns if c["kind"] == kind]
    relationships = (ctx.profile.get("target_relationships") or [])[:top_k]
    return {
        "feature_count": len(columns),
        "features": [
            {k: c[k] for k in ("name", "kind", "missing_ratio", "unique", "cardinality_ratio",
                               "is_id_like", "is_near_constant", "stats", "notes") if k in c}
            for c in columns[:top_k]
        ],
        "target_associations": relationships,
        "top_predictors": ctx.profile.get("top_predictors", []),
        "leakage_risks": ctx.profile.get("leakage_risks", []),
        "_summary": f"Analysed {len(columns)} features; "
                    f"{len(relationships)} measured target associations returned.",
    }


@registry.tool(
    "detect_target", "dataset",
    "Identify the most plausible supervised target column and report a confidence with the "
    "evidence behind it.",
    _NO_ARGS,
)
def detect_target(ctx: ToolContext) -> dict:
    if ctx.profile and ctx.profile.get("target_detection"):
        detection = ctx.profile["target_detection"]
        return {"detection": detection,
                "_summary": f"Target '{detection.get('target')}' "
                            f"({float(detection.get('confidence') or 0):.0%} confidence)."}
    frame = ctx.frame()
    columns = ctx.columns or [profiling.profile_column(frame[c], str(c), len(frame)) for c in frame.columns]
    detection = profiling.detect_target(frame, columns)
    return {"detection": detection,
            "_summary": f"Target '{detection.get('target')}' "
                        f"({float(detection.get('confidence') or 0):.0%} confidence)."}
