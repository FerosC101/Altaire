"""MCP-compatible tool layer.

Agents never touch pandas or scikit-learn directly; they call named tools
through this registry. Every call is recorded (name, arguments, duration,
status) and attached to the agent run, so the researcher can audit exactly which
operations produced a conclusion.

The registry exposes MCP-shaped descriptors (`name`, `description`,
`inputSchema`) so the same tools can later be served over an MCP transport
without rewriting the handlers.
"""
from __future__ import annotations

import logging
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from typing import Any

from ..errors import AltairError

log = logging.getLogger("altair.mcp")


@dataclass
class ToolContext:
    """Everything a tool may need, supplied by the orchestrator."""

    project_id: str | None = None
    dataset_id: str | None = None
    profile: dict | None = None
    columns: list[dict] = field(default_factory=list)
    load_frame: Callable[[], Any] | None = None
    services: dict[str, Callable] = field(default_factory=dict)
    extras: dict[str, Any] = field(default_factory=dict)

    def frame(self):
        if self.load_frame is None:
            raise ToolError("No dataset is attached to this tool context.")
        return self.load_frame()


class ToolError(Exception):
    """Raised by a tool when it cannot fulfil a call. Never crashes an agent."""


@dataclass
class Tool:
    name: str
    category: str
    description: str
    input_schema: dict
    handler: Callable[..., dict]
    side_effects: bool = False

    def descriptor(self) -> dict:
        """MCP `tools/list` shape."""
        return {
            "name": self.name,
            "description": self.description,
            "inputSchema": self.input_schema,
            "annotations": {
                "category": self.category,
                "readOnlyHint": not self.side_effects,
            },
        }


@dataclass
class ToolCall:
    tool: str
    arguments: dict
    status: str
    duration_ms: int
    summary: str = ""
    error: str | None = None

    def to_dict(self) -> dict:
        return {
            "tool": self.tool,
            "arguments": self.arguments,
            "status": self.status,
            "duration_ms": self.duration_ms,
            "summary": self.summary,
            "error": self.error,
        }


class ToolRegistry:
    def __init__(self) -> None:
        self._tools: dict[str, Tool] = {}

    def register(self, tool: Tool) -> None:
        if tool.name in self._tools:
            raise ValueError(f"Tool '{tool.name}' is already registered.")
        self._tools[tool.name] = tool

    def tool(self, name: str, category: str, description: str, input_schema: dict,
             *, side_effects: bool = False):
        def decorator(fn: Callable[..., dict]) -> Callable[..., dict]:
            self.register(Tool(name, category, description, input_schema, fn, side_effects))
            return fn

        return decorator

    def get(self, name: str) -> Tool | None:
        return self._tools.get(name)

    def list_tools(self, category: str | None = None) -> list[Tool]:
        tools = list(self._tools.values())
        if category:
            tools = [t for t in tools if t.category == category]
        return sorted(tools, key=lambda t: (t.category, t.name))

    def catalog(self) -> dict:
        categories: dict[str, list[dict]] = {}
        for tool in self.list_tools():
            categories.setdefault(tool.category, []).append(tool.descriptor())
        return {"protocol": "mcp-compatible", "categories": categories,
                "tool_count": len(self._tools)}

    def call(self, name: str, context: ToolContext, /, **arguments) -> tuple[dict, ToolCall]:
        """Invoke a tool, returning (result, call_record).

        Failures are captured in the call record rather than raised, so a single
        failed tool call degrades an agent's evidence instead of aborting the run.
        """
        started = time.perf_counter()
        tool = self.get(name)
        if tool is None:
            record = ToolCall(name, arguments, "error", 0, error=f"Unknown tool '{name}'.")
            return {}, record
        try:
            result = tool.handler(context, **arguments)
            duration = int((time.perf_counter() - started) * 1000)
            summary = result.pop("_summary", "") if isinstance(result, dict) else ""
            return result, ToolCall(name, _safe_args(arguments), "ok", duration, summary=summary)
        except ToolError as exc:
            duration = int((time.perf_counter() - started) * 1000)
            log.info("Tool %s failed: %s", name, exc)
            return {}, ToolCall(name, _safe_args(arguments), "error", duration, error=str(exc))
        except AltairError as exc:
            # Domain errors already carry researcher-facing wording; surface that
            # rather than a raw exception class name.
            duration = int((time.perf_counter() - started) * 1000)
            log.info("Tool %s rejected the request: %s", name, exc.message)
            message = exc.message + (f" {exc.remedy}" if exc.remedy else "")
            return {}, ToolCall(name, _safe_args(arguments), "error", duration, error=message)
        except Exception as exc:  # noqa: BLE001 - a tool must never kill the pipeline
            duration = int((time.perf_counter() - started) * 1000)
            log.warning("Tool %s raised: %s", name, exc, exc_info=True)
            return {}, ToolCall(name, _safe_args(arguments), "error", duration,
                                error=f"{exc.__class__.__name__}: {exc}")


def _safe_args(arguments: dict) -> dict:
    """Keep recorded arguments small and JSON-serialisable."""
    out: dict[str, Any] = {}
    for key, value in arguments.items():
        if isinstance(value, (str, int, float, bool)) or value is None:
            out[key] = value
        elif isinstance(value, (list, tuple)):
            out[key] = list(value)[:20]
        else:
            out[key] = f"<{type(value).__name__}>"
    return out


registry = ToolRegistry()
