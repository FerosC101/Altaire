"""Task Classifier Agent - confirms the supervised learning task."""
from __future__ import annotations

from .base import AgentContext, AgentOutput, BaseAgent

_LABELS = {
    "binary_classification": "BINARY CLASSIFICATION",
    "multiclass_classification": "MULTICLASS CLASSIFICATION",
    "regression": "REGRESSION",
    "unsupported": "UNSUPPORTED TASK",
    "unknown": "UNDETERMINED",
}


class TaskClassifierAgent(BaseAgent):
    key = "task_classifier"
    name = "Task Classifier"
    role = "Determines the ML task and its confidence"
    description = (
        "Confirms whether the dataset represents binary classification, multiclass classification or "
        "regression, using target cardinality, dtype and value distribution, and reports the confidence "
        "with the reason behind it."
    )
    tools = ("detect_target",)

    def run(self, ctx: AgentContext) -> AgentOutput:
        profile = ctx.profile
        detection = self.call_tool(ctx, "detect_target").get("detection", {})

        task = profile.get("task", "unknown")
        confidence = float(profile.get("task_confidence") or 0.0)
        reason = profile.get("task_reason", "")
        supported = bool(profile.get("task_supported"))

        rationale = [reason] if reason else []
        if profile.get("target_source") == "inferred":
            rationale.append(
                f"The target column '{profile.get('target')}' was inferred automatically "
                f"({float((detection or {}).get('confidence') or 0):.0%} confidence); the researcher can "
                "override it on the dataset page."
            )
        else:
            rationale.append(f"The target column '{profile.get('target')}' was specified by the researcher.")

        if not supported:
            rationale.append(
                "ALTAIR's experimentation engine covers classification and regression only, so no "
                "experiments will be run for this target."
            )

        evidence = [
            self.evidence_item("target_column", profile.get("target"), "dataset_profile"),
            self.evidence_item("target_kind", profile.get("target_kind"), "dataset_profile"),
            self.evidence_item("distinct_target_values", profile.get("n_classes")
                               or (profile.get("target_stats") or {}).get("stats", {}).get("max"),
                               "dataset_profile",
                               note="Class count for classification; target range for regression."),
            self.evidence_item("task_confidence", round(confidence, 4), "task_detection"),
        ]

        findings = [self.finding(
            _LABELS.get(task, task.upper()),
            reason,
            severity="info" if supported else "high",
            category="task",
        )]
        if detection.get("candidates"):
            findings.append(self.finding(
                "Alternative target candidates considered",
                ", ".join(f"{c['column']} (score {c['score']})" for c in detection["candidates"][:4]),
                severity="info", category="target_selection",
            ))

        return AgentOutput(
            summary=f"{_LABELS.get(task, task)} detected at {confidence:.0%} confidence.",
            current_task="ML task identification",
            rationale=rationale,
            evidence=evidence,
            findings=findings,
            output={
                "task": task,
                "label": _LABELS.get(task, task),
                "confidence": round(confidence, 4),
                "reason": reason,
                "supported": supported,
                "target": profile.get("target"),
                "target_source": profile.get("target_source"),
                "n_classes": profile.get("n_classes"),
                "target_detection": detection,
            },
        )
