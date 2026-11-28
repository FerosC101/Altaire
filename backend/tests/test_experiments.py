"""The empirical engine: metric choice, leakage-safe splits, real training."""
from __future__ import annotations

import numpy as np
import pandas as pd
import pytest

from app.core import experiments as engine
from app.core import profiling
from app.errors import InsufficientClassesError, InsufficientSamplesError


def _profile(frame: pd.DataFrame, target: str) -> dict:
    result = profiling.build_profile(frame, target=target)
    profile = result["profile"]
    profile["_columns"] = result["columns"]
    return profile


# ------------------------------------------------------------ metric choice
def test_accuracy_is_not_used_when_classes_are_imbalanced():
    profile = {"imbalance": {"ratio": 12.0, "minority_ratio": 0.077}, "n_classes": 2}
    metric, reason = engine.select_primary_metric("binary_classification", profile)
    assert metric != "accuracy"
    assert metric == "average_precision"
    assert "accuracy" in reason.lower()


def test_moderately_imbalanced_binary_uses_roc_auc():
    profile = {"imbalance": {"ratio": 4.0, "minority_ratio": 0.2}, "n_classes": 2}
    metric, _ = engine.select_primary_metric("binary_classification", profile)
    assert metric == "roc_auc"


def test_multiclass_uses_macro_f1_so_rare_classes_count():
    profile = {"imbalance": {"ratio": 5.0}, "n_classes": 4}
    metric, reason = engine.select_primary_metric("multiclass_classification", profile)
    assert metric == "f1_macro"
    assert "class" in reason.lower()


def test_heavy_tailed_regression_target_selects_mae_over_r2():
    profile = {"target_stats": {"outliers": {"ratio": 0.09}, "stats": {"skew": 3.4}}}
    metric, reason = engine.select_primary_metric("regression", profile)
    assert metric == "mae"
    assert "outlier" in reason.lower() or "heavy-tailed" in reason.lower()


def test_well_behaved_regression_target_selects_r2():
    profile = {"target_stats": {"outliers": {"ratio": 0.01}, "stats": {"skew": 0.1}}}
    metric, _ = engine.select_primary_metric("regression", profile)
    assert metric == "r2"


# ------------------------------------------------------- data preparation
def test_identifier_and_constant_columns_are_dropped_from_features(binary_frame):
    profile = _profile(binary_frame, "churned")
    data = engine.prepare_data(binary_frame, profile, target="churned", task="binary_classification")
    all_features = data.numeric_features + data.categorical_features
    assert "record_id" not in all_features
    assert "x1" in all_features
    assert "category" in all_features


def test_split_is_stratified_for_classification(binary_frame):
    profile = _profile(binary_frame, "churned")
    data = engine.prepare_data(binary_frame, profile, target="churned", task="binary_classification")
    train_ratio = data.y_train.mean()
    test_ratio = data.y_test.mean()
    assert abs(train_ratio - test_ratio) < 0.06


def test_too_few_rows_raises_an_explained_error():
    frame = pd.DataFrame({"a": [1, 2, 3], "b": [4, 5, 6], "label": ["x", "y", "x"]})
    profile = _profile(frame, "label")
    with pytest.raises(InsufficientSamplesError) as excinfo:
        engine.prepare_data(frame, profile, target="label", task="binary_classification")
    assert "20" in str(excinfo.value)
    assert excinfo.value.remedy


def test_single_class_target_raises_insufficient_classes():
    rng = np.random.default_rng(4)
    frame = pd.DataFrame({
        "a": rng.normal(size=60),
        "b": rng.normal(size=60),
        "label": ["only"] * 60,
    })
    profile = _profile(frame, "label")
    profile["task"] = "binary_classification"
    with pytest.raises(InsufficientClassesError):
        engine.prepare_data(frame, profile, target="label", task="binary_classification")


# --------------------------------------------------------- full experiment
def test_classification_experiment_produces_real_metrics(binary_frame):
    profile = _profile(binary_frame, "churned")
    outcome = engine.run_experiment(
        binary_frame, profile, target="churned", task="binary_classification",
        candidates=["logistic_regression", "random_forest_classifier"], cv_folds=3,
    )
    assert outcome["n_completed"] == 2
    for result in outcome["results"]:
        assert result.status == "complete"
        assert 0.0 <= result.metrics["accuracy"] <= 1.0
        assert "f1_macro" in result.metrics
        assert result.cv_mean is not None
        assert result.train_seconds is not None
        # Selection uses the cross-validated mean, not the single test split.
        assert result.primary_score == pytest.approx(result.cv_mean)
        assert result.holdout_score is not None


def test_regression_experiment_reports_the_full_metric_set(regression_frame):
    profile = _profile(regression_frame, "price")
    outcome = engine.run_experiment(
        regression_frame, profile, target="price", task="regression",
        candidates=["linear_regression", "random_forest_regressor"], cv_folds=3,
    )
    assert outcome["primary_metric"] in ("r2", "mae")
    for result in outcome["results"]:
        assert result.status == "complete"
        for name in ("mae", "mse", "rmse", "r2"):
            assert name in result.metrics
        # A well-specified linear problem should be learnable.
        if result.algorithm_key == "linear_regression":
            assert result.metrics["r2"] > 0.8


def test_a_failing_candidate_does_not_abort_the_comparison(binary_frame):
    profile = _profile(binary_frame, "churned")
    outcome = engine.run_experiment(
        binary_frame, profile, target="churned", task="binary_classification",
        candidates=["logistic_regression", "not_a_real_algorithm"], cv_folds=3,
    )
    statuses = {r.algorithm_key: r.status for r in outcome["results"]}
    assert statuses["logistic_regression"] == "complete"
    assert statuses["not_a_real_algorithm"] == "skipped"
    assert outcome["n_completed"] == 1


def test_results_are_reproducible_for_a_fixed_seed(binary_frame):
    profile = _profile(binary_frame, "churned")
    kwargs = dict(target="churned", task="binary_classification",
                  candidates=["random_forest_classifier"], cv_folds=3, seed=42)
    first = engine.run_experiment(binary_frame, profile, **kwargs)
    second = engine.run_experiment(binary_frame, profile, **kwargs)
    assert first["results"][0].metrics == second["results"][0].metrics


# ---------------------------------------------------------------- XGBoost
# XGBoost is an optional library: on macOS it needs `brew install libomp`. When
# it cannot load, these tests skip with the reason (shown by pytest's -rs) rather
# than silently passing, so a degraded catalogue is visible in every test run.
def _require_xgboost() -> None:
    from app.core.algorithms import library_available, library_unavailable_reason

    if not library_available("xgboost"):
        pytest.skip(f"XGBoost unavailable: {library_unavailable_reason('xgboost')}")


def test_xgboost_classifier_trains_and_is_scored(binary_frame):
    _require_xgboost()
    profile = _profile(binary_frame, "churned")
    outcome = engine.run_experiment(
        binary_frame, profile, target="churned", task="binary_classification",
        candidates=["xgboost_classifier"], cv_folds=3,
    )
    (result,) = outcome["results"]
    assert result.status == "complete", result.error
    assert result.cv_mean is not None
    assert 0.0 <= result.metrics["accuracy"] <= 1.0


def test_xgboost_regressor_trains_and_is_scored(regression_frame):
    _require_xgboost()
    profile = _profile(regression_frame, "price")
    outcome = engine.run_experiment(
        regression_frame, profile, target="price", task="regression",
        candidates=["xgboost_regressor"], cv_folds=3,
    )
    (result,) = outcome["results"]
    assert result.status == "complete", result.error
    assert result.metrics["r2"] > 0.5
