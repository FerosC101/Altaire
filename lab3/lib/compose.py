"""Thin wrappers around the isolated altair-lab3 Compose project.

Every call here is scoped to `-p altair-lab3`, so it can never touch another
Compose project's containers or volumes.
"""
from __future__ import annotations

import os
import subprocess
import time
from pathlib import Path

import httpx

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
DC_BASE = [
    "docker", "compose", "-p", "altair-lab3",
    "-f", "docker-compose.yml",
    "-f", "lab3/docker-compose.lab3.yml",
]

API_BASE = "http://localhost:8000/api"
FRONTEND_BASE = "http://localhost:3000"
MOCK_LLM_BASE = "http://localhost:8089"


def dc(*args: str, env: dict | None = None, timeout: int | None = None,
       check: bool = True) -> subprocess.CompletedProcess:
    full_env = dict(os.environ)
    if env:
        full_env.update(env)
    return subprocess.run(
        [*DC_BASE, *args], cwd=REPO_ROOT, env=full_env,
        capture_output=True, text=True, timeout=timeout, check=check,
    )


def psql(sql: str, timeout: int = 30) -> subprocess.CompletedProcess:
    return subprocess.run(
        [*DC_BASE, "exec", "-T", "db", "psql", "-U", "altair", "-d", "altair", "-c", sql],
        cwd=REPO_ROOT, capture_output=True, text=True, timeout=timeout, check=False,
    )


def logs(service: str = "backend", tail: int | None = None) -> str:
    args = ["logs", service]
    if tail:
        args = ["logs", f"--tail={tail}", service]
    result = subprocess.run([*DC_BASE, *args], cwd=REPO_ROOT, capture_output=True, text=True, check=False)
    return (result.stdout or "") + (result.stderr or "")


def wait_for_backend(timeout_s: int = 90) -> dict:
    """Poll GET /api/system/status until it returns 200; return the parsed body."""
    deadline = time.monotonic() + timeout_s
    last_exc: Exception | None = None
    while time.monotonic() < deadline:
        try:
            resp = httpx.get(f"{API_BASE}/system/status", timeout=5)
            if resp.status_code == 200:
                return resp.json()
        except httpx.HTTPError as exc:
            last_exc = exc
        time.sleep(2)
    raise TimeoutError(f"Backend did not become healthy within {timeout_s}s: {last_exc}")


def recreate_backend(env: dict, *, wait: bool = True) -> subprocess.CompletedProcess:
    result = dc("up", "-d", "--force-recreate", "--no-deps", "backend", env=env, timeout=120)
    if wait:
        wait_for_backend()
    return result


def mock_set_mode(mode: str) -> dict:
    resp = httpx.post(f"{MOCK_LLM_BASE}/__mode", json={"mode": mode}, timeout=10)
    resp.raise_for_status()
    return resp.json()


def mock_get_mode() -> dict:
    resp = httpx.get(f"{MOCK_LLM_BASE}/__mode", timeout=10)
    resp.raise_for_status()
    return resp.json()
