"""Dataset Analyst Agent - interprets the Dataset Profile."""
from __future__ import annotations

from .base import AgentContext, AgentOutput, BaseAgent, profile_digest

_SEVERITY_ORDER = {"high": 0, "medium": 1, "low": 2, "info": 3}


class DatasetAnalystAgent(BaseAgent):
    key = "dataset_analyst"
    name = "Dataset Analyst"
    role = "Characterises the dataset and surfaces data-quality risks"
    description = (
        "Reads the deterministic Dataset Profile and reports the characteristics that should drive "
        "algorithm choice: size, dimensionality, feature composition, missingness, class balance, "
        "leakage exposure and the features most associated with the target."
    )
    tools = ("profile_dataset", "analyze_features")

    def run(self, ctx: AgentContext) -> AgentOutput:
        profile = ctx.profile
        self.call_tool(ctx, "profile_dataset", target=ctx.target)
        features = self.call_tool(ctx, "analyze_features", top_k=20)

        rows = profile.get("rows") or 0
        n_features = profile.get("usable_feature_count") or 0
        missing = float(profile.get("missing_ratio") or 0.0)

        characteristics: list[dict] = [
            self.finding(
                "Dataset scale",
                f"{rows:,} rows and {n_features} usable features "
                f"({profile.get('samples_per_feature')} rows per feature).",
                severity="info", category="scale",
            ),
            self.finding(
                "Feature composition",
                f"{profile.get('numerical_features')} numerical, "
                f"{profile.get('categorical_features')} categorical, "
                f"{profile.get('datetime_features')} datetime and "
                f"{profile.get('text_features')} free-text column(s).",
                severity="info", category="composition",
            ),
            self.finding(
                "Missing data",
                f"{missing:.2%} of cells are missing across "
                f"{profile.get('columns_with_missing')} column(s)."
                if missing else "No missing values were found.",
                severity="medium" if missing > 0.15 else "info", category="quality",
            ),
        ]

        if profile.get("imbalance"):
            imb = profile["imbalance"]
            characteristics.append(self.finding(
                "Class distribution",
                f"{imb['n_classes']} classes with a {imb['ratio']:.1f}:1 imbalance; the minority class "
                f"'{imb['minority_class']}' holds {imb['minority_ratio']:.2%} of rows "
                f"({imb['min_class_count']:,} examples).",
                severity="high" if imb["ratio"] >= 10 else "medium" if imb["ratio"] >= 3 else "info",
                category="target",
            ))
        elif profile.get("target_stats"):
            stats = profile["target_stats"]["stats"]
            characteristics.append(self.finding(
                "Target distribution",
                f"Target ranges {stats['min']:.4g} to {stats['max']:.4g} with mean {stats['mean']:.4g} "
                f"and skew {stats['skew']:.2f}.",
                severity="medium" if abs(stats.get("skew") or 0) > 2 else "info", category="target",
            ))

        concerns = [
            self.finding(w["message"].split(".")[0][:80], w["message"],
                         severity=w["severity"], category="data_quality", code=w["code"])
            for w in (profile.get("warnings") or [])
        ]
        concerns.sort(key=lambda f: _SEVERITY_ORDER.get(f["severity"], 4))

        relationships = (profile.get("target_relationships") or [])[:6]
        relevant_features = [
            {"feature": r["feature"], "statistic": r["statistic"], "value": r["value"],
             "interpretation": _interpret_strength(r["strength"])}
            for r in relationships
        ]

        rationale = [
            f"The dataset is {_size_band(rows)} with {n_features} usable predictors, which sets the "
            f"capacity envelope for candidate models.",
        ]
        if relevant_features:
            top = relevant_features[0]
            rationale.append(
                f"'{top['feature']}' shows the strongest measured association with the target "
                f"({top['statistic']}={top['value']}), so predictive signal is present."
            )
        else:
            rationale.append(
                "No feature shows a strong measured association with the target; a nonlinear model may be "
                "required to find structure, and a weak result should not be read as a modelling failure."
            )
        high_risks = [c for c in concerns if c["severity"] == "high"]
        if high_risks:
            rationale.append(
                f"{len(high_risks)} high-severity data-quality issue(s) must be weighed before trusting any "
                "model comparison: " + "; ".join(c["title"] for c in high_risks[:3]) + "."
            )

        evidence = [
            self.evidence_item("rows", rows, "dataset_profile"),
            self.evidence_item("usable_features", n_features, "dataset_profile"),
            self.evidence_item("missing_ratio", round(missing, 6), "dataset_profile"),
            self.evidence_item("duplicate_rows", profile.get("duplicate_rows"), "dataset_profile"),
            self.evidence_item("samples_per_feature", profile.get("samples_per_feature"), "dataset_profile"),
        ]
        if profile.get("imbalance"):
            evidence.append(self.evidence_item("class_imbalance_ratio", profile["imbalance"]["ratio"],
                                               "dataset_profile"))

        source = "deterministic"
        model = None
        data, model_name = self.augment(
            ctx,
            instruction=(
                "Summarise what these dataset measurements mean for choosing a machine-learning algorithm. "
                'Return JSON: {"summary": str, "key_characteristics": [str], "risks": [str]}. '
                "Ground every statement in the measurements provided."
            ),
            payload=profile_digest(profile),
            required_keys=("summary",),
        )
        summary = (
            f"{rows:,} rows x {n_features} usable features; {missing:.1%} missing; "
            f"{len(high_risks)} high-severity quality issue(s)."
        )
        if data:
            source, model = "llm_augmented", model_name
            if isinstance(data.get("summary"), str) and data["summary"].strip():
                summary = data["summary"].strip()
            rationale = self.merge_llm_text(rationale, data.get("key_characteristics"))
            for risk in (data.get("risks") or [])[:4]:
                if isinstance(risk, str) and risk.strip():
                    concerns.append(self.finding("Analyst note", risk.strip(),
                                                 severity="info", category="analyst_note"))

        return AgentOutput(
            summary=summary,
            current_task="Dataset profiling and quality assessment",
            rationale=rationale,
            evidence=evidence,
            findings=characteristics + concerns,
            output={
                "characteristics": characteristics,
                "data_quality_concerns": concerns,
                "relevant_features": relevant_features,
                "risks": [c["detail"] for c in concerns if c["severity"] in ("high", "medium")],
                "feature_summary": features.get("features", [])[:20],
            },
            reasoning_source=source,
            llm_model=model,
        )


def _size_band(rows: int) -> str:
    if rows < 500:
        return "very small"
    if rows < 5_000:
        return "small"
    if rows < 100_000:
        return "medium-sized"
    return "large"


def _interpret_strength(strength: float) -> str:
    if strength >= 0.7:
        return "very strong"
    if strength >= 0.4:
        return "moderate"
    if strength >= 0.2:
        return "weak"
    return "negligible"
