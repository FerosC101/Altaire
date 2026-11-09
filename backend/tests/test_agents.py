"""Agent behaviour: candidate scoring, adversarial challenge, self-reflection."""
from __future__ import annotations

import pandas as pd

from app.agents.base import AgentContext
from app.agents.reflection import SelfReflectionAgent, _simpler_tie
from app.agents.skeptic import SkepticAgent
from app.core import algorithms as algo
from app.core import experiments as engine
from app.core import profiling, scoring
from app.mcp import ToolContext


def _profile(frame: pd.DataFrame, target: str) -> dict:
    result = profiling.build_profile(frame, target=target)
    profile = result["profile"]
    profile["_columns"] = result["columns"]
    return profile, result["columns"]


def _context(frame, profile, columns, state=None) -> AgentContext:
    return AgentContext(
        project_id="test", iteration=1, profile=profile, columns=columns,
        tool_context=ToolContext(profile=profile, columns=columns, load_frame=lambda: frame),
        state=state or {}, llm=None,
    )


# ------------------------------------------------------- candidate scoring
def test_candidates_are_scored_and_diverse(binary_frame):
    profile, _ = _profile(binary_frame, "churned")
    ranked = algo.rank_candidates(profile, "binary_classification", top_k=6)

    assert 2 <= len(ranked) <= 7
    assert all(0.0 <= c["suitability"] <= 1.0 for c in ranked)
    # A shortlist of six near-identical tree models tests nothing.
    assert len({c["family"] for c in ranked}) >= 3
    # An interpretable baseline is always retained so the Skeptic can invoke it.
    assert any(c["algorithm"] == "logistic_regression" for c in ranked)


def test_scoring_penalises_algorithms_that_cannot_scale():
    profile = {"rows": 500_000, "usable_feature_count": 20, "features": 21, "missing_ratio": 0.0,
               "samples_per_feature": 25_000, "categorical_features": 2}
    svm = algo.score_algorithm(algo.get("svm_classifier"), profile)
    boosting = algo.score_algorithm(algo.get("hist_gradient_boosting_classifier"), profile)
    assert svm["suitability"] < boosting["suitability"]
    assert any("ceiling" in reason or "scales poorly" in reason for reason in svm["limiting_reasons"])


def test_unavailable_libraries_are_excluded_from_candidates(monkeypatch):
    monkeypatch.setattr(algo, "library_available", lambda key: key == "scikit-learn")
    specs = algo.for_task("binary_classification")
    assert specs
    assert all(spec.library == "scikit-learn" for spec in specs)


# --------------------------------------------------------- skeptic agent
def test_skeptic_challenges_rather_than_agreeing(binary_frame):
    profile, columns = _profile(binary_frame, "churned")
    candidates = algo.rank_candidates(profile, "binary_classification")
    state = {"candidates": {"candidates": [
        {**c, "name": c["name"], "why_appropriate": c["supporting_reasons"], "caveats": c["limiting_reasons"]}
        for c in candidates]}}

    output = SkepticAgent().run(_context(binary_frame, profile, columns, state))

    assert output.output["verdict"] in ("PASS", "REJECT")
    assert output.output["challenges"], "the Skeptic must never return an empty challenge list"
    for challenge in output.output["challenges"]:
        # The structure the spec requires of every challenge.
        for field in ("challenge", "risk", "severity", "evidence", "recommendation"):
            assert challenge[field] is not None
    assert len(output.output["checks_performed"]) >= 8


def test_skeptic_blocks_when_the_dataset_is_far_too_small():
    frame = pd.DataFrame({
        "a": [0.1, 0.5, 0.9, 0.2, 0.7, 0.3] * 5,
        "b": [1.0, 2.0, 3.0, 4.0, 5.0, 6.0] * 5,
        "label": ["x", "y"] * 15,
    })
    profile, columns = _profile(frame, "label")
    candidates = algo.rank_candidates(profile, "binary_classification")
    state = {"candidates": {"candidates": [
        {**c, "why_appropriate": c["supporting_reasons"], "caveats": c["limiting_reasons"]}
        for c in candidates]}}
    output = SkepticAgent().run(_context(frame, profile, columns, state))
    codes = {c["code"] for c in output.output["challenges"]}
    assert "insufficient_samples" in codes or "high_dimensionality" in codes


def test_skeptic_flags_leakage_as_blocking():
    import numpy as np
    rng = np.random.default_rng(2)
    n = 400
    y = rng.integers(0, 2, n)
    frame = pd.DataFrame({
        "noise": rng.normal(size=n),
        "leaky": y + rng.normal(0, 0.001, n),
        "outcome": np.where(y == 1, "yes", "no"),
    })
    profile, columns = _profile(frame, "outcome")
    candidates = algo.rank_candidates(profile, "binary_classification")
    state = {"candidates": {"candidates": [
        {**c, "why_appropriate": c["supporting_reasons"], "caveats": c["limiting_reasons"]}
        for c in candidates]}}
    output = SkepticAgent().run(_context(frame, profile, columns, state))
    assert output.output["verdict"] == "REJECT"
    assert any(c["code"] == "leakage" for c in output.output["blocking_challenges"])


# ------------------------------------------------------ reflection agent
def test_reflection_prefers_a_simpler_model_that_ties_the_winner():
    ranking = [
        {"algorithm": "xgboost_classifier", "name": "XGBoost", "primary_score": 0.801, "cv_std": 0.02},
        {"algorithm": "logistic_regression", "name": "Logistic Regression", "primary_score": 0.795, "cv_std": 0.02},
    ]
    tie = _simpler_tie(ranking, ranking[0])
    assert tie is not None
    assert tie["algorithm"] == "logistic_regression"


def test_reflection_does_not_oscillate_when_the_simple_model_already_won():
    """A tie check anchored on an interpretable winner must return nothing.

    Returning a result here is what made the self-reflection loop revise the
    recommendation forever instead of converging.
    """
    ranking = [
        {"algorithm": "logistic_regression", "name": "Logistic Regression", "primary_score": 0.80, "cv_std": 0.02},
        {"algorithm": "decision_tree_classifier", "name": "Decision Tree", "primary_score": 0.79, "cv_std": 0.02},
    ]
    assert _simpler_tie(ranking, ranking[0]) is None


def test_reflection_validates_a_recommendation_the_evidence_supports(binary_frame):
    profile, columns = _profile(binary_frame, "churned")
    outcome = engine.run_experiment(
        binary_frame, profile, target="churned", task="binary_classification",
        candidates=["logistic_regression", "decision_tree_classifier"], cv_folds=3,
    )
    winner = outcome["winner"]
    candidates = [{"algorithm": winner, "name": winner, "library": "scikit-learn",
                   "suitability": 0.7, "why_appropriate": [], "caveats": []}]
    state = {
        "candidates": {"candidates": candidates},
        "experiment_outcome": outcome,
        "adversarial": {"verdict": "PASS", "challenges": [], "blocking_challenges": []},
        "proposed": {"algorithm": winner},
    }
    ctx = _context(binary_frame, profile, columns, state)
    ctx.tool_context.extras["experiment_outcome"] = outcome
    output = SelfReflectionAgent().run(ctx)

    assert output.output["supported"] is True
    assert output.output["should_change"] is False
    assert output.output["verdict"] == "validated"


# ----------------------------------------------------------- fusion layer
def test_final_confidence_combines_five_components_not_just_the_llm(binary_frame):
    profile, _ = _profile(binary_frame, "churned")
    outcome = engine.run_experiment(
        binary_frame, profile, target="churned", task="binary_classification",
        candidates=["logistic_regression", "random_forest_classifier"], cv_folds=3,
    )
    candidates = [
        {"algorithm": "logistic_regression", "name": "Logistic Regression", "library": "scikit-learn",
         "suitability": 0.7, "why_appropriate": [], "caveats": []},
        {"algorithm": "random_forest_classifier", "name": "Random Forest", "library": "scikit-learn",
         "suitability": 0.75, "why_appropriate": [], "caveats": []},
    ]
    payload = scoring.build_recommendation(
        profile=profile, candidates=candidates,
        adversarial={"verdict": "PASS", "challenges": [], "challenged_algorithm": "logistic_regression"},
        experiment_outcome=outcome,
        reflection={"should_change": False, "revised_ranking": [{"algorithm": outcome["winner"]}]},
        stage="final",
    )
    components = payload["score_breakdown"]["components"]
    assert set(components) == {"dataset_fit", "agent_reasoning", "adversarial", "empirical", "reflection"}
    assert payload["score_breakdown"]["weights"]["empirical"] >= 0.35
    assert 0.0 <= payload["confidence"] <= 0.99
    assert payload["justifications"]


def test_pre_experiment_recommendation_is_labelled_and_less_confident(binary_frame):
    profile, _ = _profile(binary_frame, "churned")
    candidates = [{"algorithm": "logistic_regression", "name": "Logistic Regression",
                   "library": "scikit-learn", "suitability": 0.7, "why_appropriate": [], "caveats": []}]
    payload = scoring.build_recommendation(profile=profile, candidates=candidates, stage="initial")
    assert payload["stage"] == "initial"
    assert "empirical" not in payload["score_breakdown"]["components"]
    assert any("No experiment" in j for j in payload["justifications"])


def test_an_untested_candidate_cannot_win(binary_frame):
    """A candidate with no measurement must not outrank a measured one."""
    profile, _ = _profile(binary_frame, "churned")
    outcome = engine.run_experiment(
        binary_frame, profile, target="churned", task="binary_classification",
        candidates=["logistic_regression"], cv_folds=3,
    )
    candidates = [
        {"algorithm": "svm_classifier", "name": "SVM", "library": "scikit-learn",
         "suitability": 0.99, "why_appropriate": [], "caveats": []},
        {"algorithm": "logistic_regression", "name": "Logistic Regression", "library": "scikit-learn",
         "suitability": 0.5, "why_appropriate": [], "caveats": []},
    ]
    payload = scoring.build_recommendation(
        profile=profile, candidates=candidates, experiment_outcome=outcome, stage="final")
    assert payload["algorithm"] == "logistic_regression"
