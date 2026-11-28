"""Profiling heuristics on real and real-shaped data.

The synthetic demo only exercises problems ALTAIR put there itself. These tests
pin the heuristics against problems documented by a dataset's own authors
(UCI Bank Marketing, see tests/fixtures/README.md) and against the missing-data
patterns of the Titanic passenger list, reproduced synthetically.
"""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from app.agents.base import AgentContext
from app.agents.skeptic import SkepticAgent
from app.core import algorithms as algo
from app.core import dataset_io, experiments, profiling
from app.mcp import ToolContext

FIXTURES = Path(__file__).parent / "fixtures"


def _codes(profile: dict) -> set[str]:
    return {w["code"] for w in profile["warnings"]}


def _profile(frame: pd.DataFrame, target: str | None = None) -> dict:
    result = profiling.build_profile(frame, target=target)
    profile = result["profile"]
    profile["_columns"] = result["columns"]
    return profile


# ------------------------------------------------------------ Bank Marketing
@pytest.fixture(scope="module")
def bank_frame() -> pd.DataFrame:
    return dataset_io.load_csv(FIXTURES / "bank_marketing_sample.csv").frame


@pytest.fixture(scope="module")
def bank_profile(bank_frame) -> dict:
    return _profile(bank_frame)


def test_bank_target_task_and_imbalance(bank_profile):
    assert bank_profile["target"] == "y"
    assert bank_profile["task"] == "binary_classification"
    assert 7 <= bank_profile["imbalance"]["ratio"] < 10
    assert "class_imbalance" in _codes(bank_profile)


def test_bank_unknown_strings_are_reported_as_disguised_missing(bank_profile):
    # pandas reads "unknown" as a real category, so the plain missing ratio is 0.
    assert bank_profile["missing_ratio"] == 0
    flagged = {r["feature"]: r for r in bank_profile["disguised_missing"]}
    assert {"default", "education", "housing", "loan"} <= set(flagged)
    assert flagged["default"]["tokens"] == ["unknown"]
    assert flagged["default"]["ratio"] > 0.15
    assert "disguised_missing" in _codes(bank_profile)


def test_bank_pdays_999_is_reported_as_a_sentinel(bank_profile):
    sentinels = {r["feature"]: r for r in bank_profile["sentinel_values"]}
    assert set(sentinels) == {"pdays"}
    assert sentinels["pdays"]["code"] == 999
    assert sentinels["pdays"]["ratio"] > 0.9


def test_bank_duration_leak_is_put_in_front_of_the_user(bank_frame, bank_profile):
    # duration's association (eta ~0.4) is indistinguishable from honest strong
    # predictors, so it is deliberately not a statistical leakage flag...
    assert "duration" not in {r["feature"] for r in bank_profile["leakage_risks"]}
    # ...but the Skeptic must name it as the first thing to verify.
    assert bank_profile["top_predictors"][0] == "duration"
    challenges = _skeptic_challenges(bank_frame, bank_profile)
    availability = challenges["prediction_time_availability"]
    assert availability["evidence"].index("duration") < availability["evidence"].index(",")
    assert "placeholder_values" in challenges


# --------------------------------------------- Titanic-shaped missingness
@pytest.fixture(scope="module")
def cabin_frame() -> pd.DataFrame:
    """Mirrors Titanic: 'cabin' is ~77% missing, and missing mostly for those who died."""
    rng = np.random.default_rng(1912)
    n = 900
    survived = rng.random(n) < 0.38
    has_cabin = np.where(survived, rng.random(n) < 0.40, rng.random(n) < 0.12)
    return pd.DataFrame({
        "passenger_id": np.arange(n),
        "fare": rng.gamma(2.0, 15.0, n).round(2),
        "sex": rng.choice(["male", "female"], n),
        "pclass": rng.choice([1, 2, 3], n),
        "sibsp": rng.poisson(0.5, n),
        "parch": rng.poisson(0.4, n),
        "embarked": rng.choice(["S", "C", "Q"], n),
        "cabin": np.where(has_cabin, rng.choice(["B5", "C23", "C85", "E12", "D33"], n), None),
        "survived": survived.astype(int),
    })


def test_mostly_missing_column_is_flagged_even_when_overall_ratio_is_low(cabin_frame):
    profile = _profile(cabin_frame, "survived")
    assert profile["missing_ratio"] < 0.15  # the old table-wide check stays silent
    assert [r["feature"] for r in profile["high_missing_features"]] == ["cabin"]
    assert "high_missing_columns" in _codes(profile)


def test_missingness_that_predicts_the_target_is_flagged(cabin_frame):
    profile = _profile(cabin_frame, "survived")
    informative = {r["feature"]: r for r in profile["informative_missingness"]}
    assert set(informative) == {"cabin"}
    assert informative["cabin"]["value"] >= 0.1
    challenges = _skeptic_challenges(cabin_frame, profile, algorithm="logistic_regression")
    assert "informative_missingness" in challenges
    assert challenges["imputation_bias"]["severity"] == "high"


def test_random_missingness_is_not_flagged():
    rng = np.random.default_rng(3)
    n = 1000
    frame = pd.DataFrame({"x": rng.normal(size=n), "y": rng.integers(0, 2, n)})
    frame.loc[rng.random(n) < 0.2, "x"] = np.nan
    profile = profiling.build_profile(frame, target="y")["profile"]
    assert profile["informative_missingness"] == []


def test_ordinary_values_are_not_mistaken_for_sentinels():
    rng = np.random.default_rng(4)
    n = 500
    frame = pd.DataFrame({
        "age": np.r_[rng.integers(20, 99, n - 10), [99] * 10],  # 99 inside the range
        "balance": rng.normal(0, 100, n).round(),                # -1 among other negatives
        "y": rng.integers(0, 2, n),
    })
    profile = profiling.build_profile(frame, target="y")["profile"]
    assert profile["sentinel_values"] == []


def test_imputation_keeps_missingness_as_its_own_category(cabin_frame):
    """A missing categorical becomes an explicit level, not the most common cabin."""
    profile = _profile(cabin_frame, "survived")
    data = experiments.prepare_data(cabin_frame, profile, target="survived", task="binary_classification")
    assert "cabin" in data.categorical_features
    pipeline = experiments.build_pipeline(algo.get("logistic_regression"), data, seed=0, n_classes=2)
    pipeline.fit(data.X_train, data.y_train)
    encoded = pipeline.named_steps["preprocess"].transform(data.X_train)
    names = list(pipeline.named_steps["preprocess"].get_feature_names_out())
    missing_level = names.index(f"cabin_{experiments.MISSING_CATEGORY}")
    # Every row whose cabin was missing lands in the explicit level, none in a real cabin.
    was_missing = data.X_train["cabin"].isna().to_numpy()
    assert (encoded[was_missing, missing_level] == 1).all()
    assert (encoded[~was_missing, missing_level] == 0).all()


# ------------------------------------------------------------------ helpers
def _skeptic_challenges(frame: pd.DataFrame, profile: dict,
                        algorithm: str = "hist_gradient_boosting_classifier") -> dict:
    """Run the Skeptic against the given algorithm as the leading candidate."""
    columns = profile["_columns"]
    ranked = algo.rank_candidates(profile, profile["task"])
    ranked.sort(key=lambda c: c["algorithm"] != algorithm)  # put the requested one first
    state = {"candidates": {"candidates": [
        {**c, "why_appropriate": c["supporting_reasons"], "caveats": c["limiting_reasons"]} for c in ranked]}}
    ctx = AgentContext(
        project_id="test", iteration=1, profile=profile, columns=columns,
        tool_context=ToolContext(profile=profile, columns=columns, load_frame=lambda: frame),
        state=state, llm=None,
    )
    output = SkepticAgent().run(ctx)
    return {c["code"]: c for c in output.output["challenges"]}
