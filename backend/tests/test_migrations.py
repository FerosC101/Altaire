"""Alembic migrations: fresh databases, pre-Alembic databases, and model drift."""
from __future__ import annotations

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import create_engine, inspect, text

from app import models  # noqa: F401  (registers every table)
from app.db import BASELINE_REVISION, BASELINE_TABLES, Base, init_db


@pytest.fixture()
def scratch_engine(tmp_path):
    engine = create_engine(f"sqlite+pysqlite:///{tmp_path / 'scratch.db'}", future=True)
    yield engine
    engine.dispose()


def _revision(engine) -> str | None:
    with engine.connect() as conn:
        return MigrationContext.configure(conn).get_current_revision()


def test_fresh_database_migrates_to_models(scratch_engine):
    init_db(scratch_engine)

    with scratch_engine.connect() as conn:
        diff = compare_metadata(MigrationContext.configure(conn, opts={"compare_type": True}),
                                Base.metadata)
    assert diff == [], f"Models and migrations have drifted; run `alembic revision --autogenerate`: {diff}"
    assert set(inspect(scratch_engine).get_table_names()) >= BASELINE_TABLES


def test_pre_alembic_database_is_stamped_and_keeps_data(scratch_engine):
    # Simulate a database built by the old create_all-based init_db: the baseline
    # schema (identical to what create_all produced then) with no version table.
    # Today's create_all would also build tables added by later migrations.
    from alembic import command

    from app.db import alembic_config

    cfg = alembic_config()
    with scratch_engine.begin() as conn:
        cfg.attributes["connection"] = conn
        command.upgrade(cfg, BASELINE_REVISION)
        conn.execute(text("DROP TABLE alembic_version"))
    with scratch_engine.begin() as conn:
        conn.execute(text(
            "INSERT INTO users (id, email, display_name, is_active, created_at, updated_at) "
            "VALUES ('u1', 'a@example.com', 'A', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
        ))

    init_db(scratch_engine)
    init_db(scratch_engine)  # idempotent

    # Stamped at the baseline, then every later migration applied on top.
    from alembic.script import ScriptDirectory

    from app.db import alembic_config

    assert _revision(scratch_engine) == ScriptDirectory.from_config(alembic_config()).get_current_head()
    assert "sessions" in inspect(scratch_engine).get_table_names()
    with scratch_engine.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM users")).scalar_one() == 1


def test_partial_pre_alembic_database_is_refused(scratch_engine):
    with scratch_engine.begin() as conn:
        conn.execute(text("CREATE TABLE users (id VARCHAR(36) PRIMARY KEY)"))

    with pytest.raises(RuntimeError, match="cannot be migrated automatically"):
        init_db(scratch_engine)
    assert _revision(scratch_engine) is None


def test_baseline_revision_is_root_of_history():
    from alembic.script import ScriptDirectory

    from app.db import alembic_config

    script = ScriptDirectory.from_config(alembic_config())
    assert script.get_base() == BASELINE_REVISION
