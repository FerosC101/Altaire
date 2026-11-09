"""Agent foundations.

Every ALTAIR agent has a deterministic reasoning engine and an *optional* LLM
augmentation layer. The deterministic engine always runs and always produces the
findings; the LLM is asked only to interpret, prioritise and articulate. If the
provider is absent, slow, or returns unusable output, the agent still completes
and reports `reasoning_source="deterministic"`.

Agents never emit private chain-of-thought. Their public surface is four
structured lists - rationale, evidence, findings, output - which is what the UI
and the report render.
"""
from __future__ import annotations

import json
import logging
import time
from dataclasses import dataclass, field
from typing import Any

from ..config import settings
from ..errors import LLMProviderError
from ..llm.provider import LLMClient
from ..mcp import ToolCall, ToolContext, registry

log = logging.getLogger("altair.agents")

# Shared preamble. The instruction to withhold intermediate reasoning is a
# product requirement: ALTAIR surfaces decisions and evidence, not scratchpads.
SYSTEM_PREAMBLE = (
    "You are a specialist agent inside ALTAIR, an autonomous machine-learning research platform. "
    "You are given deterministic measurements computed by ALTAIR's own analysis engine. "
    "Treat those measurements as ground truth: never invent, estimate, or alter a number, and never "
    "claim an experiment result that is not in the data you were given. "
    "Respond with a single JSON object and nothing else. Do not include your intermediate reasoning, "
    "deliberation, or step-by-step thought process - report only conclusions, the evidence behind them, "
    "and concise justifications. Every string must be plain prose, at most two sentences."
)


@dataclass
class AgentOutput:
    summary: str = ""
    rationale: list[str] = field(default_factory=list)
    evidence: list[dict] = field(default_factory=list)
    findings: list[dict] = field(default_factory=list)
    output: dict = field(default_factory=dict)
    tool_calls: list[dict] = field(default_factory=list)
    reasoning_source: str = "deterministic"
    llm_model: str | None = None
    current_task: str = ""


@dataclass
class AgentContext:
    """Everything the orchestrator shares with agents for one iteration."""

    project_id: str
    iteration: int
    profile: dict
    columns: list[dict]
    tool_context: ToolContext
    state: dict[str, Any] = field(default_factory=dict)
    llm: LLMClient | None = None
    feedback: list[str] = field(default_factory=list)

    @property
    def task(self) -> str:
        return self.profile.get("task", "unknown")

    @property
    def target(self) -> str | None:
        return self.profile.get("target")


class BaseAgent:
    key: str = "agent"
    name: str = "Agent"
    role: str = ""
    description: str = ""
    tools: tuple[str, ...] = ()

    def __init__(self) -> None:
        self._calls: list[ToolCall] = []

    # ---------------- tool access ---------------- #
    def call_tool(self, ctx: AgentContext, tool_name: str, /, **arguments) -> dict:
        # Positional-only: tools take arguments such as `name`, which would
        # otherwise collide with this method's own parameters.
        result, record = registry.call(tool_name, ctx.tool_context, **arguments)
        self._calls.append(record)
        if record.status == "error":
            log.info("[%s] tool %s failed: %s", self.key, tool_name, record.error)
        return result

    def last_tool_error(self, tool_name: str) -> str | None:
        """The error from the most recent failed call to `tool_name`, if any."""
        for record in reversed(self._calls):
            if record.tool == tool_name and record.status == "error":
                return record.error
        return None

    def drain_calls(self) -> list[dict]:
        calls = [c.to_dict() for c in self._calls]
        self._calls = []
        return calls

    # ---------------- LLM augmentation ---------------- #
    def augment(
        self,
        ctx: AgentContext,
        *,
        instruction: str,
        payload: dict,
        required_keys: tuple[str, ...],
        max_tokens: int | None = None,
    ) -> tuple[dict | None, str | None]:
        """Ask the configured LLM to interpret deterministic findings.

        Returns (parsed_json, model_name). Any failure returns (None, None) and
        the caller keeps its deterministic result.
        """
        if ctx.llm is None:
            return None, None
        prompt = (
            f"{instruction}\n\n"
            "ALTAIR measurements (JSON):\n"
            f"{json.dumps(payload, default=str)[:14000]}\n"
        )
        try:
            response = ctx.llm.complete(system=SYSTEM_PREAMBLE, prompt=prompt, max_tokens=max_tokens)
        except LLMProviderError as exc:
            log.warning("[%s] LLM augmentation unavailable: %s", self.key, exc.message)
            return None, None
        data = response.as_json(required_keys=required_keys)
        if data is None:
            log.info("[%s] LLM returned unusable JSON; keeping deterministic reasoning.", self.key)
            return None, None
        return data, response.model

    # ---------------- lifecycle ---------------- #
    def run(self, ctx: AgentContext) -> AgentOutput:  # pragma: no cover - interface
        raise NotImplementedError

    def execute(self, ctx: AgentContext) -> tuple[AgentOutput, int]:
        started = time.perf_counter()
        output = self.run(ctx)
        output.tool_calls = self.drain_calls() + output.tool_calls
        return output, int((time.perf_counter() - started) * 1000)

    # ---------------- helpers ---------------- #
    @staticmethod
    def finding(title: str, detail: str, *, severity: str = "info", **extra) -> dict:
        return {"title": title, "detail": detail, "severity": severity, **extra}

    @staticmethod
    def evidence_item(metric: str, value: Any, source: str, *, note: str = "") -> dict:
        return {"metric": metric, "value": value, "source": source, "note": note}

    @staticmethod
    def merge_llm_text(deterministic: list[str], llm_items: Any, *, limit: int = 6) -> list[str]:
        """Append LLM prose to deterministic reasoning without displacing it."""
        merged = list(deterministic)
        if isinstance(llm_items, list):
            for item in llm_items:
                if isinstance(item, str) and item.strip() and item.strip() not in merged:
                    merged.append(item.strip())
        elif isinstance(llm_items, str) and llm_items.strip():
            merged.append(llm_items.strip())
        return merged[:limit]


def profile_digest(profile: dict) -> dict:
    """A compact, LLM-friendly view of the Dataset Profile."""
    return {
        "rows": profile.get("rows"),
        "columns": profile.get("features"),
        "numerical_features": profile.get("numerical_features"),
        "categorical_features": profile.get("categorical_features"),
        "datetime_features": profile.get("datetime_features"),
        "text_features": profile.get("text_features"),
        "missing_ratio": profile.get("missing_ratio"),
        "duplicate_rows": profile.get("duplicate_rows"),
        "target": profile.get("target"),
        "task": profile.get("task"),
        "task_confidence": profile.get("task_confidence"),
        "n_classes": profile.get("n_classes"),
        "class_imbalance": profile.get("imbalance"),
        "samples_per_feature": profile.get("samples_per_feature"),
        "usable_features": profile.get("usable_feature_count"),
        "constant_features": profile.get("constant_features"),
        "id_like_features": profile.get("id_like_features"),
        "high_cardinality_features": profile.get("high_cardinality_features"),
        "top_predictors": profile.get("top_predictors"),
        "target_relationships": (profile.get("target_relationships") or [])[:8],
        "leakage_risks": profile.get("leakage_risks"),
        "warnings": profile.get("warnings"),
    }
