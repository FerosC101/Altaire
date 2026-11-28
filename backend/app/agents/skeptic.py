"""Adversarial / Skeptic Agent.

This agent's job is to attack the current recommendation. It does not summarise
the other agents and it is not permitted to return an empty challenge list: if
it can find no fault, it says so explicitly and records what it checked.

Every challenge is structured as Challenge / Risk / Severity / Evidence /
Recommendation, and the agent returns a PASS or REJECT verdict. A REJECT sends
the pipeline back to multi-agent analysis with the failure recorded as feedback.
"""
from __future__ import annotations

from ..core import algorithms as algo
from .base import AgentContext, AgentOutput, BaseAgent, profile_digest

HIGH, MEDIUM, LOW = "high", "medium", "low"


def _challenge(question: str, risk: str, severity: str, evidence: str, recommendation: str,
               *, blocking: bool = False, code: str = "") -> dict:
    return {
        "challenge": question,
        "risk": risk,
        "severity": severity,
        "evidence": evidence,
        "recommendation": recommendation,
        "blocking": blocking,
        "code": code,
    }


class SkepticAgent(BaseAgent):
    key = "skeptic_agent"
    name = "Adversarial / Skeptic Agent"
    role = "Challenges the recommendation before it is trusted"
    description = (
        "Attacks the current recommendation from every angle ALTAIR can check: evidence basis, hidden "
        "assumptions, sample size, class imbalance, preprocessing, leakage, and whether a simpler model "
        "would do. Issues a PASS or REJECT verdict; a REJECT returns the pipeline to multi-agent analysis."
    )
    tools = ("analyze_features", "compare_algorithms")

    def run(self, ctx: AgentContext) -> AgentOutput:
        profile = ctx.profile
        candidates = (ctx.state.get("candidates") or {}).get("candidates", [])
        outcome = ctx.state.get("experiment_outcome")
        if not candidates:
            return AgentOutput(
                summary="Nothing to challenge: no candidate recommendation was produced.",
                current_task="Adversarial verification",
                rationale=["The Skeptic Agent requires a candidate recommendation to attack."],
                output={"verdict": "REJECT", "challenges": [], "checks_performed": []},
            )

        proposed = _issued_recommendation(ctx, candidates)
        spec = algo.get(proposed["algorithm"])
        self.call_tool(ctx, "analyze_features", top_k=10)

        challenges: list[dict] = []
        checks: list[str] = []
        rows = int(profile.get("rows") or 0)
        n_features = int(profile.get("usable_feature_count") or 1)
        missing = float(profile.get("missing_ratio") or 0.0)
        imbalance = profile.get("imbalance") or {}
        imbalance_ratio = float(imbalance.get("ratio") or 1.0)

        # 1. Is the recommendation based on evidence or assumption?
        checks.append("Whether the recommendation rests on measured evidence or on heuristics alone")
        if not outcome:
            challenges.append(_challenge(
                "Is this recommendation based on evidence, or on assumptions about the algorithm?",
                "A shortlist derived from dataset heuristics is a prior, not a result. Algorithms that "
                "look well matched on paper regularly lose to simpler ones on the actual data.",
                MEDIUM,
                f"No experiment has been run yet. {proposed['name']} was ranked first purely by ALTAIR's "
                f"deterministic suitability heuristic (score {proposed['suitability']:.2f}).",
                "Treat this as provisional and require empirical confirmation before presenting it as final.",
                code="pre_empirical",
            ))

        # 2. Would a simpler model be sufficient?
        checks.append("Whether a simpler, more interpretable model would be sufficient")
        baseline_keys = {"logistic_regression", "linear_regression", "ridge_regression"}
        baseline = next((c for c in candidates if c["algorithm"] in baseline_keys), None)
        if spec and spec.interpretability == "low" and baseline:
            if outcome:
                simple_challenge = _simpler_model_check(outcome, proposed, baseline)
                if simple_challenge:
                    challenges.append(simple_challenge)
            elif rows < 2000:
                challenges.append(_challenge(
                    "Is a black-box ensemble justified on a dataset this small?",
                    f"On {rows:,} rows, a high-capacity model's apparent advantage is often within noise, "
                    "and the loss of interpretability is a real cost in a research setting.",
                    MEDIUM,
                    f"{rows:,} rows with {n_features} features. {baseline['name']} is in the shortlist at "
                    f"suitability {baseline['suitability']:.2f} versus {proposed['suitability']:.2f}.",
                    f"Require {proposed['name']} to beat {baseline['name']} by more than the "
                    "cross-validation standard deviation before preferring it.",
                    code="unjustified_complexity",
                ))

        # 3. Sample size vs. model capacity
        checks.append("Whether the dataset is large enough for the proposed model")
        if spec and rows < spec.min_rows * 3:
            challenges.append(_challenge(
                f"Is {rows:,} rows enough to fit {proposed['name']} reliably?",
                "Held-out estimates on very small samples have wide confidence intervals; the ranking may "
                "not reproduce on new data.",
                HIGH if rows < spec.min_rows else MEDIUM,
                f"{rows:,} rows against a recommended minimum of ~{spec.min_rows * 3} for stable estimates "
                f"with this model class.",
                "Use repeated cross-validation and report the interval, not just the point estimate.",
                blocking=rows < spec.min_rows,
                code="insufficient_samples",
            ))
        if rows / max(n_features, 1) < 10:
            challenges.append(_challenge(
                "Is the model overfitting a high-dimensional, low-sample dataset?",
                "With fewer than ten rows per feature, flexible models memorise noise and the held-out "
                "split is too small to detect it.",
                HIGH,
                f"{rows:,} rows across {n_features} usable features = "
                f"{rows / max(n_features, 1):.1f} rows per feature.",
                "Prefer a regularised model, apply feature selection, or collect more data.",
                blocking=(spec is not None and spec.family in ("boosting_ensemble", "kernel")),
                code="high_dimensionality",
            ))

        # 4. Scale ceiling
        checks.append("Whether the dataset exceeds the proposed algorithm's practical scale")
        if spec and rows > spec.scales_to_rows:
            challenges.append(_challenge(
                f"Can {proposed['name']} actually train on {rows:,} rows?",
                "Training time grows superlinearly for this model family; the experiment may time out or "
                "consume disproportionate compute for no accuracy gain.",
                HIGH,
                f"{rows:,} rows exceed the {spec.scales_to_rows:,}-row practical ceiling recorded for "
                f"{spec.name} ({spec.compute_notes}).",
                "Replace it with a histogram-based ensemble, or subsample deliberately and say so.",
                blocking=True,
                code="scale_ceiling",
            ))

        # 5. Class imbalance
        checks.append("Whether class imbalance is distorting the decision")
        if imbalance_ratio >= 3:
            handled = bool(spec and spec.supports_class_weight)
            challenges.append(_challenge(
                "Is class imbalance driving this result rather than genuine predictive skill?",
                "At this imbalance a model can score well while never identifying the minority class, "
                "which is usually the class of interest.",
                HIGH if imbalance_ratio >= 10 else MEDIUM,
                f"Imbalance ratio {imbalance_ratio:.1f}:1; minority class '{imbalance.get('minority_class')}' "
                f"holds {float(imbalance.get('minority_ratio') or 0):.2%} of rows "
                f"({imbalance.get('min_class_count')} examples). "
                + (f"{spec.name} applies balanced class weights." if handled
                   else f"{spec.name if spec else 'The model'} has no class-weighting mechanism."),
                "Select on PR-AUC or macro-F1 rather than accuracy, and inspect per-class recall.",
                blocking=not handled and imbalance_ratio >= 10,
                code="class_imbalance",
            ))
        if imbalance.get("min_class_count") is not None and int(imbalance["min_class_count"]) < 5:
            challenges.append(_challenge(
                "Can any conclusion be drawn about the rarest class?",
                "Fewer than five examples cannot support a per-class performance claim, and stratified "
                "folds cannot be formed reliably.",
                HIGH,
                f"The rarest class has {imbalance['min_class_count']} example(s).",
                "Merge or drop the rare class, gather more data, or restrict claims to the frequent classes.",
                blocking=True,
                code="rare_class",
            ))

        # 6. Data leakage
        checks.append("Whether any feature leaks the target")
        for risk in (profile.get("leakage_risks") or []):
            challenges.append(_challenge(
                f"Does '{risk['feature']}' leak the target?",
                "A feature that encodes the outcome produces excellent offline scores and fails completely "
                "in deployment. It also invalidates the model comparison, since every model benefits.",
                risk["severity"],
                risk["reason"],
                f"Confirm '{risk['feature']}' is available at prediction time; if not, drop it and re-run.",
                blocking=risk["severity"] == HIGH,
                code="leakage",
            ))

        # 6b. Are the strongest predictors known at prediction time?
        # Post-outcome features (a call's duration, a refund flag) are often only
        # moderately associated with the target, so no statistical threshold can
        # separate them from honest strong predictors. Ask, every time.
        checks.append("Whether the strongest predictors are available at prediction time")
        top_relationships = (profile.get("target_relationships") or [])[:3]
        flagged = {r["feature"] for r in (profile.get("leakage_risks") or [])}
        unflagged_top = [r for r in top_relationships if r["feature"] not in flagged]
        if unflagged_top:
            challenges.append(_challenge(
                "Are the strongest predictors actually known when a prediction is made?",
                "A feature recorded during or after the outcome (call length, settlement amount, discharge "
                "code) can look like an ordinary strong predictor and still inflate every score. Statistics "
                "cannot tell when a value becomes available; only the data's owner can.",
                LOW,
                "Strongest associations with the target: "
                + ", ".join(f"{r['feature']} ({r['statistic']}={r['value']})" for r in unflagged_top) + ".",
                "Confirm each of these is available at prediction time; drop any that is not and re-run.",
                code="prediction_time_availability",
            ))

        # 7. Preprocessing appropriateness
        checks.append("Whether the required preprocessing is appropriate for this data")
        high_missing = profile.get("high_missing_features") or []
        worst = high_missing[0] if high_missing else None
        if spec and not spec.handles_missing_natively and (missing > 0.15 or worst):
            worst_ratio = worst["missing_ratio"] if worst else 0.0
            evidence = f"{missing:.1%} of all cells are missing"
            if worst:
                evidence += (f"; the worst column, '{worst['feature']}', is {worst_ratio:.1%} missing")
            challenges.append(_challenge(
                "Is median/mode imputation defensible at this level of missingness?",
                "Imputing a large fraction of cells replaces real variance with a constant, biasing both "
                "the model and the comparison in favour of models that tolerate that distortion.",
                HIGH if missing > 0.3 or worst_ratio >= 0.6 else MEDIUM,
                f"{evidence}, and {spec.name} requires complete data.",
                "Prefer a model with native missing-value handling, drop the column, or justify the "
                "imputation explicitly.",
                code="imputation_bias",
            ))
        informative = profile.get("informative_missingness") or []
        if informative:
            challenges.append(_challenge(
                "Is the fact that a value is missing carrying signal that imputation would erase?",
                "When missingness depends on the outcome, filling the gap with a typical value removes a "
                "real predictor and makes the imputed rows look like the majority.",
                MEDIUM,
                "Missingness associated with the target: "
                + ", ".join(f"{r['feature']} ({r['statistic']}={r['value']}, {r['missing_ratio']:.1%} missing)"
                            for r in informative[:4]) + ".",
                "Keep an explicit missing indicator (ALTAIR's pipeline adds one) and report the feature as "
                "not missing at random.",
                code="informative_missingness",
            ))
        placeholders = [f"{r['feature']} ('{r['tokens'][0]}', {r['ratio']:.1%})"
                        for r in (profile.get("disguised_missing") or [])[:4]]
        placeholders += [f"{r['feature']} ({r['code']:g}, {r['ratio']:.1%})"
                         for r in (profile.get("sentinel_values") or [])[:4]]
        if placeholders:
            challenges.append(_challenge(
                "Are placeholder codes being treated as real values?",
                "'unknown' strings become a category and codes like 999 become a magnitude, so the reported "
                "missing ratio is understated and distance- or scale-based models are distorted.",
                MEDIUM,
                "Placeholder values detected: " + ", ".join(placeholders) + ".",
                "Decide per column whether the placeholder is a meaningful category or a gap, and recode "
                "gaps as missing (with an indicator) before trusting the comparison.",
                code="placeholder_values",
            ))
        high_card = profile.get("high_cardinality_features") or []
        if high_card and spec and spec.requires_dense_encoding and spec.family in ("linear", "kernel", "instance"):
            challenges.append(_challenge(
                "Will one-hot encoding explode the feature space?",
                "Encoding high-cardinality categoricals for a dense model can create more columns than "
                "rows, which guarantees overfitting.",
                MEDIUM,
                f"{len(high_card)} high-cardinality categorical feature(s): {', '.join(high_card[:4])}.",
                "Use a tree-based model, or apply target/ordinal encoding with out-of-fold statistics.",
                code="encoding_explosion",
            ))

        # 8. Duplicates straddling the split
        checks.append("Whether duplicate rows inflate held-out performance")
        dup_ratio = float(profile.get("duplicate_ratio") or 0.0)
        if dup_ratio > 0.02:
            challenges.append(_challenge(
                "Are duplicate rows inflating the held-out score?",
                "Identical rows on both sides of the split let a model score by memorisation rather than "
                "generalisation.",
                HIGH if dup_ratio > 0.1 else MEDIUM,
                f"{profile.get('duplicate_rows'):,} duplicate rows ({dup_ratio:.1%} of the dataset).",
                "Deduplicate before splitting, or use grouped cross-validation.",
                blocking=dup_ratio > 0.25,
                code="duplicate_leakage",
            ))

        # 9. Hidden assumptions about the target and task
        checks.append("Whether the target and task identification are themselves reliable")
        if profile.get("target_source") == "inferred":
            confidence = float(((profile.get("target_detection") or {}).get("confidence")) or 0.0)
            if confidence < 0.75:
                challenges.append(_challenge(
                    "Is the right column even being predicted?",
                    "The entire analysis is conditional on the target. A wrong target makes every downstream "
                    "metric meaningless.",
                    HIGH if confidence < 0.5 else MEDIUM,
                    f"Target '{profile.get('target')}' was inferred automatically at {confidence:.0%} "
                    "confidence, not specified by the researcher.",
                    "Confirm the target column explicitly before acting on this recommendation.",
                    blocking=confidence < 0.5,
                    code="uncertain_target",
                ))
        if float(profile.get("task_confidence") or 1.0) < 0.8:
            challenges.append(_challenge(
                "Is the task type correct?",
                "Misreading class codes as a continuous target (or vice versa) invalidates both the metric "
                "and the candidate set.",
                MEDIUM,
                f"Task '{profile.get('task')}' was detected at "
                f"{float(profile.get('task_confidence') or 0):.0%} confidence. "
                f"{profile.get('task_reason', '')}",
                "Confirm the task type before interpreting the results.",
                code="uncertain_task",
            ))

        # 10. Post-experiment scrutiny
        if outcome:
            checks.append("Whether the measured results are plausible and separable")
            challenges.extend(_post_experiment_challenges(outcome, proposed))

        blocking = [c for c in challenges if c["blocking"]]
        verdict = "REJECT" if blocking else "PASS"

        source, model = "deterministic", None
        data, model_name = self.augment(
            ctx,
            instruction=(
                "You are an adversarial reviewer. Your job is to find weaknesses, not to agree. "
                "Given these dataset measurements and this proposed recommendation, identify any additional "
                "hidden assumption or risk NOT already listed in the existing challenges. "
                'Return JSON: {"additional_challenges": [{"challenge": str, "risk": str, '
                '"severity": "high"|"medium"|"low", "evidence": str, "recommendation": str}], '
                '"verdict_comment": str}. '
                "Cite only evidence present in the measurements. Return an empty list if you genuinely "
                "find nothing new - do not invent concerns."
            ),
            payload={
                "profile": profile_digest(profile),
                "proposed": proposed,
                "existing_challenges": [c["challenge"] for c in challenges],
                "experiment_summary": _outcome_digest(outcome) if outcome else None,
            },
            required_keys=("additional_challenges",),
        )
        if data:
            source, model = "llm_augmented", model_name
            for item in (data.get("additional_challenges") or [])[:4]:
                if not isinstance(item, dict) or not item.get("challenge"):
                    continue
                challenges.append(_challenge(
                    str(item.get("challenge"))[:400],
                    str(item.get("risk", ""))[:400],
                    item.get("severity") if item.get("severity") in (HIGH, MEDIUM, LOW) else MEDIUM,
                    str(item.get("evidence", ""))[:400],
                    str(item.get("recommendation", ""))[:400],
                    blocking=False,  # An LLM challenge alone never blocks; it informs the researcher.
                    code="agent_challenge",
                ))

        if not challenges:
            challenges.append(_challenge(
                "Is there any reason to doubt this recommendation?",
                "None identified by the checks ALTAIR can perform.",
                LOW,
                f"All {len(checks)} adversarial checks passed: " + "; ".join(checks[:4]) + ".",
                "Proceed to experimentation; the recommendation remains provisional until measured.",
                code="no_objection",
            ))

        severity_counts = {s: sum(1 for c in challenges if c["severity"] == s) for s in (HIGH, MEDIUM, LOW)}
        rationale = [
            f"Verdict {verdict}: {len(challenges)} challenge(s) raised across {len(checks)} adversarial "
            f"checks ({severity_counts[HIGH]} high, {severity_counts[MEDIUM]} medium, "
            f"{severity_counts[LOW]} low severity).",
        ]
        if blocking:
            rationale.append(
                "REJECT is driven by "
                + "; ".join(f"{c['code']}" for c in blocking[:3])
                + f". {proposed['name']} should not be presented as the recommendation until these are "
                "addressed, so the pipeline returns to multi-agent analysis."
            )
        else:
            rationale.append(
                f"No blocking defect was found in {proposed['name']}, so it proceeds to empirical testing. "
                "The remaining challenges are recorded as caveats, not blockers."
            )
        if data and isinstance(data.get("verdict_comment"), str):
            rationale = self.merge_llm_text(rationale, [data["verdict_comment"]])

        return AgentOutput(
            summary=f"{verdict}: {len(challenges)} challenge(s), {len(blocking)} blocking.",
            current_task="Adversarial verification of the current recommendation",
            rationale=rationale,
            evidence=[
                self.evidence_item(c["code"] or "challenge", c["severity"], "adversarial_check",
                                   note=c["evidence"])
                for c in challenges
            ],
            findings=[
                self.finding(c["challenge"], c["risk"], severity=c["severity"],
                             category="challenge", code=c["code"], blocking=c["blocking"],
                             evidence=c["evidence"], recommendation=c["recommendation"])
                for c in challenges
            ],
            output={
                "verdict": verdict,
                "challenges": challenges,
                "blocking_challenges": blocking,
                "checks_performed": checks,
                "severity_counts": severity_counts,
                "challenged_algorithm": proposed["algorithm"],
            },
            reasoning_source=source,
            llm_model=model,
        )


def _simpler_model_check(outcome: dict, proposed: dict, baseline: dict) -> dict | None:
    """After experiments: is the complex model's win larger than noise?"""
    results = {r.algorithm_key: r for r in outcome["results"] if r.status == "complete"}
    complex_r = results.get(proposed["algorithm"])
    simple_r = results.get(baseline["algorithm"])
    if not complex_r or not simple_r or complex_r.primary_score is None or simple_r.primary_score is None:
        return None
    metric = outcome["primary_metric"]
    higher = outcome["higher_is_better"]
    gap = (complex_r.primary_score - simple_r.primary_score) * (1 if higher else -1)
    noise = max(complex_r.cv_std or 0.0, simple_r.cv_std or 0.0)
    if gap <= noise:
        return _challenge(
            f"Does {proposed['name']} actually beat {baseline['name']}?",
            "Preferring a black-box model over an interpretable one requires a real margin. Here the "
            "margin is inside cross-validation noise, so the ranking is not evidence of superiority.",
            HIGH,
            f"{metric}: {proposed['name']} {complex_r.primary_score:.4f} vs {baseline['name']} "
            f"{simple_r.primary_score:.4f} - a gap of {gap:.4f} against a cross-validation standard "
            f"deviation of {noise:.4f}.",
            f"Prefer {baseline['name']} unless the complex model wins by more than the fold-to-fold "
            "variation, or unless interpretability is not required.",
            blocking=True,
            code="within_noise",
        )
    return None


def _post_experiment_challenges(outcome: dict, proposed: dict) -> list[dict]:
    out: list[dict] = []
    metric = outcome["primary_metric"]
    completed = [r for r in outcome["results"] if r.status == "complete" and r.primary_score is not None]
    if not completed:
        return out

    top = max(completed, key=lambda r: r.primary_score if outcome["higher_is_better"] else -r.primary_score)

    if metric in ("accuracy", "f1_macro", "roc_auc", "average_precision", "r2") and (top.primary_score or 0) > 0.995:
        out.append(_challenge(
            "Is a near-perfect score believable?",
            "Scores this high on real tabular data almost always indicate leakage, a duplicated target "
            "column, or an artificial dataset - not a genuinely solved problem.",
            HIGH,
            f"{top.algorithm_name} reached {metric}={top.primary_score:.4f} on the held-out split.",
            "Audit the feature set for a column derived from the target before reporting this result.",
            blocking=True,
            code="suspicious_performance",
        ))

    if top.cv_std is not None and top.cv_mean not in (None, 0) and abs(top.cv_std) > 0.1 * max(abs(top.cv_mean), 1e-9):
        out.append(_challenge(
            "Is the winning model's performance stable?",
            "Large fold-to-fold variation means the ranking could change with a different random split, "
            "so the choice of winner is not reliable.",
            MEDIUM,
            f"{top.algorithm_name} cross-validation {metric} = {top.cv_mean:.4f} +/- {top.cv_std:.4f} "
            f"({abs(top.cv_std / top.cv_mean):.1%} relative variation).",
            "Use repeated cross-validation, or report the interval alongside the point estimate.",
            code="unstable_cv",
        ))

    failed = [r for r in outcome["results"] if r.status == "failed"]
    if failed:
        out.append(_challenge(
            "Is the comparison complete?",
            "A candidate that failed to train cannot be ruled out on evidence; the winner may only be "
            "the best of those that happened to run.",
            MEDIUM,
            f"{len(failed)} candidate(s) failed: "
            + "; ".join(f"{r.algorithm_name} ({(r.error or '')[:80]})" for r in failed[:3]),
            "Fix or explicitly exclude the failed candidates before treating the ranking as complete.",
            code="incomplete_comparison",
        ))
    return out


def _outcome_digest(outcome: dict) -> dict:
    return {
        "primary_metric": outcome["primary_metric"],
        "higher_is_better": outcome["higher_is_better"],
        "cv_folds": outcome["cv_folds"],
        "results": [
            {"algorithm": r.algorithm_key, "status": r.status, "primary_score": r.primary_score,
             "cv_mean": r.cv_mean, "cv_std": r.cv_std, "metrics": r.metrics}
            for r in outcome["results"]
        ],
    }


def _issued_recommendation(ctx, candidates: list[dict]) -> dict:
    """The recommendation ALTAIR actually issued this iteration.

    The fused recommendation can differ from the selector's first candidate,
    and auditing the wrong one produces a report that contradicts itself.
    """
    key = (ctx.state.get("proposed") or {}).get("algorithm")
    return next((c for c in candidates if c["algorithm"] == key), candidates[0])
