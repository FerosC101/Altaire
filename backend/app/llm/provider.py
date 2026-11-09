"""Provider-agnostic LLM access.

ALTAIR's agents must run against whatever provider the operator configures, so
this layer speaks raw HTTP through a small adapter per provider rather than
binding to one vendor SDK. Adding a provider means adding one `_Adapter`.

Configuration is entirely environmental:

    ALTAIR_LLM_PROVIDER   none | anthropic | openai | openai_compatible
    ALTAIR_LLM_API_KEY    secret, never sent to the frontend
    ALTAIR_LLM_MODEL      provider-specific model id
    ALTAIR_LLM_BASE_URL   required for openai_compatible

With provider "none" the whole platform still works: every agent falls back to
its deterministic reasoning engine and says so in its output.
"""
from __future__ import annotations

import json
import logging
import re
import time
from dataclasses import dataclass, field
from typing import Any

import httpx

from ..config import settings
from ..errors import LLMProviderError

log = logging.getLogger("altair.llm")

# Sampling parameters (temperature/top_p/top_k) are rejected by current
# Anthropic models, so the Anthropic adapter never sends them.
_ANTHROPIC_DEFAULT_MODEL = "claude-opus-5"
_ANTHROPIC_VERSION = "2023-06-01"
_OPENAI_DEFAULT_MODEL = "gpt-4o-mini"

_JSON_BLOCK = re.compile(r"```(?:json)?\s*(.*?)```", re.S)


@dataclass
class LLMResponse:
    text: str
    model: str
    provider: str
    latency_ms: int
    stop_reason: str | None = None
    usage: dict = field(default_factory=dict)

    def as_json(self, *, required_keys: tuple[str, ...] = ()) -> dict | None:
        """Parse the response as JSON, tolerating fenced or prose-wrapped output."""
        data = _extract_json(self.text)
        if data is None:
            return None
        if required_keys and not all(k in data for k in required_keys):
            log.info("LLM JSON missing required keys %s", [k for k in required_keys if k not in data])
            return None
        return data


def _extract_json(text: str) -> dict | None:
    if not text:
        return None
    candidates: list[str] = []
    fenced = _JSON_BLOCK.search(text)
    if fenced:
        candidates.append(fenced.group(1))
    candidates.append(text)
    start, end = text.find("{"), text.rfind("}")
    if start != -1 and end > start:
        candidates.append(text[start : end + 1])
    for candidate in candidates:
        try:
            parsed = json.loads(candidate.strip())
        except (json.JSONDecodeError, ValueError):
            continue
        if isinstance(parsed, dict):
            return parsed
    return None


# --------------------------------------------------------------------------- #
# Adapters
# --------------------------------------------------------------------------- #
class _Adapter:
    name = "base"
    default_model = ""

    def __init__(self, *, api_key: str, model: str, base_url: str):
        self.api_key = api_key
        self.model = model or self.default_model
        self.base_url = base_url.rstrip("/") if base_url else self.default_base_url()

    def default_base_url(self) -> str:
        raise NotImplementedError

    def build_request(self, system: str, prompt: str, max_tokens: int) -> tuple[str, dict, dict]:
        raise NotImplementedError

    def parse_response(self, payload: dict) -> tuple[str, str | None, dict]:
        raise NotImplementedError


class _AnthropicAdapter(_Adapter):
    name = "anthropic"
    default_model = _ANTHROPIC_DEFAULT_MODEL

    def default_base_url(self) -> str:
        return "https://api.anthropic.com"

    def build_request(self, system: str, prompt: str, max_tokens: int):
        url = f"{self.base_url}/v1/messages"
        headers = {
            "x-api-key": self.api_key,
            "anthropic-version": _ANTHROPIC_VERSION,
            "content-type": "application/json",
        }
        body = {
            "model": self.model,
            "max_tokens": max_tokens,
            "system": system,
            "messages": [{"role": "user", "content": prompt}],
        }
        return url, headers, body

    def parse_response(self, payload: dict):
        stop_reason = payload.get("stop_reason")
        if stop_reason == "refusal":
            raise LLMProviderError(
                "The model declined to answer this request.",
                details={"stop_reason": stop_reason, "stop_details": payload.get("stop_details")},
            )
        parts = [
            block.get("text", "")
            for block in payload.get("content", [])
            if isinstance(block, dict) and block.get("type") == "text"
        ]
        return "".join(parts), stop_reason, payload.get("usage") or {}


class _OpenAIAdapter(_Adapter):
    name = "openai"
    default_model = _OPENAI_DEFAULT_MODEL

    def default_base_url(self) -> str:
        return "https://api.openai.com"

    def build_request(self, system: str, prompt: str, max_tokens: int):
        url = f"{self.base_url}/v1/chat/completions"
        headers = {"Authorization": f"Bearer {self.api_key}", "content-type": "application/json"}
        body = {
            "model": self.model,
            "max_completion_tokens": max_tokens,
            "messages": [
                {"role": "system", "content": system},
                {"role": "user", "content": prompt},
            ],
        }
        return url, headers, body

    def parse_response(self, payload: dict):
        choices = payload.get("choices") or []
        if not choices:
            raise LLMProviderError("The provider returned no choices.", details={"payload_keys": list(payload)})
        message = choices[0].get("message") or {}
        return message.get("content") or "", choices[0].get("finish_reason"), payload.get("usage") or {}


class _OpenAICompatibleAdapter(_OpenAIAdapter):
    """Any server implementing the OpenAI chat-completions shape.

    Covers Azure OpenAI gateways, vLLM, Ollama's compat endpoint, OpenRouter,
    Together, Groq and similar. Requires ALTAIR_LLM_BASE_URL.
    """

    name = "openai_compatible"
    default_model = ""

    def default_base_url(self) -> str:
        raise LLMProviderError(
            "ALTAIR_LLM_BASE_URL must be set when ALTAIR_LLM_PROVIDER=openai_compatible.",
        )


_ADAPTERS: dict[str, type[_Adapter]] = {
    "anthropic": _AnthropicAdapter,
    "openai": _OpenAIAdapter,
    "openai_compatible": _OpenAICompatibleAdapter,
}

SUPPORTED_PROVIDERS = tuple(["none", *_ADAPTERS.keys()])


# --------------------------------------------------------------------------- #
# Client
# --------------------------------------------------------------------------- #
class LLMClient:
    def __init__(self, adapter: _Adapter):
        self._adapter = adapter

    @property
    def provider(self) -> str:
        return self._adapter.name

    @property
    def model(self) -> str:
        return self._adapter.model

    def complete(self, *, system: str, prompt: str, max_tokens: int | None = None) -> LLMResponse:
        max_tokens = max_tokens or settings.llm_max_tokens
        url, headers, body = self._adapter.build_request(system, prompt, max_tokens)

        # Gateway-specific extras are merged in, but must not silently override
        # the fields ALTAIR depends on.
        extra = settings.llm_extra_body_dict
        if extra:
            protected = {"model", "messages", "system"}
            body.update({k: v for k, v in extra.items() if k not in protected})
            for key in protected & set(extra):
                log.warning("Ignoring '%s' in ALTAIR_LLM_EXTRA_BODY: it is set by ALTAIR.", key)
        attempts = max(1, settings.llm_max_retries + 1)
        last_error: Exception | None = None

        for attempt in range(attempts):
            started = time.perf_counter()
            try:
                with httpx.Client(timeout=settings.llm_timeout_seconds) as client:
                    response = client.post(url, headers=headers, json=body)
                if response.status_code in (408, 409, 429) or response.status_code >= 500:
                    raise LLMProviderError(
                        f"Provider returned a retryable status {response.status_code}.",
                        details={"status": response.status_code, "body": response.text[:400]},
                    )
                if response.status_code >= 400:
                    raise LLMProviderError(
                        f"Provider rejected the request with status {response.status_code}.",
                        details={"status": response.status_code, "body": response.text[:400]},
                    )
                text, stop_reason, usage = self._adapter.parse_response(response.json())
                return LLMResponse(
                    text=text, model=self._adapter.model, provider=self._adapter.name,
                    latency_ms=int((time.perf_counter() - started) * 1000),
                    stop_reason=stop_reason, usage=usage,
                )
            except (httpx.TimeoutException, httpx.TransportError) as exc:
                last_error = LLMProviderError(
                    f"Could not reach the LLM provider: {exc.__class__.__name__}.",
                    details={"provider": self._adapter.name},
                )
            except LLMProviderError as exc:
                last_error = exc
                status = (exc.details or {}).get("status")
                if status is not None and status not in (408, 409, 429) and status < 500:
                    break
            except (ValueError, KeyError, json.JSONDecodeError) as exc:
                last_error = LLMProviderError(f"Malformed provider response: {exc}")
            if attempt < attempts - 1:
                time.sleep(min(2 ** attempt, 8))

        raise last_error or LLMProviderError("The LLM provider call failed for an unknown reason.")


def get_llm() -> LLMClient | None:
    """Return a configured client, or None when ALTAIR runs deterministically."""
    if not settings.llm_enabled:
        return None
    provider = settings.llm_provider.lower().strip()
    adapter_cls = _ADAPTERS.get(provider)
    if adapter_cls is None:
        log.error("Unknown ALTAIR_LLM_PROVIDER '%s'; supported: %s", provider, ", ".join(SUPPORTED_PROVIDERS))
        return None
    if not settings.llm_api_key:
        log.error("ALTAIR_LLM_PROVIDER=%s but ALTAIR_LLM_API_KEY is empty; "
                  "falling back to deterministic reasoning.", provider)
        return None
    try:
        adapter = adapter_cls(api_key=settings.llm_api_key, model=settings.llm_model,
                              base_url=settings.llm_base_url)
    except LLMProviderError as exc:
        log.error("LLM provider misconfigured: %s", exc.message)
        return None
    if not adapter.model:
        log.error("ALTAIR_LLM_MODEL must be set for provider '%s'.", provider)
        return None
    return LLMClient(adapter)


def provider_status() -> dict:
    """Client-safe description of the LLM configuration. Never includes the key."""
    client = get_llm()
    return {
        "configured": client is not None,
        "provider": client.provider if client else settings.llm_provider or "none",
        "model": client.model if client else None,
        "supported_providers": list(SUPPORTED_PROVIDERS),
        "extra_body_keys": sorted(settings.llm_extra_body_dict),
        "mode": "llm_augmented" if client else "deterministic",
        "note": (
            "Agents combine deterministic analysis with LLM-generated reasoning."
            if client else
            "No LLM provider is configured. All agents run their deterministic reasoning engines; "
            "outputs are tagged reasoning_source='deterministic'."
        ),
    }
