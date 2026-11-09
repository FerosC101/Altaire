"""Algorithm Selection Agent - generates the candidate shortlist."""
from __future__ import annotations

from ..core import algorithms as algo
from .base import AgentContext, AgentOutput, BaseAgent, profile_digest


class AlgorithmSelectionAgent(BaseAgent):
    key = "algorithm_selector"
    name = "Algorithm Selection Agent"
    role = "Generates and justifies candidate algorithms"
    description = (
        "Scores every catalogue algorithm that supports the detected task against the Dataset Profile "
        "using explicit rules (sample size, dimensionality, missingness, imbalance, nonlinearity, "
        "cardinality), then shortlists a diverse candidate set with the reasons for and against each."
    )
    tools = ("search_algorithm", "compare_algorithms")

    def run(self, ctx: AgentContext) -> AgentOutput:
        profile = ctx.profile
        task = ctx.task

        available = self.call_tool(ctx, "search_algorithm", task=task)
        if not profile.get("task_supported"):
            return AgentOutput(
                summary=f"No candidates generated: '{task}' is outside the supported task set.",
                current_task="Candidate generation",
                rationale=["ALTAIR generates candidates for classification and regression only."],
                findings=[self.finding("Unsupported task", profile.get("task_reason", ""), severity="high")],
                output={"candidates": [], "excluded": []},
            )

        # Deterministic ranking is the anchor.
        ranked = algo.rank_candidates(profile, task, top_k=6)

        # A previous iteration can hand down an explicit revision directive:
        # which algorithm to promote and which to demote, with the reason. This
        # is structured, not string-matched, so a revision reliably changes the
        # shortlist instead of nudging it.
        directive = ctx.state.get("revision_directive") or {}
        demoted: dict[str, str] = {
            key: directive.get("reason", "Demoted by a previous iteration.")
            for key in (directive.get("demote") or [])
        }
        preferred: str | None = directive.get("preferred")

        candidates = []
        for cand in ranked:
            spec = algo.get(cand["algorithm"])
            library = algo.LIBRARIES.get(spec.library)
            penalty = 0.12 if cand["algorithm"] in demoted else 0.0
            candidates.append({
                "algorithm": cand["algorithm"],
                "name": cand["name"],
                "family": cand["family"],
                "library": spec.library,
                "library_name": library.name if library else spec.library,
                "library_reason": library.rationale if library else "",
                "suitability": round(max(0.02, cand["suitability"] - penalty), 4),
                "deterministic_suitability": cand["suitability"],
                "why_appropriate": cand["supporting_reasons"][:4],
                "caveats": cand["limiting_reasons"][:4],
                "demotion_reason": demoted.get(cand["algorithm"]),
            })

        if preferred:
            candidates.sort(key=lambda c: c["algorithm"] != preferred)

        excluded = []
        for spec in algo.CATALOG.values():
            if task not in spec.tasks:
                continue
            if not algo.library_available(spec.library):
                excluded.append({
                    "algorithm": spec.key, "name": spec.name, "library": spec.library,
                    "reason": f"The {spec.library} library is not installed in this deployment, so "
                              f"{spec.name} cannot be trained or scored.",
                })
            elif spec.key not in {c["algorithm"] for c in candidates}:
                scored = algo.score_algorithm(spec, profile)
                excluded.append({
                    "algorithm": spec.key, "name": spec.name, "library": spec.library,
                    "reason": (scored["limiting_reasons"] or
                               ["Ranked below the shortlist cut-off for this dataset."])[0],
                    "suitability": scored["suitability"],
                })

        if len(candidates) >= 2:
            self.call_tool(ctx, "compare_algorithms",
                           algorithms=[c["algorithm"] for c in candidates[:4]])

        rationale = [
            f"{len(candidates)} candidates were shortlisted from "
            f"{len(available.get('matches', []))} catalogue algorithms supporting {task.replace('_', ' ')}, "
            "scored against this dataset's measured characteristics.",
            f"The shortlist spans {len({c['family'] for c in candidates})} model families so the comparison "
            "tests genuinely different inductive biases rather than variants of one approach.",
        ]
        if preferred:
            rationale.append(
                f"A revision directive from iteration {ctx.iteration - 1} promoted "
                f"{next((c['name'] for c in candidates if c['algorithm'] == preferred), preferred)} to the "
                f"front of the shortlist: {directive.get('reason', '')}"
            )
        if demoted:
            rationale.append(
                f"{len(demoted)} candidate(s) were demoted based on findings from the previous iteration: "
                + ", ".join(demoted)
            )
        if candidates:
            top = candidates[0]
            rationale.append(
                f"{top['name']} leads the deterministic ranking at {top['suitability']:.2f} suitability: "
                + (top["why_appropriate"][0] if top["why_appropriate"] else "it fits the dataset profile.")
            )

        source, model = "deterministic", None
        data, model_name = self.augment(
            ctx,
            instruction=(
                "Review this candidate shortlist against the dataset measurements. For each candidate, give "
                "one sentence on why it is or is not appropriate for THIS dataset. "
                'Return JSON: {"assessment": [{"algorithm": str, "verdict": "appropriate"|"questionable", '
                '"reason": str}], "shortlist_comment": str}. '
                "Do not propose algorithms outside the provided list."
            ),
            payload={"task": task, "profile": profile_digest(profile), "candidates": candidates},
            required_keys=("assessment",),
        )
        if data:
            source, model = "llm_augmented", model_name
            by_key = {c["algorithm"]: c for c in candidates}
            for item in data.get("assessment") or []:
                if not isinstance(item, dict):
                    continue
                cand = by_key.get(item.get("algorithm"))
                if cand and isinstance(item.get("reason"), str):
                    cand["agent_assessment"] = {
                        "verdict": item.get("verdict", "appropriate"),
                        "reason": item["reason"].strip(),
                    }
            if isinstance(data.get("shortlist_comment"), str):
                rationale = self.merge_llm_text(rationale, [data["shortlist_comment"]])

        findings = [
            self.finding(
                c["name"],
                (c["why_appropriate"][0] if c["why_appropriate"]
                 else f"Suitability {c['suitability']:.2f} for this dataset."),
                severity="info", category="candidate",
                algorithm=c["algorithm"], library=c["library"], suitability=c["suitability"],
            )
            for c in candidates
        ]

        return AgentOutput(
            summary=f"Generated {len(candidates)} candidates for {task.replace('_', ' ')}"
                    + (f"; {candidates[0]['name']} ranks highest." if candidates else "."),
            current_task="Candidate algorithm generation",
            rationale=rationale,
            evidence=[
                self.evidence_item(c["algorithm"], c["suitability"], "deterministic_suitability_model",
                                   note=(c["why_appropriate"][0] if c["why_appropriate"] else ""))
                for c in candidates
            ],
            findings=findings,
            output={"candidates": candidates, "excluded": excluded, "task": task},
            reasoning_source=source,
            llm_model=model,
        )
