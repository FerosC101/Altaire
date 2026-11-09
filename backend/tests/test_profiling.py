"""Dataset profiling: the deterministic layer everything else depends on."""
from __future__ import annotations

import numpy as np
import pandas as pd

from app.core import profiling


def test_regression_target_is_not_mistaken_for_an_identifier(regression_frame):
    """A continuous target is near-unique by nature; that must not exclude it.

    This is the failure that silently turns a regression problem into nonsense:
    'price' is dropped as an id, and some low-cardinality feature becomes the target.
    """
    result = profiling.build_profile(regression_frame)
    profile = result["profile"]

    assert profile["target"] == "price"
    assert profile["task"] == "regression"
    assert "price" not in profile["id_like_features"]
    assert "listing_id" in profile["id_like_features"]


def test_sequential_integer_key_is_detected_as_identifier():
    frame = pd.DataFrame({
        "row_number": range(500),
        "value": np.random.default_rng(0).normal(size=500),
        "label": ["a", "b"] * 250,
    })
    result = profiling.build_profile(frame)
    assert "row_number" in result["profile"]["id_like_features"]


def test_binary_classification_detected_with_imbalance(binary_frame):
    result = profiling.build_profile(binary_frame, target="churned")
    profile = result["profile"]

    assert profile["task"] == "binary_classification"
    assert profile["task_confidence"] > 0.9
    assert profile["imbalance"] is not None
    assert profile["imbalance"]["n_classes"] == 2
    assert profile["target_source"] == "user"


def test_multiclass_detected_from_categorical_target(multiclass_frame):
    result = profiling.build_profile(multiclass_frame, target="region")
    assert result["profile"]["task"] == "multiclass_classification"
    assert result["profile"]["n_classes"] == 4


def test_integer_class_codes_are_not_treated_as_regression():
    frame = pd.DataFrame({
        "f1": np.random.default_rng(1).normal(size=800),
        "f2": np.random.default_rng(2).normal(size=800),
        "target": np.random.default_rng(3).integers(0, 4, 800),
    })
    result = profiling.build_profile(frame, target="target")
    assert result["profile"]["task"] == "multiclass_classification"


def test_constant_and_near_constant_features_are_flagged():
    rng = np.random.default_rng(7)
    n = 400
    frame = pd.DataFrame({
        "constant": ["same"] * n,
        "near_constant": ["x"] * (n - 2) + ["y", "z"],
        "signal": rng.normal(size=n),
        "label": rng.choice(["a", "b"], n),
    })
    profile = profiling.build_profile(frame, target="label")["profile"]
    assert "constant" in profile["constant_features"]
    assert "near_constant" in profile["constant_features"]


def test_leakage_is_detected_when_a_feature_copies_the_target():
    rng = np.random.default_rng(9)
    n = 400
    target = rng.normal(size=n)
    frame = pd.DataFrame({
        "noise": rng.normal(size=n),
        "leaky_copy": target * 1.0001,
        "outcome": target,
    })
    profile = profiling.build_profile(frame, target="outcome")["profile"]
    features = {risk["feature"] for risk in profile["leakage_risks"]}
    assert "leaky_copy" in features
    assert any(risk["severity"] == "high" for risk in profile["leakage_risks"])


def test_missing_values_and_duplicates_are_counted():
    frame = pd.DataFrame({
        "a": [1.0, 2.0, None, 4.0, 1.0],
        "b": ["x", "y", "z", "w", "x"],
        "label": ["p", "q", "p", "q", "p"],
    })
    profile = profiling.build_profile(frame, target="label")["profile"]
    assert profile["missing_cells"] == 1
    assert profile["duplicate_rows"] == 1
    assert profile["columns_with_missing"] == 1


def test_unsupported_target_types_are_rejected_clearly():
    frame = pd.DataFrame({
        "f": range(100),
        "notes": [f"a longer free text field number {i} with several words" for i in range(100)],
    })
    columns = [profiling.profile_column(frame[c], c, len(frame)) for c in frame.columns]
    info = profiling.detect_task(frame, "notes", columns)
    assert info["supported"] is False


def test_warnings_include_severity_and_message(binary_frame):
    profile = profiling.build_profile(binary_frame, target="churned")["profile"]
    for warning in profile["warnings"]:
        assert warning["severity"] in ("high", "medium", "low", "info")
        assert warning["message"]
