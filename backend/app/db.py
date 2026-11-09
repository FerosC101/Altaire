"""Database engine, session management and portable column types."""
from __future__ import annotations

import logging
from collections.abc import Iterator
from contextlib import contextmanager

from sqlalchemy import JSON, create_engine, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import settings

log = logging.getLogger("altair.db")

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


def init_db() -> None:
    from . import models  # noqa: F401  (registers mappers)

    Base.metadata.create_all(bind=engine)
