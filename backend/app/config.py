"""Runtime configuration for ALTAIR.

Every externally-facing secret (LLM keys, database credentials) is read from the
environment. Nothing here is ever serialised to the frontend: see
`app.api.system.get_config` for the redacted, client-safe projection.
"""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_ROOT.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(REPO_ROOT / ".env", BACKEND_ROOT / ".env"),
        env_prefix="ALTAIR_",
        extra="ignore",
    )

    # --- Application ---
    app_name: str = "ALTAIR"
    environment: str = "development"
    api_prefix: str = "/api"
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    # --- Database ---
    # Postgres is the production target. If it is unreachable and
    # db_fallback_sqlite is on, ALTAIR falls back to a local SQLite file so the
    # platform still boots for development. The fallback is reported by
    # GET /api/system/status - it is never hidden.
    database_url: str = "postgresql+psycopg://altair:altair@localhost:5432/altair"
    db_fallback_sqlite: bool = True
    sqlite_path: str = str(BACKEND_ROOT / "var" / "altair.db")
    db_echo: bool = False

    # --- Authentication ---
    # Sessions are an HttpOnly cookie holding a random token; only its SHA-256
    # is stored. Set session_cookie_secure=true whenever the app is served over
    # HTTPS (it must be false for plain-http localhost, or browsers drop it).
    session_cookie_name: str = "altair_session"
    session_ttl_hours: int = 24 * 7
    session_cookie_secure: bool = False

    # --- Storage ---
    storage_dir: str = str(BACKEND_ROOT / "var" / "datasets")
    max_upload_mb: int = 200
    max_rows_hard_limit: int = 2_000_000
    profiling_sample_rows: int = 200_000

    # --- LLM provider (provider-agnostic) ---
    # llm_provider: "none" | "anthropic" | "openai" | "openai_compatible"
    # "none" runs ALTAIR fully deterministically: agents fall back to their
    # rule-based reasoning engines and every agent output is tagged
    # reasoning_source="deterministic".
    llm_provider: str = "none"
    llm_api_key: str = ""
    llm_base_url: str = ""
    llm_model: str = ""
    llm_max_tokens: int = 2000
    # Extra JSON merged into every provider request body. An escape hatch for
    # gateway-specific knobs that should not leak into ALTAIR's code - for
    # example OpenRouter's {"reasoning": {"enabled": false}}, which stops a
    # reasoning model from spending its whole token budget on chain-of-thought
    # and returning empty content.
    llm_extra_body: str = ""
    llm_temperature: float = 0.2
    llm_timeout_seconds: float = 60.0
    llm_max_retries: int = 2

    # --- Experiments ---
    experiment_random_seed: int = 42
    experiment_cv_folds: int = 5
    experiment_max_train_rows: int = 200_000
    experiment_timeout_seconds: int = 900
    max_reflection_iterations: int = 3

    # --- MLflow (optional) ---
    mlflow_tracking_uri: str = ""
    mlflow_experiment: str = "altair"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def sqlite_url(self) -> str:
        Path(self.sqlite_path).parent.mkdir(parents=True, exist_ok=True)
        return f"sqlite+pysqlite:///{self.sqlite_path}"

    @property
    def llm_extra_body_dict(self) -> dict:
        """Parse llm_extra_body, ignoring (and logging) malformed JSON."""
        import json
        import logging

        if not self.llm_extra_body.strip():
            return {}
        try:
            parsed = json.loads(self.llm_extra_body)
        except (ValueError, TypeError):
            logging.getLogger("altair.config").error(
                "ALTAIR_LLM_EXTRA_BODY is not valid JSON; ignoring it.")
            return {}
        if not isinstance(parsed, dict):
            logging.getLogger("altair.config").error(
                "ALTAIR_LLM_EXTRA_BODY must be a JSON object; ignoring it.")
            return {}
        return parsed

    @property
    def llm_enabled(self) -> bool:
        return self.llm_provider.lower() not in ("", "none", "off", "disabled")


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    s = Settings()
    Path(s.storage_dir).mkdir(parents=True, exist_ok=True)
    return s


settings = get_settings()
