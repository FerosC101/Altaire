"""Deterministic dataset profiling.

This module is pure software: no LLM is involved. It produces the structured
**Dataset Profile** that every downstream agent reasons over. Keeping profiling
deterministic is the point of ALTAIR's architecture - the language model
interprets evidence, it never manufactures it.
"""
from __future__ import annotations

import math
import re
import time
from typing import Any

import numpy as np
import pandas as pd

from .dataset_io import neutralize_cell

# Column names that frequently leak the answer or are pure row identifiers.
_ID_NAME_PATTERN = re.compile(r"(^|_)(id|uuid|guid|index|idx|key|row_?num(ber)?)($|_)", re.I)
_LEAKY_NAME_PATTERN = re.compile(
    r"(leak|future|posterior|after_|_after|outcome_prob|predicted|prediction|"
    r"target_copy|label_copy|actual_)",
    re.I,
)
_DATETIME_NAME_HINT = re.compile(r"(date|time|timestamp|_at$|_on$|year|month|day)", re.I)
_TARGET_NAME_HINT = re.compile(
    r"^(target|label|class|outcome|result|y|response|churn|price|cost|salary|"
    r"score|rating|revenue|sales|default|fraud|survived|diagnosis|category|status)$",
    re.I,
)

# Strings that usually mean "no value recorded" but are read as a real category.
# pandas already turns "", "NA", "N/A", "NULL", "NaN", "None" etc. into NaN on
# load; these are the ones that survive and silently become a level.
_MISSING_TOKENS = frozenset({
    "unknown", "unk", "n/a", "na", "none", "null", "nil", "nan", "missing", "?", "-", "--",
    "not available", "not applicable", "undefined", "#n/a",
})
# Numeric codes commonly used for "missing" / "not applicable" (e.g. pdays=999).
_SENTINEL_CODES = (-1, -9, -99, -999, -9999, 99, 999, 9999, 99999)
HIGH_MISSING_COLUMN_RATIO = 0.30
INFORMATIVE_MISSING_MIN_RATIO = 0.05
INFORMATIVE_MISSING_MIN_ASSOCIATION = 0.10

NUMERIC = "numerical"
CATEGORICAL = "categorical"
DATETIME = "datetime"
TEXT = "text"
BOOLEAN = "boolean"
CONSTANT = "constant"

PROFILE_VERSION = "1.0"


def _safe_float(value: Any) -> float | None:
    try:
        f = float(value)
    except (TypeError, ValueError):
        return None
    if math.isnan(f) or math.isinf(f):
        return None
    return f


def _try_parse_datetime(series: pd.Series) -> pd.Series | None:
    """Attempt datetime parsing on a sample; only accept a confident parse."""
    sample = series.dropna().astype(str).head(500)
    if sample.empty:
        return None
    try:
        parsed = pd.to_datetime(sample, errors="coerce", format="mixed")
    except (ValueError, TypeError):
        return None
    if parsed.notna().mean() < 0.9:
        return None
    try:
        return pd.to_datetime(series, errors="coerce", format="mixed")
    except (ValueError, TypeError):
        return None


def classify_column(series: pd.Series, name: str) -> tuple[str, pd.Series]:
    """Return (kind, possibly-coerced series)."""
    non_null = series.dropna()
    n_unique = int(non_null.nunique())

    if n_unique <= 1:
        return CONSTANT, series
    if pd.api.types.is_bool_dtype(series):
        return BOOLEAN, series
    if pd.api.types.is_datetime64_any_dtype(series):
        return DATETIME, series

    if pd.api.types.is_numeric_dtype(series):
        if n_unique == 2:
            return BOOLEAN, series
        try:
            is_integral = pd.api.types.is_integer_dtype(series) or bool(
                np.all(np.mod(non_null.astype(float).to_numpy(), 1) == 0)
            )
        except (TypeError, ValueError):
            is_integral = False
        # Low-cardinality integers are usually codes (ratings, class ids), not quantities.
        if is_integral and n_unique <= 12 and len(non_null) > 40 * n_unique:
            return CATEGORICAL, series
        return NUMERIC, series

    if _DATETIME_NAME_HINT.search(name):
        parsed = _try_parse_datetime(series)
        if parsed is not None:
            return DATETIME, parsed

    coerced = pd.to_numeric(series, errors="coerce")
    if non_null.size and coerced.notna().sum() >= 0.95 * len(non_null) and coerced.dropna().nunique() > 2:
        return NUMERIC, coerced

    parsed = _try_parse_datetime(series)
    if parsed is not None:
        return DATETIME, parsed

    as_str = non_null.astype(str)
    avg_len = float(as_str.str.len().mean()) if len(as_str) else 0.0
    avg_words = float(as_str.str.split().str.len().mean()) if len(as_str) else 0.0
    cardinality_ratio = n_unique / max(len(non_null), 1)
    if (avg_words >= 5 and avg_len >= 30) or (cardinality_ratio > 0.9 and avg_len > 25):
        return TEXT, series
    return CATEGORICAL, series


def _numeric_stats(values: pd.Series) -> tuple[dict, dict]:
    arr = values.to_numpy(dtype=float)
    q1, q2, q3 = (float(x) for x in np.percentile(arr, [25, 50, 75]))
    iqr = q3 - q1
    std = float(np.std(arr, ddof=1)) if len(arr) > 1 else 0.0
    mean = float(np.mean(arr))

    stats = {
        "mean": _safe_float(mean),
        "std": _safe_float(std),
        "min": _safe_float(np.min(arr)),
        "q1": _safe_float(q1),
        "median": _safe_float(q2),
        "q3": _safe_float(q3),
        "max": _safe_float(np.max(arr)),
        "skew": _safe_float(pd.Series(arr).skew()),
        "kurtosis": _safe_float(pd.Series(arr).kurtosis()),
        "zeros_ratio": round(float(np.mean(arr == 0)), 6),
        "negative_ratio": round(float(np.mean(arr < 0)), 6),
    }

    if iqr > 0:
        low, high = q1 - 1.5 * iqr, q3 + 1.5 * iqr
        mask = (arr < low) | (arr > high)
    else:
        mask = np.zeros_like(arr, dtype=bool)
    z_extreme = 0
    if std > 0:
        z_extreme = int(np.sum(np.abs((arr - mean) / std) > 3))
    outliers = {
        "method": "iqr_1.5",
        "count": int(mask.sum()),
        "ratio": round(float(mask.mean()), 6),
        "lower_bound": _safe_float(q1 - 1.5 * iqr) if iqr > 0 else None,
        "upper_bound": _safe_float(q3 + 1.5 * iqr) if iqr > 0 else None,
        "z_score_gt_3": z_extreme,
    }
    return stats, outliers


def _histogram(values: pd.Series, bins: int = 20) -> list[dict]:
    arr = values.to_numpy(dtype=float)
    if arr.size == 0 or np.allclose(arr.min(), arr.max()):
        return []
    counts, edges = np.histogram(arr, bins=min(bins, max(5, int(math.sqrt(arr.size)))))
    return [
        {"bin_start": _safe_float(edges[i]), "bin_end": _safe_float(edges[i + 1]), "count": int(counts[i])}
        for i in range(len(counts))
    ]


def _is_identifier(kind: str, series: pd.Series, non_null: pd.Series, name: str,
                   cardinality_ratio: float) -> bool:
    """Decide whether a column is a row identifier rather than a feature.

    Near-unique values alone are NOT evidence of an identifier: any continuous
    measurement (a price, a distance, a duration) is near-unique by nature.
    Treating those as identifiers silently removes the most likely target from
    the dataset, so the test is narrower:

      * the name says it is an id, and values are mostly distinct; or
      * it is a categorical/text column whose values are essentially unique; or
      * it is an integer column whose values form a near-consecutive run,
        which is what an auto-increment key looks like.
    """
    n = len(non_null)
    if n <= 20:
        return False
    if _ID_NAME_PATTERN.search(name) and cardinality_ratio > 0.5:
        return True
    if kind in (CATEGORICAL, TEXT) and cardinality_ratio > 0.98:
        return True
    if kind == NUMERIC and cardinality_ratio > 0.98:
        values = pd.to_numeric(non_null, errors="coerce").dropna()
        if values.empty:
            return False
        try:
            integral = bool(np.all(np.mod(values.to_numpy(dtype=float), 1) == 0))
        except (TypeError, ValueError):
            return False
        if not integral:
            return False
        span = float(values.max() - values.min()) + 1.0
        # A consecutive-ish integer run: as many distinct values as its range.
        return bool(span > 0 and values.nunique() / span > 0.95)
    return False


def profile_column(raw: pd.Series, name: str, n_rows: int) -> dict:
    kind, series = classify_column(raw, name)
    non_null = series.dropna()
    n_missing = int(raw.isna().sum())
    n_unique = int(non_null.nunique())
    cardinality_ratio = n_unique / max(len(non_null), 1)

    col: dict[str, Any] = {
        "name": name,
        "kind": kind,
        "dtype": str(raw.dtype),
        "missing": n_missing,
        "missing_ratio": round(n_missing / max(n_rows, 1), 6),
        "unique": n_unique,
        "cardinality_ratio": round(cardinality_ratio, 6),
        "is_constant": n_unique <= 1,
        "is_near_constant": False,
        "is_id_like": False,
        "sample_values": [neutralize_cell(str(v)) for v in non_null.head(5).tolist()],
        "stats": {},
        "top_values": [],
        "histogram": [],
        "outliers": None,
        "notes": [],
    }

    if len(non_null):
        dominant = float(non_null.value_counts(normalize=True).iloc[0])
        col["dominant_value_ratio"] = round(dominant, 6)
        col["is_near_constant"] = bool(dominant >= 0.99 and n_unique > 1)
    else:
        col["dominant_value_ratio"] = None

    col["is_id_like"] = _is_identifier(kind, series, non_null, name, cardinality_ratio)
    if col["is_id_like"]:
        col["notes"].append("Behaves like a row identifier; excluded from the modelling feature set.")
    if _LEAKY_NAME_PATTERN.search(name):
        col["notes"].append("Name suggests a post-outcome or derived field; inspect for leakage.")
    if col["is_near_constant"]:
        col["notes"].append(
            f"Near-constant: one value covers {col['dominant_value_ratio']:.1%} of rows; carries almost no signal."
        )

    if kind in (NUMERIC, BOOLEAN) and pd.api.types.is_numeric_dtype(series):
        values = pd.to_numeric(non_null, errors="coerce").dropna().astype(float)
        if len(values):
            col["stats"], col["outliers"] = _numeric_stats(values)
            if kind == NUMERIC:
                col["histogram"] = _histogram(values)
    elif kind == DATETIME:
        dt = pd.to_datetime(non_null, errors="coerce").dropna()
        if len(dt):
            col["stats"] = {
                "min": dt.min().isoformat(),
                "max": dt.max().isoformat(),
                "span_days": int((dt.max() - dt.min()).days),
            }
            col["notes"].append("Datetime column: expand into calendar features before modelling.")

    if kind in (CATEGORICAL, BOOLEAN, TEXT, CONSTANT) and len(non_null):
        counts = non_null.astype(str).value_counts().head(12)
        total = int(len(non_null))
        col["top_values"] = [
            {"value": neutralize_cell(str(k)), "count": int(v), "ratio": round(int(v) / total, 6)}
            for k, v in counts.items()
        ]
        if kind == CATEGORICAL and n_unique > 50:
            col["notes"].append(
                f"High cardinality ({n_unique} levels): one-hot encoding would explode the feature space."
            )
    return col


# --------------------------------------------------------------------------- #
# Target detection
# --------------------------------------------------------------------------- #
def detect_target(frame: pd.DataFrame, columns: list[dict]) -> dict:
    """Heuristically identify the most plausible supervised target column.

    Deliberately conservative: it reports a confidence and the reasons, and the
    UI always lets the researcher override it.
    """
    by_name = {c["name"]: c for c in columns}
    scored: list[dict] = []

    for idx, col in enumerate(columns):
        name = col["name"]
        if col["kind"] in (CONSTANT, TEXT, DATETIME) or col["is_id_like"] or col["is_near_constant"]:
            continue
        if col["missing_ratio"] > 0.4:
            continue

        score = 0.0
        reasons: list[str] = []

        if _TARGET_NAME_HINT.match(name.strip()):
            score += 45
            reasons.append(f"Column name '{name}' is a conventional target name.")
        elif re.search(r"(target|label|class|outcome|churn|price|_y$)", name, re.I):
            score += 25
            reasons.append(f"Column name '{name}' contains a target-like token.")

        if idx == len(columns) - 1:
            score += 18
            reasons.append("Last column, the conventional position for a target in tabular CSVs.")
        elif idx == 0:
            score += 4

        if col["kind"] == BOOLEAN or (col["kind"] == CATEGORICAL and 2 <= col["unique"] <= 20):
            score += 16
            reasons.append(f"Low-cardinality discrete column ({col['unique']} levels) suits classification.")
        elif col["kind"] == NUMERIC and col["cardinality_ratio"] > 0.05:
            score += 10
            reasons.append("Continuous numeric column suits regression.")

        if col["missing_ratio"] == 0:
            score += 6
            reasons.append("No missing values, as expected of a label column.")

        scored.append({"column": name, "score": score, "reasons": reasons})

    if not scored:
        return {
            "target": None,
            "confidence": 0.0,
            "reasons": ["No column met the minimum criteria for a supervised target."],
            "runner_up": None,
        }

    scored.sort(key=lambda s: s["score"], reverse=True)
    best = scored[0]
    runner_up = scored[1] if len(scored) > 1 else None
    margin = best["score"] - (runner_up["score"] if runner_up else 0)
    # Confidence blends absolute evidence with how decisively it beat the alternative.
    confidence = max(0.0, min(0.97, 0.35 + best["score"] / 200 + min(margin, 40) / 160))
    if best["score"] < 20:
        confidence = min(confidence, 0.45)

    return {
        "target": best["column"],
        "confidence": round(confidence, 4),
        "reasons": best["reasons"],
        "runner_up": runner_up["column"] if runner_up else None,
        "candidates": [{"column": s["column"], "score": round(s["score"], 2)} for s in scored[:5]],
        "kind": by_name[best["column"]]["kind"],
    }


# --------------------------------------------------------------------------- #
# Correlations & relationships
# --------------------------------------------------------------------------- #
def _correlation_matrix(frame: pd.DataFrame, numeric_cols: list[str], limit: int = 25) -> dict:
    cols = numeric_cols[:limit]
    if len(cols) < 2:
        return {"columns": [], "matrix": [], "strong_pairs": [], "truncated": False}
    numeric = frame[cols].apply(pd.to_numeric, errors="coerce")
    corr = numeric.corr(method="pearson", numeric_only=True)
    matrix = [[_safe_float(v) for v in row] for row in corr.to_numpy()]
    strong: list[dict] = []
    names = list(corr.columns)
    for i in range(len(names)):
        for j in range(i + 1, len(names)):
            value = _safe_float(corr.iat[i, j])
            if value is not None and abs(value) >= 0.85:
                strong.append({"a": names[i], "b": names[j], "correlation": round(value, 4)})
    strong.sort(key=lambda p: abs(p["correlation"]), reverse=True)
    return {
        "columns": names,
        "matrix": matrix,
        "strong_pairs": strong[:20],
        "truncated": len(numeric_cols) > limit,
    }


def _target_relationships(frame: pd.DataFrame, target: str, columns: list[dict], task: str) -> list[dict]:
    """Feature-to-target association, computed with the right statistic per type."""
    out: list[dict] = []
    y_raw = frame[target]
    mask = y_raw.notna()
    if mask.sum() < 5:
        return out

    for col in columns:
        name = col["name"]
        if name == target or col["kind"] in (CONSTANT, TEXT, DATETIME) or col["is_id_like"]:
            continue
        x = frame[name]
        pair = mask & x.notna()
        if pair.sum() < 5:
            continue
        xs, ys = x[pair], y_raw[pair]
        try:
            if task == "regression":
                if col["kind"] in (NUMERIC, BOOLEAN) and pd.api.types.is_numeric_dtype(xs):
                    value = _safe_float(pd.to_numeric(xs, errors="coerce").corr(pd.to_numeric(ys, errors="coerce")))
                    if value is not None:
                        out.append({"feature": name, "statistic": "pearson_r", "value": round(value, 4),
                                    "strength": round(abs(value), 4)})
                else:
                    value = _correlation_ratio(xs.astype(str), pd.to_numeric(ys, errors="coerce"))
                    if value is not None:
                        out.append({"feature": name, "statistic": "correlation_ratio_eta", "value": round(value, 4),
                                    "strength": round(value, 4)})
            else:
                if col["kind"] in (NUMERIC, BOOLEAN) and pd.api.types.is_numeric_dtype(xs):
                    value = _correlation_ratio(ys.astype(str), pd.to_numeric(xs, errors="coerce"))
                    if value is not None:
                        out.append({"feature": name, "statistic": "correlation_ratio_eta", "value": round(value, 4),
                                    "strength": round(value, 4)})
                else:
                    value = _cramers_v(xs.astype(str), ys.astype(str))
                    if value is not None:
                        out.append({"feature": name, "statistic": "cramers_v", "value": round(value, 4),
                                    "strength": round(value, 4)})
        except Exception:  # noqa: BLE001 - a single unusable column must not fail profiling
            continue

    out.sort(key=lambda r: r["strength"], reverse=True)
    return out


def _correlation_ratio(categories: pd.Series, values: pd.Series) -> float | None:
    """Eta: association between a categorical grouping and a numeric variable."""
    values = values.dropna()
    categories = categories.loc[values.index]
    if values.empty or categories.nunique() < 2:
        return None
    grand_mean = values.mean()
    total_ss = float(((values - grand_mean) ** 2).sum())
    if total_ss <= 0:
        return None
    between = 0.0
    for _, group in values.groupby(categories):
        between += len(group) * (float(group.mean()) - float(grand_mean)) ** 2
    return _safe_float(math.sqrt(max(between / total_ss, 0.0)))


def _cramers_v(a: pd.Series, b: pd.Series) -> float | None:
    """Bias-corrected Cramer's V between two categorical variables."""
    table = pd.crosstab(a, b)
    if table.size == 0 or min(table.shape) < 2:
        return None
    observed = table.to_numpy(dtype=float)
    n = observed.sum()
    if n <= 0:
        return None
    row = observed.sum(axis=1, keepdims=True)
    col = observed.sum(axis=0, keepdims=True)
    expected = row @ col / n
    with np.errstate(divide="ignore", invalid="ignore"):
        chi2 = float(np.nansum(np.where(expected > 0, (observed - expected) ** 2 / expected, 0.0)))
    phi2 = chi2 / n
    r, k = observed.shape
    phi2corr = max(0.0, phi2 - (k - 1) * (r - 1) / max(n - 1, 1))
    rcorr = r - (r - 1) ** 2 / max(n - 1, 1)
    kcorr = k - (k - 1) ** 2 / max(n - 1, 1)
    denom = min(kcorr - 1, rcorr - 1)
    if denom <= 0:
        return None
    return _safe_float(math.sqrt(phi2corr / denom))


# --------------------------------------------------------------------------- #
# Task detection
# --------------------------------------------------------------------------- #
def detect_task(frame: pd.DataFrame, target: str | None, columns: list[dict]) -> dict:
    """Classify the supervised learning task with an explicit confidence."""
    if not target:
        return {
            "task": "unknown",
            "confidence": 0.0,
            "reason": "No target column was identified, so the learning task cannot be determined.",
            "supported": False,
            "n_classes": None,
        }

    col = next((c for c in columns if c["name"] == target), None)
    if col is None:
        return {
            "task": "unknown", "confidence": 0.0,
            "reason": f"Target '{target}' is not present in the dataset.",
            "supported": False, "n_classes": None,
        }

    series = frame[target].dropna()
    n_unique = int(series.nunique())
    n = len(series)

    if col["kind"] == TEXT:
        return {
            "task": "unsupported", "confidence": 0.9,
            "reason": f"Target '{target}' contains free-form text; ALTAIR's engine covers tabular "
                      "classification and regression only.",
            "supported": False, "n_classes": n_unique,
        }
    if col["kind"] == DATETIME:
        return {
            "task": "unsupported", "confidence": 0.88,
            "reason": f"Target '{target}' is a datetime; forecasting is outside this release's scope.",
            "supported": False, "n_classes": None,
        }
    if n_unique <= 1:
        return {
            "task": "unsupported", "confidence": 0.95,
            "reason": f"Target '{target}' has a single distinct value, so there is nothing to learn.",
            "supported": False, "n_classes": n_unique,
        }

    is_numeric = pd.api.types.is_numeric_dtype(series)
    cardinality_ratio = n_unique / max(n, 1)

    if n_unique == 2:
        return {
            "task": "binary_classification", "confidence": 0.96,
            "reason": f"Target variable has exactly 2 distinct values ({', '.join(map(str, series.unique()[:2]))}).",
            "supported": True, "n_classes": 2,
        }

    if not is_numeric:
        confidence = 0.94 if n_unique <= 50 else 0.7
        return {
            "task": "multiclass_classification", "confidence": confidence,
            "reason": f"Target variable is categorical with {n_unique} unique classes.",
            "supported": True, "n_classes": n_unique,
        }

    # Numeric target: decide between discrete class codes and a continuous quantity.
    try:
        integral = bool(np.all(np.mod(series.astype(float).to_numpy(), 1) == 0))
    except (TypeError, ValueError):
        integral = False

    if integral and n_unique <= 20 and cardinality_ratio < 0.05:
        return {
            "task": "multiclass_classification", "confidence": 0.82,
            "reason": f"Target is integer-valued with only {n_unique} distinct levels across {n:,} rows, "
                      "which indicates encoded class labels rather than a continuous quantity.",
            "supported": True, "n_classes": n_unique,
        }

    confidence = 0.95 if cardinality_ratio > 0.2 or n_unique > 100 else 0.78
    return {
        "task": "regression", "confidence": confidence,
        "reason": f"Target is continuous numeric with {n_unique:,} distinct values "
                  f"({cardinality_ratio:.1%} of rows are unique).",
        "supported": True, "n_classes": None,
    }


# --------------------------------------------------------------------------- #
# Leakage & warnings
# --------------------------------------------------------------------------- #
def _detect_leakage(relationships: list[dict], columns: list[dict], target: str | None) -> list[dict]:
    risks: list[dict] = []
    for rel in relationships:
        if rel["strength"] >= 0.98:
            risks.append({
                "feature": rel["feature"], "severity": "high",
                "statistic": rel["statistic"], "value": rel["value"],
                "reason": f"'{rel['feature']}' is almost perfectly associated with the target "
                          f"({rel['statistic']}={rel['value']}). This usually means the feature is a copy or "
                          "a post-outcome derivative of the label.",
            })
        elif rel["strength"] >= 0.92:
            risks.append({
                "feature": rel["feature"], "severity": "medium",
                "statistic": rel["statistic"], "value": rel["value"],
                "reason": f"'{rel['feature']}' is very strongly associated with the target "
                          f"({rel['statistic']}={rel['value']}); verify it is available at prediction time.",
            })
    for col in columns:
        if col["name"] == target:
            continue
        if _LEAKY_NAME_PATTERN.search(col["name"]):
            risks.append({
                "feature": col["name"], "severity": "medium", "statistic": "name_heuristic", "value": None,
                "reason": f"Column name '{col['name']}' suggests a value derived after the outcome is known.",
            })
    return risks


def _high_missing_columns(columns: list[dict], target: str | None) -> list[dict]:
    """Columns that are mostly missing, which the table-wide ratio can hide."""
    return sorted(
        ({"feature": c["name"], "missing_ratio": c["missing_ratio"]} for c in columns
         if c["name"] != target and not c["is_id_like"] and c["missing_ratio"] >= HIGH_MISSING_COLUMN_RATIO),
        key=lambda r: -r["missing_ratio"],
    )


def _informative_missingness(frame: pd.DataFrame, columns: list[dict], target: str | None,
                             task: str) -> list[dict]:
    """Features whose *missingness* is associated with the target (data not missing at random).

    Filling such a column with its median or mode erases a real signal and
    biases the comparison; a missing-indicator keeps it.
    """
    if not target or task not in ("binary_classification", "multiclass_classification", "regression"):
        return []
    y = frame[target]
    mask = y.notna()
    out: list[dict] = []
    for col in columns:
        name = col["name"]
        if name == target or col["is_id_like"] or col["missing_ratio"] < INFORMATIVE_MISSING_MIN_RATIO:
            continue
        indicator = frame[name].isna()[mask].map({True: "missing", False: "present"})
        if indicator.nunique() < 2:
            continue
        try:
            if task == "regression":
                value = _correlation_ratio(indicator, pd.to_numeric(y[mask], errors="coerce"))
                statistic = "correlation_ratio_eta"
            else:
                value = _cramers_v(indicator, y[mask].astype(str))
                statistic = "cramers_v"
        except Exception:  # noqa: BLE001 - one unusable column must not fail profiling
            continue
        if value is not None and value >= INFORMATIVE_MISSING_MIN_ASSOCIATION:
            out.append({"feature": name, "missing_ratio": col["missing_ratio"],
                        "statistic": statistic, "value": round(value, 4)})
    return sorted(out, key=lambda r: -r["value"])


def _disguised_missing(frame: pd.DataFrame, columns: list[dict], target: str | None) -> list[dict]:
    """Categorical/text columns that encode missing values as a placeholder string."""
    n_rows = max(len(frame), 1)
    out: list[dict] = []
    for col in columns:
        name = col["name"]
        if name == target or col["kind"] not in (CATEGORICAL, TEXT, BOOLEAN, CONSTANT):
            continue
        values = frame[name].dropna()
        if values.empty or pd.api.types.is_numeric_dtype(values):
            continue
        stripped = values.astype(str).str.strip()
        hits = stripped[stripped.str.lower().isin(_MISSING_TOKENS) | (stripped == "")]
        if len(hits) / n_rows >= 0.005:
            out.append({
                "feature": name, "count": int(len(hits)), "ratio": round(len(hits) / n_rows, 6),
                "tokens": [neutralize_cell(t) for t in sorted(set(hits.tolist()))[:5]],
            })
    return sorted(out, key=lambda r: -r["ratio"])


def _sentinel_values(frame: pd.DataFrame, columns: list[dict], target: str | None) -> list[dict]:
    """Numeric columns where a conventional code (999, -1, ...) stands in for "no value".

    Flagged only when the code covers at least 1% of rows and sits far outside
    the rest of the column's range, so ordinary values like age 99 are not.
    """
    out: list[dict] = []
    for col in columns:
        name = col["name"]
        if name == target or col["kind"] != NUMERIC:
            continue
        values = pd.to_numeric(frame[name], errors="coerce").dropna()
        if len(values) < 20:
            continue
        counts = values.value_counts()
        for code in _SENTINEL_CODES:
            n = int(counts.get(code, 0))
            if n / len(values) < 0.01:
                continue
            rest = values[values != code]
            if rest.empty:
                continue
            if code > 0:
                isolated = code == values.max() and code >= 2 * max(float(rest.max()), 1.0)
                rest_extreme = float(rest.max())
            else:
                isolated = code == values.min() and float(rest.min()) >= 0
                rest_extreme = float(rest.min())
            if isolated:
                out.append({"feature": name, "code": code, "count": n,
                            "ratio": round(n / len(values), 6), "rest_extreme": rest_extreme})
                break
    return out


def _build_warnings(profile: dict) -> list[dict]:
    w: list[dict] = []
    add = lambda code, sev, msg, **kw: w.append({"code": code, "severity": sev, "message": msg, **kw})  # noqa: E731

    if profile["missing_ratio"] > 0.4:
        add("excessive_missing", "high",
            f"{profile['missing_ratio']:.1%} of all cells are missing. Imputation will dominate the signal.")
    elif profile["missing_ratio"] > 0.15:
        add("substantial_missing", "medium",
            f"{profile['missing_ratio']:.1%} of cells are missing; imputation strategy will affect results.")

    high_missing = profile.get("high_missing_features") or []
    if high_missing:
        add("high_missing_columns", "high" if high_missing[0]["missing_ratio"] >= 0.6 else "medium",
            f"{len(high_missing)} column(s) are mostly missing, which the overall missing ratio hides: "
            + ", ".join(f"{r['feature']} ({r['missing_ratio']:.1%})" for r in high_missing[:6])
            + ". Imputing them invents most of their values.")
    for r in profile.get("informative_missingness") or []:
        add("informative_missingness", "medium",
            f"Whether '{r['feature']}' is missing is itself associated with the target "
            f"({r['statistic']}={r['value']}; {r['missing_ratio']:.1%} missing). The data is not missing at "
            "random: median/mode imputation erases this signal, a missing-indicator keeps it.",
            feature=r["feature"])
    disguised = profile.get("disguised_missing") or []
    if disguised:
        add("disguised_missing", "medium",
            f"{len(disguised)} column(s) use placeholder values that are not counted as missing: "
            + ", ".join(f"{r['feature']} ({r['ratio']:.1%} '{r['tokens'][0]}')" for r in disguised[:6])
            + ". The real missing ratio is higher than reported; decide whether these are a category or a gap.")
    for r in profile.get("sentinel_values") or []:
        add("sentinel_values", "medium",
            f"'{r['feature']}' uses {r['code']:g} for {r['ratio']:.1%} of rows, far outside the rest of its "
            f"range (next value {r['rest_extreme']:g}). This is probably a code for 'not applicable', and "
            "treating it as a number distorts scaling and linear models.",
            feature=r["feature"])

    if profile["duplicate_rows"] > 0:
        ratio = profile["duplicate_rows"] / max(profile["rows"], 1)
        add("duplicate_rows", "high" if ratio > 0.05 else "low",
            f"{profile['duplicate_rows']:,} duplicate rows ({ratio:.1%}). Duplicates that straddle the "
            "train/test split inflate held-out scores.")

    if profile["rows"] < 100:
        add("insufficient_samples", "high",
            f"Only {profile['rows']} rows. Held-out estimates will have very wide confidence intervals.")
    elif profile["rows"] < 500:
        add("small_dataset", "medium",
            f"{profile['rows']} rows is small; prefer regularised or low-variance models and repeated CV.")

    if profile["features"] > 1 and profile["rows"] / max(profile["features"] - 1, 1) < 10:
        add("high_dimensionality", "high",
            f"Only {profile['rows'] / max(profile['features'] - 1, 1):.1f} rows per feature. "
            "High-capacity models will overfit without regularisation or feature selection.")

    if profile["constant_features"]:
        add("constant_features", "low",
            f"{len(profile['constant_features'])} constant/near-constant feature(s) carry no signal: "
            + ", ".join(profile["constant_features"][:6]))
    if profile["id_like_features"]:
        add("identifier_features", "medium",
            f"{len(profile['id_like_features'])} identifier-like column(s) excluded from modelling: "
            + ", ".join(profile["id_like_features"][:6]))
    if profile["high_cardinality_features"]:
        add("high_cardinality", "medium",
            "High-cardinality categorical features need target/ordinal encoding rather than one-hot: "
            + ", ".join(profile["high_cardinality_features"][:6]))

    imb = profile.get("imbalance")
    if imb and imb.get("ratio") and imb["ratio"] >= 10:
        add("severe_class_imbalance", "high",
            f"Class imbalance ratio {imb['ratio']:.1f}:1 (minority class '{imb['minority_class']}' at "
            f"{imb['minority_ratio']:.2%}). Accuracy is not a valid selection metric here.")
    elif imb and imb.get("ratio") and imb["ratio"] >= 3:
        add("class_imbalance", "medium",
            f"Class imbalance ratio {imb['ratio']:.1f}:1. Prefer macro-F1 or ROC-AUC over raw accuracy.")

    if imb and imb.get("min_class_count") is not None and imb["min_class_count"] < 5:
        add("rare_class", "high",
            f"The rarest class has only {imb['min_class_count']} example(s); stratified k-fold cannot be "
            "formed reliably.")

    for risk in profile.get("leakage_risks", []):
        add("potential_leakage", risk["severity"], risk["reason"], feature=risk["feature"])

    if profile.get("strong_feature_pairs"):
        add("multicollinearity", "low",
            f"{len(profile['strong_feature_pairs'])} feature pair(s) with |r| >= 0.85. Linear model "
            "coefficients will be unstable; tree ensembles are unaffected.")
    return w


# --------------------------------------------------------------------------- #
# Entry point
# --------------------------------------------------------------------------- #
def build_profile(
    frame: pd.DataFrame,
    *,
    target: str | None = None,
    truncated: bool = False,
    source_rows: int | None = None,
) -> dict:
    """Produce the complete Dataset Profile for a loaded DataFrame."""
    started = time.perf_counter()
    n_rows, n_cols = frame.shape

    columns = [profile_column(frame[c], str(c), n_rows) for c in frame.columns]
    by_kind: dict[str, list[str]] = {}
    for c in columns:
        by_kind.setdefault(c["kind"], []).append(c["name"])

    target_detection = None
    target_source = "user"
    if target and target not in frame.columns:
        target_detection = {"target": None, "confidence": 0.0,
                            "reasons": [f"Requested target '{target}' is not a column in this dataset."]}
        target = None
    if not target:
        target_detection = detect_target(frame, columns)
        target = target_detection["target"]
        target_source = "inferred" if target else "pending"

    task_info = detect_task(frame, target, columns)

    total_cells = n_rows * max(n_cols, 1)
    missing_cells = int(frame.isna().sum().sum())
    duplicate_rows = int(frame.duplicated().sum())

    numeric_cols = [c["name"] for c in columns if c["kind"] == NUMERIC]
    correlations = _correlation_matrix(frame, numeric_cols)
    relationships = _target_relationships(frame, target, columns, task_info["task"]) if target else []

    imbalance = None
    class_distribution: list[dict] = []
    if target and task_info["task"] in ("binary_classification", "multiclass_classification"):
        counts = frame[target].dropna().astype(str).value_counts()
        total = int(counts.sum())
        class_distribution = [
            {"label": neutralize_cell(str(k)), "count": int(v), "ratio": round(int(v) / total, 6)}
            for k, v in counts.items()
        ]
        if len(counts) >= 2:
            imbalance = {
                "ratio": round(float(counts.max() / max(counts.min(), 1)), 4),
                "majority_class": neutralize_cell(str(counts.idxmax())),
                "minority_class": neutralize_cell(str(counts.idxmin())),
                "minority_ratio": round(float(counts.min() / total), 6),
                "min_class_count": int(counts.min()),
                "n_classes": int(len(counts)),
            }

    target_stats = None
    if target and task_info["task"] == "regression":
        values = pd.to_numeric(frame[target], errors="coerce").dropna()
        if len(values):
            stats, outliers = _numeric_stats(values)
            target_stats = {"stats": stats, "outliers": outliers, "histogram": _histogram(values, 30)}

    constant_features = [c["name"] for c in columns if c["is_constant"] or c["is_near_constant"]]
    id_like = [c["name"] for c in columns if c["is_id_like"] and c["name"] != target]
    high_card = [
        c["name"] for c in columns
        if c["kind"] == CATEGORICAL and c["unique"] > 50 and c["name"] != target
    ]
    usable_features = [
        c["name"] for c in columns
        if c["name"] != target and not c["is_constant"] and not c["is_id_like"] and c["kind"] != TEXT
    ]

    leakage = _detect_leakage(relationships, columns, target)
    high_missing = _high_missing_columns(columns, target)
    informative_missing = _informative_missingness(frame, columns, target, task_info["task"])
    disguised_missing = _disguised_missing(frame, columns, target)
    sentinels = _sentinel_values(frame, columns, target)

    profile: dict[str, Any] = {
        "profile_version": PROFILE_VERSION,
        "rows": int(n_rows),
        "features": int(n_cols),
        "source_rows": int(source_rows) if source_rows is not None else int(n_rows),
        "sampled": bool(truncated),
        "numerical_features": len(by_kind.get(NUMERIC, [])),
        "categorical_features": len(by_kind.get(CATEGORICAL, [])) + len(by_kind.get(BOOLEAN, [])),
        "datetime_features": len(by_kind.get(DATETIME, [])),
        "text_features": len(by_kind.get(TEXT, [])),
        "constant_features": constant_features,
        "id_like_features": id_like,
        "high_cardinality_features": high_card,
        "usable_feature_count": len(usable_features),
        "usable_features": usable_features,
        "missing_cells": missing_cells,
        "missing_ratio": round(missing_cells / max(total_cells, 1), 6),
        "columns_with_missing": sum(1 for c in columns if c["missing"] > 0),
        "high_missing_features": high_missing,
        "informative_missingness": informative_missing,
        "disguised_missing": disguised_missing,
        "sentinel_values": sentinels,
        "duplicate_rows": duplicate_rows,
        "duplicate_ratio": round(duplicate_rows / max(n_rows, 1), 6),
        "target": target,
        "target_source": target_source,
        "target_detection": target_detection,
        "target_kind": next((c["kind"] for c in columns if c["name"] == target), None),
        "target_missing_ratio": next((c["missing_ratio"] for c in columns if c["name"] == target), None),
        "task": task_info["task"],
        "task_confidence": task_info["confidence"],
        "task_reason": task_info["reason"],
        "task_supported": task_info["supported"],
        "n_classes": task_info["n_classes"],
        "class_distribution": class_distribution,
        "imbalance": imbalance,
        "target_stats": target_stats,
        "samples_per_feature": round(n_rows / max(len(usable_features), 1), 2),
        "dimensionality": "high" if len(usable_features) > 0 and n_rows / len(usable_features) < 10 else "normal",
        "strong_feature_pairs": correlations["strong_pairs"],
        "target_relationships": relationships[:30],
        "top_predictors": [r["feature"] for r in relationships[:5]],
        "leakage_risks": leakage,
    }
    profile["warnings"] = _build_warnings(profile)
    profile["profiling_seconds"] = round(time.perf_counter() - started, 3)

    return {"profile": profile, "columns": columns, "correlations": correlations,
            "warnings": profile["warnings"], "task": task_info}
