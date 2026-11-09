"""API surface: the full researcher workflow, end to end, against a real app."""
from __future__ import annotations

import io
import time

import pytest
from fastapi.testclient import TestClient


@pytest.fixture(scope="module")
def client():
    from app.db import init_db
    from app.main import app

    init_db()
    with TestClient(app) as test_client:
        yield test_client


def _csv_bytes(frame) -> bytes:
    return frame.to_csv(index=False).encode()


def _wait_for(client, project_id: str, statuses: tuple[str, ...], timeout: float = 180.0) -> str:
    deadline = time.time() + timeout
    status = ""
    while time.time() < deadline:
        status = client.get(f"/api/analysis/{project_id}").json()["status"]
        if status in statuses:
            return status
        time.sleep(0.5)
    raise AssertionError(f"Project stayed in '{status}' beyond {timeout}s")


def test_system_status_never_exposes_the_api_key(client):
    payload = client.get("/api/system/status").json()
    assert "llm" in payload
    assert "api_key" not in str(payload).lower()
    assert set(payload["llm"]) == {
        "configured", "provider", "model", "supported_providers", "mode", "note",
        "extra_body_keys"}


def test_tool_catalogue_exposes_the_four_categories(client):
    catalog = client.get("/api/system/tools").json()
    assert set(catalog["categories"]) == {"dataset", "ml", "research", "experiment"}
    names = {tool["name"] for tools in catalog["categories"].values() for tool in tools}
    for expected in ("inspect_dataset", "profile_dataset", "analyze_features", "detect_target",
                     "train_model", "evaluate_model", "compare_models", "cross_validate",
                     "search_algorithm", "retrieve_documentation", "compare_algorithms",
                     "create_experiment", "run_experiment", "track_experiment"):
        assert expected in names


def test_upload_rejects_executable_files(client):
    project = client.post("/api/projects", json={"name": "Security probe"}).json()
    response = client.post(
        "/api/datasets/upload",
        files={"file": ("payload.sh", io.BytesIO(b"#!/bin/sh\necho hi\n"), "application/x-sh")},
        data={"project_id": project["id"]},
    )
    assert response.status_code == 400
    body = response.json()["detail"]
    assert body["code"] == "unsupported_file_type"
    assert "never executes" in body["message"]


def test_upload_rejects_a_csv_with_no_data_rows(client):
    project = client.post("/api/projects", json={"name": "Empty probe"}).json()
    response = client.post(
        "/api/datasets/upload",
        files={"file": ("headers.csv", io.BytesIO(b"a,b,c\n"), "text/csv")},
        data={"project_id": project["id"]},
    )
    assert response.status_code == 400
    body = response.json()["detail"]
    assert body["code"] == "empty_dataset"
    assert body["remedy"]


def test_missing_project_returns_a_useful_error(client):
    response = client.get("/api/projects/does-not-exist")
    assert response.status_code == 404
    body = response.json()["detail"]
    assert body["code"] == "not_found"
    assert body["remedy"]


def test_full_workflow_produces_an_evidence_based_recommendation(client, regression_frame):
    """The success criteria, exercised as one pass through the platform."""
    # 1. Create a project.
    project = client.post("/api/projects", json={"name": "Workflow", "description": "e2e"}).json()
    project_id = project["id"]
    assert project["status"] == "created"

    # 2. Upload a CSV.
    upload = client.post(
        "/api/datasets/upload",
        files={"file": ("housing.csv", io.BytesIO(_csv_bytes(regression_frame)), "text/csv")},
        data={"project_id": project_id, "name": "Housing", "auto_analyze": "true"},
    )
    assert upload.status_code == 201
    dataset_id = upload.json()["id"]

    # 3. Profiling completes and 4. the task is identified.
    status = _wait_for(client, project_id, ("profiled", "analyzing", "experimenting", "reflecting",
                                            "complete", "failed"))
    assert status != "failed"
    profile = None
    deadline = time.time() + 60
    while time.time() < deadline:
        payload = client.get(f"/api/datasets/{dataset_id}/profile").json()
        if payload.get("profile"):
            profile = payload["profile"]
            break
        time.sleep(0.5)
    assert profile is not None
    assert profile["target"] == "price"
    assert profile["task"] == "regression"
    assert profile["task_confidence"] > 0.5
    assert profile["task_reason"]

    # The pipeline runs to completion.
    final_status = _wait_for(client, project_id, ("complete", "failed"), timeout=300)
    assert final_status == "complete", client.get(f"/api/projects/{project_id}").json()["status_detail"]

    # 5-7. Candidates, multi-agent analysis and adversarial verification all ran.
    activity = client.get(f"/api/agents/{project_id}/activity").json()
    by_key = {agent["agent"]: agent for agent in activity["agents"]}
    for key in ("dataset_analyst", "task_classifier", "algorithm_selector", "research_agent",
                "skeptic_agent", "experiment_agent", "reflection_agent"):
        assert by_key[key]["status"] == "complete", f"{key} did not complete"
        # Agents expose conclusions, never private chain-of-thought.
        assert by_key[key]["detail"] is not None
    assert by_key["skeptic_agent"]["detail"]["output"]["verdict"] in ("PASS", "REJECT")
    assert by_key["skeptic_agent"]["detail"]["output"]["challenges"]

    # 8-9. Real experiments were run and models compared.
    experiments = client.get(f"/api/experiments?project_id={project_id}").json()["experiments"]
    assert experiments
    latest = experiments[0]
    completed = [m for m in latest["models"] if m["status"] == "complete"]
    assert len(completed) >= 2
    assert all(m["cv_mean"] is not None for m in completed)
    assert latest["primary_metric_reason"]

    # 10-12. Reflection ran, and the recommendation explains itself.
    recommendation = client.get(f"/api/projects/{project_id}/recommendation").json()
    assert recommendation["is_final"]
    final = recommendation["final"]
    assert final["algorithm_name"]
    assert final["library"]
    assert 0.0 < final["confidence"] <= 1.0
    assert len(final["justifications"]) >= 3
    assert set(final["score_breakdown"]["components"]) >= {"empirical", "reflection", "adversarial"}

    # 13. The complete decision history is available.
    history = client.get(f"/api/projects/{project_id}/history").json()
    assert history["timeline"]
    kinds = {event["type"] for event in history["timeline"]}
    assert {"recommendation", "adversarial", "experiment", "reflection"} <= kinds
    assert history["reflections"]

    # 14. A research report is generated with every required section.
    report = client.get(f"/api/projects/{project_id}/report").json()
    section_keys = [section["key"] for section in report["sections"]]
    for expected in ("dataset_overview", "problem_identification", "dataset_characteristics",
                     "candidate_algorithms", "agent_analysis", "adversarial_verification",
                     "experimental_methodology", "model_comparison", "self_reflection",
                     "final_recommendation", "limitations", "experiment_history"):
        assert expected in section_keys, f"report is missing the '{expected}' section"
    assert report["initial_recommendation"]
    assert report["final_recommendation"]
    assert report["markdown"].startswith("# ALTAIR Research Report")
    # The report must distinguish the initial decision from the final one.
    assert isinstance(report["decision_changed"], bool)


def test_manual_experiment_creation_validates_the_task(client, regression_frame):
    project = client.post("/api/projects", json={"name": "Manual experiment"}).json()
    client.post(
        "/api/datasets/upload",
        files={"file": ("housing.csv", io.BytesIO(_csv_bytes(regression_frame)), "text/csv")},
        data={"project_id": project["id"], "auto_analyze": "false"},
    )
    deadline = time.time() + 60
    while time.time() < deadline:
        if client.get(f"/api/projects/{project['id']}").json()["status"] == "profiled":
            break
        time.sleep(0.5)

    # A classifier cannot be requested for a regression target.
    response = client.post("/api/experiments", json={
        "project_id": project["id"], "candidates": ["logistic_regression"]})
    assert response.status_code == 409
    assert "do not support" in response.json()["detail"]["message"]

    # An unknown algorithm is rejected by name.
    response = client.post("/api/experiments", json={
        "project_id": project["id"], "candidates": ["magic_forest"]})
    assert response.status_code == 404
    assert "magic_forest" in response.json()["detail"]["message"]
