"""Test fixtures.

Tests run against an isolated SQLite database and storage directory so they
never touch a developer's working data.
"""
from __future__ import annotations

import os
import tempfile

import numpy as np
import pandas as pd
import pytest

_TMP = tempfile.mkdtemp(prefix="altair-tests-")
os.environ.setdefault("ALTAIR_DATABASE_URL", "sqlite+pysqlite:///" + os.path.join(_TMP, "test.db"))
os.environ.setdefault("ALTAIR_SQLITE_PATH", os.path.join(_TMP, "test.db"))
os.environ.setdefault("ALTAIR_STORAGE_DIR", os.path.join(_TMP, "datasets"))
os.environ.setdefault("ALTAIR_LLM_PROVIDER", "none")


@pytest.fixture(scope="session")
def binary_frame() -> pd.DataFrame:
    """Imbalanced binary classification with a nonlinear signal and an id column."""
    rng = np.random.default_rng(11)
    n = 900
    x1 = rng.normal(0, 1, n)
    x2 = rng.normal(0, 1, n)
    category = rng.choice(["alpha", "beta", "gamma"], n)
    logit = -1.4 + 1.6 * (x1 * x2) + 0.8 * x1 + (category == "alpha") * 0.9
    y = (1 / (1 + np.exp(-logit)) > rng.uniform(0, 1, n)).astype(int)
    return pd.DataFrame({
        "record_id": [f"R{i:05d}" for i in range(n)],
        "x1": x1, "x2": x2, "category": category,
        "churned": np.where(y == 1, "yes", "no"),
    })


@pytest.fixture(scope="session")
def regression_frame() -> pd.DataFrame:
    """Continuous target whose values are near-unique - the identifier trap."""
    rng = np.random.default_rng(5)
    n = 700
    area = rng.normal(120, 40, n).clip(20, 400)
    rooms = rng.integers(1, 6, n)
    price = 40_000 + 850 * area + 12_000 * rooms + rng.normal(0, 12_000, n)
    return pd.DataFrame({
        "listing_id": [f"L{i:05d}" for i in range(n)],
        "area_sqm": area.round(1),
        "rooms": rooms,
        "price": price.round(2),
    })


@pytest.fixture(scope="session")
def multiclass_frame() -> pd.DataFrame:
    rng = np.random.default_rng(3)
    n = 600
    f1 = rng.normal(0, 1, n)
    f2 = rng.normal(0, 1, n)
    label = np.select(
        [f1 + f2 > 1.0, f1 - f2 > 1.0, f1 < -1.0],
        ["north", "east", "west"], default="south",
    )
    return pd.DataFrame({"f1": f1, "f2": f2, "f3": rng.normal(0, 1, n), "region": label})


# ------------------------------------------------------------------ auth
TEST_PASSWORD = "correct horse battery staple"


def make_user(email: str, *, admin: bool = False):
    """Create an account through the same code path as `python -m app.cli create-user`."""
    from app.cli import create_user
    from app.db import init_db

    init_db()
    user, _ = create_user(email, email.split("@")[0], admin, TEST_PASSWORD)
    return user


def signed_in_client(email: str):
    """A TestClient holding a session cookie for a freshly created account."""
    from fastapi.testclient import TestClient

    from app.main import app

    make_user(email)
    client = TestClient(app)
    response = client.post("/api/auth/login", json={"email": email, "password": TEST_PASSWORD})
    assert response.status_code == 200, response.text
    return client
