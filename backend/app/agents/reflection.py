"""Self-Reflection Agent - the loop that lets ALTAIR change its mind.

It compares the recommendation made *before* experiments with what the
experiments actually measured, and decides whether the original reasoning was
supported. When it is not, the agent names the failure mode, revises the ranking
and asks the orchestrator for another iteration.
"""
from __future__ import annotations

from ..core import experiments as exp
from .base import AgentContext, AgentOutput, BaseAgent


class SelfReflectionAgent(BaseAgent):
    key = "reflection_agent"
    name = "Self-Reflection Agent"
    role = "Audits the original recommendation against measured evidence"
    description = (
        "Receives the original recommendation, the agent reasoning, the adversarial findings and the "
        "experimental results, and answers one question: was the original recommendation supported? "
        "If not, it identifies the failure, revises the candidate ranking and returns the pipeline to "
        "multi-agent analysis."
    )
    tools = ("compare_models", "evaluate_model")

    def run(self, ctx: AgentContext) -> AgentOutput:
        outcome = ctx.state.get("experiment_outcome")
        candidates = (ctx.state.get("candidates") or {}).get("candidates", [])
        adversarial = ctx.state.get("adversarial") or {}
        original = _issued_recommendation(ctx, candidates) if candidates else None

        if not outcome or not original:
            return AgentOutput(
                summary="Reflection skipped: no experimental evidence was available.",
                current_task="Self-reflection",
                rationale=["Self-reflection requires both an original recommendation and measured results."],
                output={"supported": False, "should_change": False, "verdict": "inconclusive",
                        "evidence": [], "revised_ranking": []},
            )

        comparison = self.call_tool(ctx, "compare_models")
        metric = outcome["primary_metric"]
        metric_label = exp.METRIC_LABELS.get(metric, metric)
        ranking = comparison.get("ranking", [])
        separation = comparison.get("separation")

        if not ranking:
            return AgentOutput(
                summary="Reflection inconclusive: no candidate produced a usable score.",
                current_task="Self-reflection",
                rationale=["Every candidate failed or was skipped, so the original recommendation can be "
                           "neither confirmed nor refuted."],
                findings=[self.finding("No usable evidence",
                                       "All candidates failed to produce metrics.", severity="high")],
                output={"supported": False, "should_change": False, "verdict": "inconclusive",
                        "failure_mode": "no_results", "evidence": [], "revised_ranking": []},
            )

        empirical_winner = ranking[0]
        original_row = next((r for r in ranking if r["algorithm"] == original["algorithm"]), None)
        self.call_tool(ctx, "evaluate_model", algorithm=empirical_winner["algorithm"])

        evidence: list[dict] = [
            self.evidence_item("selection_metric", metric_label, "experiment",
                               note=outcome["primary_metric_reason"]),
            self.evidence_item("empirical_winner", empirical_winner["name"], "experiment",
                               note=f"{metric_label}={empirical_winner['primary_score']:.4f}"),
        ]

        supported = True
        should_change = False
        failure_mode: str | None = None
        preferred: str | None = None
        explanation_parts: list[str] = []

        original_is_interpretable = original["algorithm"] in _INTERPRETABLE

        if original_row is None:
            supported, should_change = False, True
            failure_mode = "original_candidate_failed"
            preferred = empirical_winner["algorithm"]
            failed_to_train = any(r.algorithm_key == original["algorithm"] and r.status == "failed"
                                  for r in outcome["results"])
            explanation_parts.append(
                f"The original recommendation {original['name']} produced no usable score: it "
                f"{'failed to train' if failed_to_train else 'was not evaluated'}. "
                "A recommendation that cannot be measured cannot be defended."
            )
        elif original_row["algorithm"] == empirical_winner["algorithm"]:
            simpler = _simpler_tie(ranking, original_row)
            if simpler:
                supported, should_change = False, True
                failure_mode = "unjustified_complexity"
                preferred = simpler["algorithm"]
                explanation_parts.append(
                    f"{original['name']} was the top scorer, but {simpler['name']} matches it within "
                    f"cross-validation noise ({simpler['primary_score']:.4f} vs "
                    f"{original_row['primary_score']:.4f}) while being substantially more interpretable. "
                    "The added complexity is not justified by the evidence."
                )
                evidence.append(self.evidence_item("simpler_alternative", simpler["name"], "experiment",
                                                   note=f"{metric_label}={simpler['primary_score']:.4f}"))
            else:
                explanation_parts.append(
                    f"The original recommendation {original['name']} was also the empirical winner on "
                    f"{metric_label} ({original_row['primary_score']:.4f}), so the pre-experiment "
                    "reasoning is confirmed by measurement."
                )
        else:
            gap = abs((empirical_winner["primary_score"] or 0) - (original_row["primary_score"] or 0))
            noise = max(empirical_winner.get("cv_std") or 0.0, original_row.get("cv_std") or 0.0)
            evidence.append(self.evidence_item("gap_vs_cv_noise", round(gap, 6), "experiment",
                                               note=f"cross-validation std {noise:.4f}"))
            if gap > noise:
                supported, should_change = False, True
                failure_mode = "outperformed_by_alternative"
                preferred = empirical_winner["algorithm"]
                explanation_parts.append(
                    f"The original recommendation {original['name']} was outperformed by "
                    f"{empirical_winner['name']} on {metric_label} "
                    f"({original_row['primary_score']:.4f} vs {empirical_winner['primary_score']:.4f}). "
                    f"The {gap:.4f} gap exceeds the {noise:.4f} cross-validation standard deviation, so "
                    "the difference is supported by the evidence rather than being fold noise."
                )
            elif original_is_interpretable:
                explanation_parts.append(
                    f"{empirical_winner['name']} scored marginally higher than {original['name']} "
                    f"({empirical_winner['primary_score']:.4f} vs {original_row['primary_score']:.4f}), "
                    f"but the {gap:.4f} gap is within the {noise:.4f} cross-validation standard "
                    f"deviation. With no measurable advantage, the more interpretable "
                    f"{original['name']} is retained."
                )
            else:
                simpler = _simpler_tie(ranking, empirical_winner)
                if simpler and simpler["algorithm"] != original["algorithm"]:
                    supported, should_change = False, True
                    failure_mode = "unjustified_complexity"
                    preferred = simpler["algorithm"]
                    explanation_parts.append(
                        f"Neither {original['name']} nor {empirical_winner['name']} separates from "
                        f"{simpler['name']}, which is far more interpretable and ties them within "
                        "cross-validation noise."
                    )
                else:
                    explanation_parts.append(
                        f"{empirical_winner['name']} scored higher than {original['name']} "
                        f"({empirical_winner['primary_score']:.4f} vs "
                        f"{original_row['primary_score']:.4f}), but the {gap:.4f} gap is within the "
                        f"{noise:.4f} cross-validation standard deviation. That is not sufficient "
                        "evidence to overturn the original reasoning."
                    )

        agreement = outcome.get("ranking_agreement") or {}
        if agreement and not agreement.get("agree"):
            explanation_parts.append(
                f"Cross-validation and the held-out split disagree about the winner "
                f"(cross-validation favours {agreement.get('cv_winner')}, the held-out split favours "
                f"{agreement.get('holdout_winner')}). ALTAIR selects on the cross-validated estimate, "
                "and this disagreement is recorded as a limitation."
            )
            evidence.append(self.evidence_item("cv_vs_holdout_agreement", "disagree", "experiment",
                                               note=f"CV: {agreement.get('cv_winner')}, "
                                                    f"holdout: {agreement.get('holdout_winner')}"))

        blocking = adversarial.get("blocking_challenges") or []
        if blocking:
            explanation_parts.append(
                f"{len(blocking)} unresolved blocking challenge(s) from adversarial verification remain: "
                + "; ".join(c["challenge"] for c in blocking[:2])
            )
            evidence.append(self.evidence_item("unresolved_blocking_challenges", len(blocking),
                                               "adversarial_verification"))

        if separation and not separation["statistically_separated"]:
            evidence.append(self.evidence_item("ranking_separation", "within noise", "experiment",
                                               note=separation["interpretation"]))
            explanation_parts.append(
                "The top two models are not statistically separated, so the final recommendation is "
                "reported with reduced confidence."
            )

        revised_ranking = [
            {"algorithm": row["algorithm"], "name": row["name"], "library": row["library"],
             "primary_score": row["primary_score"], "cv_mean": row["cv_mean"], "cv_std": row["cv_std"],
             "rank": i + 1}
            for i, row in enumerate(ranking)
        ]
        if should_change and preferred:
            revised_ranking.sort(key=lambda r: (r["algorithm"] != preferred, r["rank"]))
            for i, row in enumerate(revised_ranking):
                row["rank"] = i + 1

        revised_algorithm = revised_ranking[0]["name"] if should_change and revised_ranking else None
        verdict = "revised" if should_change else "validated"
        explanation = " ".join(explanation_parts)

        source, model = "deterministic", None
        data, model_name = self.augment(
            ctx,
            instruction=(
                "Audit this decision. Was the original recommendation supported by the experimental "
                "evidence? Base your answer only on the measurements given. "
                'Return JSON: {"supported": true|false, "should_change": true|false, '
                '"why": str, "what_evidence": [str]}. '
                "If the measured evidence contradicts the deterministic verdict provided, explain the "
                "discrepancy in `why` rather than asserting a different verdict."
            ),
            payload={
                "original_recommendation": {"algorithm": original["algorithm"], "name": original["name"],
                                            "reasons": original.get("why_appropriate", [])},
                "adversarial_verdict": adversarial.get("verdict"),
                "adversarial_challenges": [c["challenge"] for c in (adversarial.get("challenges") or [])[:6]],
                "selection_metric": metric,
                "metric_reason": outcome["primary_metric_reason"],
                "ranking": ranking,
                "separation": separation,
                "deterministic_verdict": {"supported": supported, "should_change": should_change,
                                          "failure_mode": failure_mode},
            },
            required_keys=("supported", "why"),
        )
        if data:
            source, model = "llm_augmented", model_name
            if isinstance(data.get("why"), str) and data["why"].strip():
                explanation = f"{explanation} {data['why'].strip()}"
            for item in (data.get("what_evidence") or [])[:4]:
                if isinstance(item, str) and item.strip():
                    evidence.append(self.evidence_item("agent_observation", item.strip(),
                                                       "llm_reasoning"))

        findings = [
            self.finding(
                "Was the original recommendation supported?",
                ("YES. " if supported else "NO. ") + explanation,
                severity="info" if supported else "high", category="reflection",
            ),
            self.finding(
                "Should the recommendation change?",
                (f"YES - revise to {revised_algorithm}." if should_change
                 else "NO - the original recommendation stands."),
                severity="high" if should_change else "info", category="reflection",
            ),
        ]
        if failure_mode:
            findings.append(self.finding("Identified failure", _FAILURE_LABELS.get(failure_mode, failure_mode),
                                         severity="high", category="failure_mode", code=failure_mode))

        return AgentOutput(
            summary=("Original recommendation validated by experimental evidence."
                     if supported else
                     f"Original recommendation not supported; revising to {revised_algorithm}."),
            current_task="Self-reflection on the recommendation",
            rationale=explanation_parts,
            evidence=evidence,
            findings=findings,
            output={
                "supported": supported,
                "should_change": should_change,
                "verdict": verdict,
                "failure_mode": failure_mode,
                "preferred_algorithm": preferred,
                "original_algorithm": original["name"],
                "original_algorithm_key": original["algorithm"],
                "revised_algorithm": revised_algorithm,
                "revised_ranking": revised_ranking,
                "explanation": explanation,
                "evidence": evidence,
                "empirical_winner": empirical_winner["algorithm"],
            },
            reasoning_source=source,
            llm_model=model,
        )


_FAILURE_LABELS = {
    "original_candidate_failed": "The originally recommended algorithm produced no measurable result.",
    "outperformed_by_alternative": "A different candidate outperformed the original by more than "
                                   "cross-validation noise.",
    "unjustified_complexity": "A simpler model matched the winner within noise, so the added complexity "
                              "was not justified.",
    "no_results": "No candidate produced usable metrics.",
}

_INTERPRETABLE = {"logistic_regression", "linear_regression", "ridge_regression", "lasso_regression",
                  "decision_tree_classifier", "decision_tree_regressor", "gaussian_naive_bayes"}


def _simpler_tie(ranking: list[dict], reference: dict) -> dict | None:
    """Find an interpretable model whose score ties `reference` within noise.

    Returns None when `reference` is itself interpretable - there is nothing
    simpler to prefer, and returning a result there is what made the reflection
    loop oscillate instead of converging.
    """
    if reference["algorithm"] in _INTERPRETABLE:
        return None
    noise = max(reference.get("cv_std") or 0.0, 1e-9)
    for row in ranking:
        if row["algorithm"] == reference["algorithm"] or row["algorithm"] not in _INTERPRETABLE:
            continue
        gap = abs((reference["primary_score"] or 0) - (row["primary_score"] or 0))
        if gap <= noise:
            return row
    return None


def _issued_recommendation(ctx, candidates: list[dict]) -> dict:
    """The recommendation ALTAIR actually issued this iteration.

    The fused recommendation can differ from the selector's first candidate,
    and auditing the wrong one produces a report that contradicts itself.
    """
    key = (ctx.state.get("proposed") or {}).get("algorithm")
    return next((c for c in candidates if c["algorithm"] == key), candidates[0])
