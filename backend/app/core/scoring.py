"""Final recommendation fusion.

The LLM does not choose ALTAIR's answer. The final recommendation is a weighted
combination of five components, each computed from recorded artefacts:

    dataset fit        deterministic suitability from the Dataset Profile
    agent reasoning    the Research Agent's expected-suitability assessment
    adversarial        penalties from challenges that target this algorithm
    empirical          measured held-out performance, normalised across candidates
    reflection         whether self-reflection validated or revised the choice

Before experiments only the first three components exist, and the weights are
renormalised over them - which is exactly why the pre-experiment result is
labelled the *initial* recommendation and carries lower confidence.
"""
from __future__ import annotations

from .algorithms import LIBRARIES, get as get_algorithm
from .experiments import METRIC_DIRECTION, METRIC_LABELS

# Bounded metrics can be read as an absolute quality signal; unbounded ones
# (MAE/MSE/RMSE) can only be compared relative to the other candidates.
_BOUNDED_METRICS = {"accuracy", "balanced_accuracy", "f1_macro", "f1_weighted", "precision_macro",
                    "recall_macro", "roc_auc", "average_precision", "r2", "explained_variance"}

FULL_WEIGHTS = {
    "dataset_fit": 0.20,
    "agent_reasoning": 0.10,
    "adversarial": 0.15,
    "empirical": 0.40,
    "reflection": 0.15,
}
PRE_EXPERIMENT_WEIGHTS = {
    "dataset_fit": 0.55,
    "agent_reasoning": 0.20,
    "adversarial": 0.25,
}


def _normalise_empirical(score: float | None, scores: list[float], metric: str) -> float:
    """Map a measured score onto [0, 1] for fusion."""
    if score is None or not scores:
        return 0.0
    higher = METRIC_DIRECTION.get(metric, True)
    best = max(scores) if higher else min(scores)
    worst = min(scores) if higher else max(scores)

    if best == worst:
        relative = 0.75
    else:
        relative = (score - worst) / (best - worst) if higher else (worst - score) / (worst - best)
        relative = 0.5 + 0.5 * relative  # never fully punish a candidate for placing second

    if metric in _BOUNDED_METRICS:
        absolute = max(0.0, min(1.0, score))
        return round(0.6 * relative + 0.4 * absolute, 6)
    return round(relative, 6)


def _adversarial_component(algorithm: str, adversarial: dict | None) -> tuple[float, list[str]]:
    """1.0 when the algorithm survived verification untouched; lower as challenges accumulate."""
    if not adversarial:
        return 0.5, ["Adversarial verification has not run for this candidate."]
    challenges = adversarial.get("challenges") or []
    targeted = adversarial.get("challenged_algorithm") == algorithm
    score = 1.0
    notes: list[str] = []
    penalties = {"high": 0.25, "medium": 0.10, "low": 0.02}
    for challenge in challenges:
        if challenge.get("code") == "no_objection":
            continue
        weight = penalties.get(challenge.get("severity", "low"), 0.05)
        if not targeted:
            weight *= 0.5  # a challenge aimed at another candidate is weaker evidence here
        if challenge.get("blocking"):
            weight *= 1.6
        score -= weight
        if challenge.get("severity") in ("high", "medium"):
            notes.append(challenge["challenge"])
    if adversarial.get("verdict") == "REJECT" and targeted:
        score -= 0.15
    return max(0.0, min(1.0, score)), notes[:4]


def build_recommendation(
    *,
    profile: dict,
    candidates: list[dict],
    research: list[dict] | None = None,
    adversarial: dict | None = None,
    experiment_outcome: dict | None = None,
    reflection: dict | None = None,
    preferred: str | None = None,
    promotion_reason: str | None = None,
    stage: str = "initial",
) -> dict:
    """Produce the ranked recommendation with a transparent score breakdown."""
    if not candidates:
        return {"algorithm": None, "confidence": 0.0, "alternatives": [], "candidates": [],
                "justifications": ["No candidate algorithms were generated."],
                "score_breakdown": {}, "stage": stage}

    research_by_key = {r["algorithm"]: r for r in (research or [])}
    weights = dict(FULL_WEIGHTS) if experiment_outcome else dict(PRE_EXPERIMENT_WEIGHTS)

    metric = experiment_outcome["primary_metric"] if experiment_outcome else None
    measured: dict[str, dict] = {}
    if experiment_outcome:
        for result in experiment_outcome["results"]:
            if result.status == "complete" and result.primary_score is not None:
                measured[result.algorithm_key] = {
                    "primary_score": result.primary_score,
                    "holdout_score": result.holdout_score,
                    "cv_mean": result.cv_mean,
                    "cv_std": result.cv_std,
                    "metrics": result.metrics,
                    "train_seconds": result.train_seconds,
                }
    all_scores = [m["primary_score"] for m in measured.values()]

    reflection_winner = None
    if reflection and reflection.get("revised_ranking"):
        reflection_winner = reflection["revised_ranking"][0]["algorithm"]

    scored: list[dict] = []
    for cand in candidates:
        key = cand["algorithm"]
        spec = get_algorithm(key)
        research_entry = research_by_key.get(key, {})

        components: dict[str, float] = {
            "dataset_fit": float(cand.get("suitability") or 0.0),
            "agent_reasoning": float(research_entry.get("expected_suitability")
                                     or cand.get("suitability") or 0.0),
        }
        adversarial_score, adversarial_notes = _adversarial_component(key, adversarial)
        components["adversarial"] = adversarial_score

        if experiment_outcome:
            components["empirical"] = _normalise_empirical(
                (measured.get(key) or {}).get("primary_score"), all_scores, metric
            )
            if reflection:
                if reflection_winner == key:
                    components["reflection"] = 1.0 if not reflection.get("should_change") else 0.9
                elif reflection.get("should_change"):
                    components["reflection"] = 0.25
                else:
                    components["reflection"] = 0.5
            else:
                components["reflection"] = 0.5

        active = {k: v for k, v in weights.items() if k in components}
        total_weight = sum(active.values()) or 1.0
        confidence = sum(components[k] * w for k, w in active.items()) / total_weight

        # A candidate that could not be measured cannot be the final recommendation.
        untested = experiment_outcome is not None and key not in measured
        if untested:
            confidence *= 0.4

        scored.append({
            "algorithm": key,
            "name": cand.get("name") or (spec.name if spec else key),
            "library": cand.get("library") or (spec.library if spec else "unknown"),
            "family": cand.get("family"),
            "confidence": round(max(0.0, min(0.99, confidence)), 4),
            "components": {k: round(v, 4) for k, v in components.items()},
            "weights": {k: round(v / total_weight, 4) for k, v in active.items()},
            "measured": measured.get(key),
            "untested": untested,
            "adversarial_notes": adversarial_notes,
            "why_appropriate": cand.get("why_appropriate", []),
            "caveats": cand.get("caveats", []),
            "research": {
                "strengths": research_entry.get("strengths", [])[:4],
                "weaknesses": research_entry.get("weaknesses", [])[:4],
                "preprocessing": research_entry.get("preprocessing_requirements", []),
                "library_reason": research_entry.get("library_reason", ""),
            },
        })

    scored.sort(key=lambda s: s["confidence"], reverse=True)

    # `preferred` pins a specific candidate to the top. Two callers use it:
    # an earlier iteration whose measurements outrank the pre-experiment
    # heuristics (which supplies a promotion_reason, recorded in the output),
    # and adversarial re-scoring, which adjusts confidence in the standing
    # proposal but must never silently swap it for a different algorithm.
    promotion_note = None
    if preferred:
        index = next((i for i, c in enumerate(scored) if c["algorithm"] == preferred), None)
        if index is not None and index > 0:
            promoted = scored.pop(index)
            if promotion_reason:
                promotion_note = promotion_reason.format(
                    promoted=promoted["name"], displaced=scored[0]["name"])
            scored.insert(0, promoted)

    winner = scored[0]
    spec = get_algorithm(winner["algorithm"])
    library = LIBRARIES.get(winner["library"])

    justifications = _justify(winner, profile, experiment_outcome, adversarial, reflection, metric)
    if promotion_note:
        justifications.insert(0, promotion_note)

    return {
        "stage": stage,
        "algorithm": winner["algorithm"],
        "algorithm_name": winner["name"],
        "library": winner["library"],
        "library_name": library.name if library else winner["library"],
        "library_reason": (library.rationale if library else "")
        or (spec.compute_notes if spec else ""),
        "confidence": winner["confidence"],
        "score_breakdown": {
            "components": winner["components"],
            "weights": winner["weights"],
            "explanation": _breakdown_explanation(winner, bool(experiment_outcome)),
            "selection_metric": metric,
            "selection_metric_label": METRIC_LABELS.get(metric, metric) if metric else None,
            "promotion_note": promotion_note,
        },
        "justifications": justifications,
        "candidates": scored,
        "alternatives": [
            {"algorithm": s["algorithm"], "name": s["name"], "library": s["library"],
             "confidence": s["confidence"], "measured": s["measured"], "untested": s["untested"]}
            for s in scored[1:]
        ],
        "adversarial_verdict": (adversarial or {}).get("verdict"),
        "adversarial_findings": (adversarial or {}).get("challenges", []),
    }


def _justify(winner: dict, profile: dict, outcome: dict | None, adversarial: dict | None,
             reflection: dict | None, metric: str | None) -> list[str]:
    spec = get_algorithm(winner["algorithm"])
    out: list[str] = []

    for reason in (winner.get("why_appropriate") or [])[:2]:
        out.append(reason)

    task = (profile.get("task") or "").replace("_", " ")
    if spec:
        out.append(f"Supports the detected task ({task}) and is implemented in "
                   f"{LIBRARIES[spec.library].name if spec.library in LIBRARIES else spec.library}.")

    if outcome and winner.get("measured"):
        label = METRIC_LABELS.get(metric, metric)
        cv_mean, cv_std = winner["measured"].get("cv_mean"), winner["measured"].get("cv_std")
        holdout = winner["measured"].get("holdout_score")
        if cv_mean is not None and cv_std is not None:
            line = f"Selected on a cross-validated {label} of {cv_mean:.4f} +/- {cv_std:.4f}"
            if holdout is not None:
                line += f", confirmed by {holdout:.4f} on the untouched held-out test split"
        else:
            line = f"Measured {label} of {winner['measured']['primary_score']:.4f} on the held-out split"
        out.append(line + ".")
        others = [r for r in outcome["results"]
                  if r.status == "complete" and r.algorithm_key != winner["algorithm"]
                  and r.primary_score is not None]
        if others:
            out.append(f"Outperformed {len(others)} alternative candidate(s) evaluated under identical "
                       "preprocessing, splits and random seed.")
    else:
        out.append("No experiment has been run yet, so this ranking reflects dataset fit and agent "
                   "reasoning only.")

    if adversarial:
        if adversarial.get("verdict") == "PASS":
            out.append(f"Passed adversarial verification: {len(adversarial.get('checks_performed', []))} "
                       "challenge categories were tested with no blocking defect found.")
        else:
            out.append("Adversarial verification raised blocking challenges, which are recorded with the "
                       "recommendation.")
    if reflection:
        out.append("Self-reflection " + ("validated this recommendation against the experimental evidence."
                                         if not reflection.get("should_change")
                                         else "revised the original recommendation based on measured results."))
    return out


def _breakdown_explanation(winner: dict, has_experiment: bool) -> str:
    parts = [f"{k.replace('_', ' ')} {v:.2f} (weight {winner['weights'][k]:.0%})"
             for k, v in winner["components"].items()]
    prefix = ("Final confidence combines " if has_experiment
              else "Initial confidence combines dataset evidence only - ")
    return prefix + ", ".join(parts) + "."
