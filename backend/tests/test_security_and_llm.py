"""Upload safety and the provider-agnostic LLM layer."""
from __future__ import annotations

import pytest

from app.core import dataset_io
from app.errors import FileTooLargeError, UnsupportedFileTypeError
from app.llm import provider


# --------------------------------------------------------------- uploads
@pytest.mark.parametrize("filename", [
    "model.pkl", "weights.joblib", "run.py", "script.sh", "app.js",
    "archive.zip", "page.html", "vector.npy",
])
def test_executable_and_deserialisable_formats_are_blocked(filename):
    with pytest.raises(UnsupportedFileTypeError):
        dataset_io.validate_upload(filename, "application/octet-stream", 1000)


def test_csv_and_tsv_are_accepted():
    assert dataset_io.validate_upload("data.csv", "text/csv", 1000) == ".csv"
    assert dataset_io.validate_upload("data.tsv", "text/tab-separated-values", 1000) == ".tsv"


def test_oversized_uploads_are_rejected_before_parsing():
    with pytest.raises(FileTooLargeError):
        dataset_io.validate_upload("big.csv", "text/csv", 10_000 * 1024 * 1024)


def test_path_traversal_in_a_filename_is_neutralised():
    assert dataset_io.sanitize_filename("../../../etc/passwd") == "passwd"
    assert "/" not in dataset_io.sanitize_filename("a/b/c.csv")
    assert dataset_io.sanitize_filename("") == "dataset.csv"


def test_spreadsheet_formula_injection_is_defused():
    """Values echoed back to a client must not execute in a spreadsheet."""
    assert dataset_io.neutralize_cell("=cmd|'/c calc'!A1").startswith("'")
    assert dataset_io.neutralize_cell("+1234").startswith("'")
    assert dataset_io.neutralize_cell("@SUM(A1)").startswith("'")
    assert dataset_io.neutralize_cell("normal value") == "normal value"


def test_delimiter_sniffing_handles_semicolons_and_tabs():
    assert dataset_io.sniff_delimiter("a;b;c\n1;2;3\n", ".csv") == ";"
    assert dataset_io.sniff_delimiter("a\tb\tc\n1\t2\t3\n", ".tsv") == "\t"
    assert dataset_io.sniff_delimiter("a,b,c\n1,2,3\n", ".csv") == ","


# ------------------------------------------------------------------ LLM
def test_no_provider_configured_means_deterministic_not_broken(monkeypatch):
    monkeypatch.setattr(provider.settings, "llm_provider", "none")
    assert provider.get_llm() is None
    status = provider.provider_status()
    assert status["configured"] is False
    assert status["mode"] == "deterministic"
    assert "deterministic" in status["note"].lower()


def test_a_provider_without_a_key_degrades_instead_of_crashing(monkeypatch):
    monkeypatch.setattr(provider.settings, "llm_provider", "anthropic")
    monkeypatch.setattr(provider.settings, "llm_api_key", "")
    assert provider.get_llm() is None


def test_unknown_provider_names_degrade_gracefully(monkeypatch):
    monkeypatch.setattr(provider.settings, "llm_provider", "not-a-provider")
    monkeypatch.setattr(provider.settings, "llm_api_key", "x")
    assert provider.get_llm() is None


def test_provider_status_never_contains_the_key(monkeypatch):
    monkeypatch.setattr(provider.settings, "llm_provider", "anthropic")
    monkeypatch.setattr(provider.settings, "llm_api_key", "sk-ant-secret-value")
    monkeypatch.setattr(provider.settings, "llm_model", "claude-opus-5")
    assert "secret" not in str(provider.provider_status())


def test_anthropic_request_shape_omits_removed_sampling_params(monkeypatch):
    """Current Anthropic models reject `temperature`; sending it is a 400."""
    adapter = provider._AnthropicAdapter(api_key="k", model="claude-opus-5", base_url="")
    url, headers, body = adapter.build_request("system text", "prompt text", 500)
    assert url.endswith("/v1/messages")
    assert headers["x-api-key"] == "k"
    assert headers["anthropic-version"]
    assert body["system"] == "system text"
    assert body["messages"] == [{"role": "user", "content": "prompt text"}]
    assert "temperature" not in body and "top_p" not in body


def test_openai_compatible_requires_an_explicit_base_url():
    from app.errors import LLMProviderError

    with pytest.raises(LLMProviderError):
        provider._OpenAICompatibleAdapter(api_key="k", model="m", base_url="")


def test_json_is_recovered_from_fenced_or_prose_wrapped_output():
    response = provider.LLMResponse(text='Here you go:\n```json\n{"summary": "ok"}\n```',
                                    model="m", provider="p", latency_ms=1)
    assert response.as_json(required_keys=("summary",)) == {"summary": "ok"}

    bare = provider.LLMResponse(text='prefix {"a": 1, "b": [2]} suffix',
                                model="m", provider="p", latency_ms=1)
    assert bare.as_json() == {"a": 1, "b": [2]}

    unusable = provider.LLMResponse(text="no json at all", model="m", provider="p", latency_ms=1)
    assert unusable.as_json() is None


def test_json_missing_required_keys_is_rejected():
    response = provider.LLMResponse(text='{"other": 1}', model="m", provider="p", latency_ms=1)
    assert response.as_json(required_keys=("summary",)) is None


# ------------------------------------------------------- extra request body
def test_extra_body_is_merged_into_the_request(monkeypatch):
    """Gateway-specific knobs reach the provider without provider-specific code."""
    monkeypatch.setattr(provider.settings, "llm_extra_body",
                        '{"reasoning": {"enabled": false}, "top_k": 5}')
    adapter = provider._OpenAIAdapter(api_key="k", model="m", base_url="https://example.test")
    client = provider.LLMClient(adapter)

    captured = {}

    class _FakeResponse:
        status_code = 200

        @staticmethod
        def json():
            return {"choices": [{"message": {"content": '{"ok": 1}'}, "finish_reason": "stop"}]}

    class _FakeClient:
        def __init__(self, *a, **kw):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def post(self, url, headers=None, json=None):
            captured.update(json or {})
            return _FakeResponse()

    monkeypatch.setattr(provider.httpx, "Client", _FakeClient)
    client.complete(system="s", prompt="p", max_tokens=100)

    assert captured["reasoning"] == {"enabled": False}
    assert captured["top_k"] == 5
    assert captured["model"] == "m"


def test_extra_body_cannot_override_fields_altair_controls(monkeypatch):
    monkeypatch.setattr(provider.settings, "llm_extra_body",
                        '{"model": "attacker-model", "messages": [], "temperature": 0.9}')
    adapter = provider._OpenAIAdapter(api_key="k", model="real-model", base_url="https://example.test")
    client = provider.LLMClient(adapter)
    captured = {}

    class _FakeResponse:
        status_code = 200

        @staticmethod
        def json():
            return {"choices": [{"message": {"content": "{}"}, "finish_reason": "stop"}]}

    class _FakeClient:
        def __init__(self, *a, **kw):
            pass

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def post(self, url, headers=None, json=None):
            captured.update(json or {})
            return _FakeResponse()

    monkeypatch.setattr(provider.httpx, "Client", _FakeClient)
    client.complete(system="s", prompt="p", max_tokens=100)

    assert captured["model"] == "real-model"
    assert captured["messages"], "ALTAIR's own messages must survive"
    assert captured["temperature"] == 0.9  # non-protected keys still pass through


def test_malformed_extra_body_is_ignored_not_fatal(monkeypatch):
    monkeypatch.setattr(provider.settings, "llm_extra_body", "not json at all")
    assert provider.settings.llm_extra_body_dict == {}
    monkeypatch.setattr(provider.settings, "llm_extra_body", '["a", "list"]')
    assert provider.settings.llm_extra_body_dict == {}
