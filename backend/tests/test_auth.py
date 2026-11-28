"""Authentication and per-user authorisation."""
from __future__ import annotations

import io
import re
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app import auth, cli
from app.config import settings
from app.db import init_db
from app.main import app
from app.models import Project, User, UserSession
from conftest import TEST_PASSWORD, make_user, signed_in_client

# Routes that must work without a session. Everything else is default-deny.
PUBLIC = {("POST", "/api/auth/login"), ("POST", "/api/auth/logout"), ("GET", "/api/system/health")}


# ------------------------------------------------------------ passwords
def test_password_hash_round_trip_and_salting():
    first, second = auth.hash_password("a long passphrase"), auth.hash_password("a long passphrase")
    assert first != second  # random salt
    assert first.startswith("scrypt$")
    assert auth.verify_password("a long passphrase", first)
    assert not auth.verify_password("a long passphrasE", first)


@pytest.mark.parametrize("stored", [None, "", "plaintext", "scrypt$1$2", "bcrypt$x$y$z$a$b"])
def test_malformed_or_missing_hashes_never_verify(stored):
    assert not auth.verify_password("anything", stored)


# ------------------------------------------------------------ default-deny
def _api_routes():
    # The OpenAPI schema lists every mounted endpoint. (app.routes no longer
    # does: recent FastAPI keeps included routers nested.)
    for path, operations in app.openapi()["paths"].items():
        if path.startswith(settings.api_prefix):
            for method in operations:
                yield method.upper(), path


def test_every_non_public_route_requires_a_session():
    client = TestClient(app)
    checked = 0
    for method, path in _api_routes():
        if (method, path) in PUBLIC:
            continue
        url = re.sub(r"\{[^}]+\}", "00000000-0000-0000-0000-000000000000", path)
        response = client.request(method, url)
        assert response.status_code == 401, f"{method} {path} answered {response.status_code} without a session"
        checked += 1
    assert checked >= 30  # guards against the route walk silently finding nothing


def test_public_routes_stay_public():
    assert TestClient(app).get("/api/system/health").status_code == 200


# ------------------------------------------------------------ sign-in flow
def test_login_sets_an_httponly_lax_cookie_and_me_works():
    make_user("cookie@example.com")
    client = TestClient(app)
    response = client.post("/api/auth/login", json={"email": "Cookie@Example.com ", "password": TEST_PASSWORD})
    assert response.status_code == 200
    header = response.headers["set-cookie"].lower()
    assert "httponly" in header and "samesite=lax" in header
    assert client.get("/api/auth/me").json()["user"]["email"] == "cookie@example.com"


def test_wrong_password_and_unknown_email_get_the_same_answer():
    make_user("known@example.com")
    client = TestClient(app)
    wrong = client.post("/api/auth/login", json={"email": "known@example.com", "password": "nope-nope-nope"})
    unknown = client.post("/api/auth/login", json={"email": "ghost@example.com", "password": "nope-nope-nope"})
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()
    assert "set-cookie" not in wrong.headers


def test_logout_ends_the_session_server_side():
    client = signed_in_client("logout@example.com")
    token = client.cookies.get(settings.session_cookie_name)
    assert client.post("/api/auth/logout").status_code == 204
    # Replaying the old cookie must not work even if the browser kept it.
    replay = TestClient(app, cookies={settings.session_cookie_name: token})
    assert replay.get("/api/auth/me").status_code == 401


def test_expired_sessions_are_rejected():
    from app.db import session_scope

    client = signed_in_client("expired@example.com")
    with session_scope() as db:
        user = db.query(User).filter(User.email == "expired@example.com").one()
        for session in user.sessions:
            session.expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    assert client.get("/api/auth/me").status_code == 401


def test_only_a_hash_of_the_token_is_stored():
    from app.db import session_scope

    client = signed_in_client("hashed@example.com")
    token = client.cookies.get(settings.session_cookie_name)
    with session_scope() as db:
        stored = [s.token_hash for s in db.query(UserSession).all()]
    assert token not in stored
    assert auth._token_hash(token) in stored


def test_disabled_accounts_cannot_sign_in_or_keep_a_session():
    from app.db import session_scope

    client = signed_in_client("disabled@example.com")
    with session_scope() as db:
        db.query(User).filter(User.email == "disabled@example.com").update({User.is_active: False})
    assert client.get("/api/auth/me").status_code == 401
    retry = TestClient(app).post("/api/auth/login",
                                 json={"email": "disabled@example.com", "password": TEST_PASSWORD})
    assert retry.status_code == 401


# ------------------------------------------------------------ isolation
def test_users_cannot_see_or_touch_each_others_work(regression_frame):
    alice = signed_in_client("alice@example.com")
    bob = signed_in_client("bob@example.com")

    project = alice.post("/api/projects", json={"name": "Alice's", "description": ""}).json()
    upload = alice.post(
        "/api/datasets/upload",
        files={"file": ("h.csv", io.BytesIO(regression_frame.to_csv(index=False).encode()), "text/csv")},
        data={"project_id": project["id"], "name": "h"},
    )
    assert upload.status_code == 201
    dataset_id = upload.json()["id"]

    # Direct access by id looks exactly like a missing record.
    for url in (f"/api/projects/{project['id']}", f"/api/projects/{project['id']}/history",
                f"/api/datasets/{dataset_id}", f"/api/datasets/{dataset_id}/profile",
                f"/api/datasets/{dataset_id}/preview", f"/api/analysis/{project['id']}",
                f"/api/agents/{project['id']}/activity"):
        assert bob.get(url).status_code == 404, url
    assert bob.delete(f"/api/projects/{project['id']}").status_code == 404
    assert bob.patch(f"/api/projects/{project['id']}", json={"name": "pwned"}).status_code == 404
    hijack = bob.post("/api/datasets/upload",
                      files={"file": ("x.csv", io.BytesIO(b"a,b\n1,2\n"), "text/csv")},
                      data={"project_id": project["id"]})
    assert hijack.status_code == 404

    # Lists and dashboard counts only include the caller's own work.
    assert project["id"] not in {p["id"] for p in bob.get("/api/projects").json()["projects"]}
    assert dataset_id not in {d["id"] for d in bob.get("/api/datasets").json()["datasets"]}
    assert bob.get("/api/system/stats").json()["projects"] == 0
    assert alice.get(f"/api/projects/{project['id']}").json()["name"] == "Alice's"


def test_the_demo_project_is_per_user():
    carol = signed_in_client("carol@example.com")
    dave = signed_in_client("dave@example.com")
    created = carol.post("/api/demo").json()
    assert carol.get("/api/demo").json()["id"] == created["id"]
    assert dave.get("/api/demo").json() == {"exists": False}


# ------------------------------------------------------------ admin CLI
@pytest.fixture()
def fresh_db(tmp_path, monkeypatch):
    """Point the CLI at an empty database so "first user" really is first."""
    engine = create_engine(f"sqlite+pysqlite:///{tmp_path / 'cli.db'}", future=True)
    init_db(engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False, future=True)

    @contextmanager
    def scope():
        db = factory()
        try:
            yield db
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    monkeypatch.setattr(cli, "session_scope", scope)
    yield scope
    engine.dispose()


def test_first_account_becomes_admin_and_adopts_unowned_projects(fresh_db):
    with fresh_db() as db:
        db.add_all([Project(name="old 1"), Project(name="old 2", is_demo=True)])

    first, adopted = cli.create_user("first@example.com", "First", False, TEST_PASSWORD)
    second, adopted_again = cli.create_user("second@example.com", "Second", False, TEST_PASSWORD)

    assert first.is_admin and adopted == 2
    assert not second.is_admin and adopted_again == 0
    with fresh_db() as db:
        assert {p.owner_id for p in db.query(Project).all()} == {first.id}


def test_cli_refuses_duplicates_and_short_passwords(fresh_db):
    cli.create_user("dup@example.com", "", False, TEST_PASSWORD)
    with pytest.raises(SystemExit, match="already exists"):
        cli.create_user("DUP@example.com", "", False, TEST_PASSWORD)
    with pytest.raises(ValueError, match="at least"):
        auth.validate_new_password("short")


def test_set_password_signs_the_user_out_everywhere():
    client = signed_in_client("reset@example.com")
    cli.set_password("reset@example.com", "a brand new passphrase")
    assert client.get("/api/auth/me").status_code == 401
    old = TestClient(app).post("/api/auth/login", json={"email": "reset@example.com", "password": TEST_PASSWORD})
    assert old.status_code == 401
