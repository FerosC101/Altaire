"""Database engine, session management and portable column types."""
from __future__ import annotations

import logging
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from sqlalchemy import JSON, Engine, create_engine, inspect, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import settings

log = logging.getLogger("altair.db")
# Alembic logs one INFO line per internal plugin on every upgrade; keep only
# the useful "Running upgrade ..." lines from alembic.runtime.migration.
logging.getLogger("alembic.runtime.plugins").setLevel(logging.WARNING)

# JSONB on PostgreSQL, plain JSON elsewhere. Used for every structured
# agent/profile payload so nothing is stringly-typed.
JSONType = JSON().with_variant(JSONB, "postgresql")


class Base(DeclarativeBase):
    pass


def _make_engine():
    url = settings.database_url
    try:
        engine = create_engine(url, echo=settings.db_echo, pool_pre_ping=True, future=True)
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return engine, url, False
    except Exception as exc:  # noqa: BLE001 - we deliberately degrade
        if not settings.db_fallback_sqlite:
            raise
        log.warning(
            "PostgreSQL at %s is unreachable (%s). Falling back to SQLite at %s. "
            "This is a development convenience; set ALTAIR_DB_FALLBACK_SQLITE=false to disable.",
            url.split("@")[-1],
            exc.__class__.__name__,
            settings.sqlite_path,
        )
        engine = create_engine(
            settings.sqlite_url,
            echo=settings.db_echo,
            future=True,
            connect_args={"check_same_thread": False},
        )
        return engine, settings.sqlite_url, True


engine, ACTIVE_DATABASE_URL, USING_SQLITE_FALLBACK = _make_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False, future=True)


def get_db() -> Iterator[Session]:
    """FastAPI dependency."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


@contextmanager
def session_scope() -> Iterator[Session]:
    """Standalone session for background workers (no request context)."""
    db = SessionLocal()
    try:
        yield db
        db.commit()
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()


BACKEND_DIR = Path(__file__).resolve().parent.parent
MIGRATIONS_DIR = BACKEND_DIR / "migrations"
# The revision that reproduces the schema the old create_all-based init_db built,
# and the tables it contains. Pinned here (not read from Base.metadata) so a
# pre-Alembic database is still recognised after later migrations add tables.
BASELINE_REVISION = "0001"
BASELINE_TABLES = frozenset({
    "users", "projects", "datasets", "dataset_profiles", "agents", "agent_runs",
    "recommendations", "experiments", "experiment_models", "experiment_metrics",
    "reflection_runs", "reports",
})


def alembic_config():
    from alembic.config import Config

    cfg = Config()  # no ini file: keep the app's own logging configuration
    cfg.set_main_option("script_location", str(MIGRATIONS_DIR))
    return cfg


def init_db(bind: Engine | None = None) -> None:
    """Bring the schema up to date by running Alembic migrations.

    Databases created before Alembic was introduced (by ``create_all``) have
    every baseline table but no ``alembic_version`` table. Those are stamped at
    the baseline revision first, so only later migrations are applied to them.
    Everything runs in one transaction, so on PostgreSQL a failed migration
    leaves the schema untouched.
    """
    from alembic import command

    from . import models  # noqa: F401  (registers mappers)

    cfg = alembic_config()
    with (bind or engine).begin() as connection:
        cfg.attributes["connection"] = connection
        existing = set(inspect(connection).get_table_names())
        if "alembic_version" not in existing:
            present = existing & BASELINE_TABLES
            if present == BASELINE_TABLES:
                log.info("Adopting pre-Alembic database: stamping baseline revision %s.",
                         BASELINE_REVISION)
                command.stamp(cfg, BASELINE_REVISION)
            elif present:
                missing = ", ".join(sorted(BASELINE_TABLES - present))
                raise RuntimeError(
                    "The database has some ALTAIR tables but no Alembic version table, and is "
                    f"missing: {missing}. It cannot be migrated automatically. Back it up and "
                    "start from a fresh database, or create the missing tables and run "
                    f"`alembic stamp {BASELINE_REVISION}` in backend/."
                )
        command.upgrade(cfg, "head")
