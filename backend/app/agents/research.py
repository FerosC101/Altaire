"""Research Agent - algorithm-level analysis and library selection."""
from __future__ import annotations

from ..core import algorithms as algo
from .base import AgentContext, AgentOutput, BaseAgent, profile_digest


class ResearchAgent(BaseAgent):
    key = "research_agent"
    name = "Research Agent"
    role = "Analyses each candidate and selects its implementation library"
    description = (
        "For every shortlisted candidate, retrieves strengths, weaknesses, data requirements, "
        "preprocessing needs and computational profile from ALTAIR's algorithm catalogue, then names the "
        "implementation library and the reason it is the right one for this task."
    )
    tools = ("retrieve_documentation", "compare_algorithms")

    def run(self, ctx: AgentContext) -> AgentOutput:
        candidates = (ctx.state.get("candidates") or {}).get("candidates", [])
        if not candidates:
            return AgentOutput(
                summary="No candidates were available to analyse.",
                current_task="Algorithm research",
                rationale=["The Algorithm Selection Agent produced no shortlist."],
                output={"analyses": []},
            )

        profile = ctx.profile
        analyses = []
        for cand in candidates:
            doc = self.call_tool(ctx, "retrieve_documentation", algorithm=cand["algorithm"])
            if not doc:
                continue
            spec = algo.get(cand["algorithm"])
            suitability = algo.score_algorithm(spec, profile)
            analyses.append({
                "algorithm": cand["algorithm"],
                "name": doc["name"],
                "library": doc["library"],
                "library_name": doc["library_name"],
                "library_reason": doc["library_rationale"],
                "documentation": doc["documentation"],
                "estimator": doc["estimator"],
                "strengths": doc["strengths"],
                "weaknesses": doc["weaknesses"],
                "data_requirements": doc["data_requirements"],
                "preprocessing_requirements": doc["preprocessing"],
                "computational_considerations": doc["compute_notes"],
                "interpretability": doc["interpretability"],
                "training_cost": doc["training_cost"],
                "expected_suitability": suitability["suitability"],
                "suitability_drivers": suitability["supporting_reasons"][:3],
                "suitability_limits": suitability["limiting_reasons"][:3],
                "fit_assessment": _fit_sentence(spec, profile, suitability["suitability"]),
            })

        if len(analyses) >= 2:
            self.call_tool(ctx, "compare_algorithms",
                           algorithms=[a["algorithm"] for a in analyses[:4]])

        libraries = sorted({a["library"] for a in analyses})
        rationale = [
            f"Analysed {len(analyses)} candidates against this dataset's requirements, drawing on ALTAIR's "
            "versioned algorithm catalogue rather than open-ended web search, so every claim is reproducible.",
            f"Implementation libraries required: {', '.join(libraries)}. "
            + " ".join(
                f"{algo.LIBRARIES[lib].name} was selected because {algo.LIBRARIES[lib].rationale[0].lower()}"
                f"{algo.LIBRARIES[lib].rationale[1:]}"
                for lib in libraries if lib in algo.LIBRARIES
            ),
        ]
        preprocessing_union = sorted({p for a in analyses for p in a["preprocessing_requirements"]})
        if preprocessing_union:
            rationale.append(
                "Collectively the candidates require: " + ", ".join(preprocessing_union)
                + ". Each is applied inside a per-model pipeline fitted on training folds only, so no "
                "test-set statistics leak into training."
            )

        source, model = "deterministic", None
        data, model_name = self.augment(
            ctx,
            instruction=(
                "For each algorithm below, state in one sentence how well it suits THIS dataset and the "
                "single most important caveat a researcher should know. "
                'Return JSON: {"analyses": [{"algorithm": str, "suitability_comment": str, '
                '"key_caveat": str}]}.'
            ),
            payload={"profile": profile_digest(profile),
                     "algorithms": [{k: a[k] for k in ("algorithm", "name", "library", "strengths",
                                                       "weaknesses", "expected_suitability")}
                                    for a in analyses]},
            required_keys=("analyses",),
        )
        if data:
            source, model = "llm_augmented", model_name
            by_key = {a["algorithm"]: a for a in analyses}
            for item in data.get("analyses") or []:
                if isinstance(item, dict) and item.get("algorithm") in by_key:
                    entry = by_key[item["algorithm"]]
                    if isinstance(item.get("suitability_comment"), str):
                        entry["research_comment"] = item["suitability_comment"].strip()
                    if isinstance(item.get("key_caveat"), str):
                        entry["key_caveat"] = item["key_caveat"].strip()

        findings = [
            self.finding(
                f"{a['name']} -> {a['library_name']}",
                f"{a['fit_assessment']} Preprocessing: "
                f"{', '.join(a['preprocessing_requirements']) or 'none required'}.",
                severity="info", category="algorithm_analysis",
                algorithm=a["algorithm"], library=a["library"],
            )
            for a in analyses
        ]

        return AgentOutput(
            summary=f"Completed algorithm analysis for {len(analyses)} candidates across "
                    f"{len(libraries)} librar{'y' if len(libraries) == 1 else 'ies'}.",
            current_task="Algorithm and library analysis",
            rationale=rationale,
            evidence=[
                self.evidence_item(f"{a['algorithm']}.expected_suitability", a["expected_suitability"],
                                   "algorithm_catalogue", note=a["fit_assessment"])
                for a in analyses
            ],
            findings=findings,
            output={"analyses": analyses, "libraries": libraries},
            reasoning_source=source,
            llm_model=model,
        )


def _fit_sentence(spec: algo.AlgorithmSpec, profile: dict, suitability: float) -> str:
    rows = profile.get("rows") or 0
    band = "well suited to" if suitability >= 0.7 else "plausible for" if suitability >= 0.5 else "a weak fit for"
    detail = []
    if rows > spec.scales_to_rows:
        detail.append(f"the {rows:,}-row dataset exceeds its practical ceiling of {spec.scales_to_rows:,}")
    if spec.requires_scaling:
        detail.append("it requires feature scaling")
    if spec.handles_missing_natively and (profile.get("missing_ratio") or 0) > 0.02:
        detail.append("it handles the dataset's missing values natively")
    suffix = f" ({'; '.join(detail)})" if detail else ""
    return f"{spec.name} is {band} this dataset{suffix}."
