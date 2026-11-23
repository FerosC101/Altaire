#!/usr/bin/env python3
"""CS 413 Lab 3 test runner. One subcommand per test ID.

    python lab3/run_tests.py A-01
    python lab3/run_tests.py TC-07

Every HTTP call and SQL query is saved, raw, under lab3/evidence/<ID>/.
Run against the isolated altair-lab3 Compose project (see lab3/docker-compose.lab3.yml).
"""
from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from lib import compose
from lib.api import ApiClient, poll_until_terminal
from lib.evidence import Recorder, now_iso

DATA = Path(__file__).resolve().parent / "data"


def run_sql(recorder: Recorder, label: str, sql: str) -> str:
    result = compose.psql(sql)
    text = f"$ psql -c \"{sql}\"\n--- stdout ---\n{result.stdout}\n--- stderr ---\n{result.stderr}\n" \
           f"--- returncode: {result.returncode} ---\n"
    recorder.save_text(label, text)
    return result.stdout


# --------------------------------------------------------------------------- #
# Worksheet A
# --------------------------------------------------------------------------- #

def a01_a02_a03_a05(mode: str = "run1") -> dict:
    """A-01, A-02, A-03, A-05 share Run 1 (deterministic defaults). Returns the project dict."""
    recorder = Recorder("A")
    client = ApiClient(recorder, "clientA")
    project = client.create_project("LA3-A deterministic")
    recorder.save_json("project_created", project)
    project_id = project["id"]

    upload_resp = client.upload_dataset(project_id, DATA / "breast_cancer.csv",
                                        target_column="diagnosis", auto_analyze=False)
    dataset = upload_resp.json()
    recorder.save_json("dataset_uploaded", dataset)

    # Wait for profiling to finish before starting analysis.
    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        prof = client.get_dataset_profile(dataset["id"]).json()
        if prof.get("profiling_status") in ("profiled", "failed"):
            break
        time.sleep(2)
    recorder.save_json("profile_ready", prof)

    t0 = now_iso()
    start_resp = client.start_analysis(project_id)
    t1 = now_iso()
    recorder.save_json("A01_start_response", {
        "request_time": t0, "response_time": t1,
        "status_code": start_resp.status_code, "body": start_resp.json(),
    })
    status_after_start = client.get_project(project_id).json()
    recorder.save_json("A01_status_immediately_after_start", status_after_start)

    # Capture a mid-run snapshot for A-02 (agent order/timestamps, UI screenshot timing).
    time.sleep(4)
    mid_activity = client.get_activity(project_id).json()
    recorder.save_json("A02_mid_run_activity", mid_activity)

    final = poll_until_terminal(client, project_id, recorder)

    run_sql(recorder, "A02_A05_agent_runs_db",
            f"SELECT agent_key, iteration, status, reasoning_source, llm_model, duration_ms, "
            f"output->>'verdict' AS verdict, started_at, finished_at FROM agent_runs "
            f"WHERE project_id = '{project_id}' ORDER BY started_at;")
    run_sql(recorder, "A05_recommendations_db",
            f"SELECT iteration, stage, algorithm_name, library, adversarial_verdict, superseded, "
            f"round(confidence::numeric,3) FROM recommendations WHERE project_id = '{project_id}' "
            f"ORDER BY iteration, stage;")

    activity_final = client.get_activity(project_id).json()
    recorder.save_json("A03_A06_activity_final", activity_final)
    skeptic = next((a for a in activity_final.get("agents", []) if a["agent"] == "skeptic_agent"), None)
    recorder.save_json("A03_skeptic_entry", skeptic)

    client.close()
    return {"project_id": project_id, "final_status": final, "activity": activity_final}


def a04_run2_llm_mock() -> dict:
    """A-04: same dataset/steps with the mock LLM in 'ok' mode."""
    recorder = Recorder("A")
    compose.mock_set_mode("ok")
    recorder.note("A04_mock_mode_set", "mock-llm set to mode=ok")
    compose.recreate_backend({
        "ALTAIR_LLM_PROVIDER": "openai_compatible",
        "ALTAIR_LLM_BASE_URL": "http://mock-llm:8080",
        "ALTAIR_LLM_API_KEY": "lab3-dummy-key-not-a-secret",
        "ALTAIR_LLM_MODEL": "mock-model",
    })
    recorder.note("A04_backend_recreated", "backend recreated pointing at mock-llm")

    client = ApiClient(recorder, "clientA_run2")
    project = client.create_project("LA3-A llm-mock")
    recorder.save_json("A04_project_created", project)
    project_id = project["id"]

    upload_resp = client.upload_dataset(project_id, DATA / "breast_cancer.csv",
                                        target_column="diagnosis", auto_analyze=False)
    dataset = upload_resp.json()
    recorder.save_json("A04_dataset_uploaded", dataset)

    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        prof = client.get_dataset_profile(dataset["id"]).json()
        if prof.get("profiling_status") in ("profiled", "failed"):
            break
        time.sleep(2)

    client.start_analysis(project_id)
    final = poll_until_terminal(client, project_id, recorder)

    activity_final = client.get_activity(project_id).json()
    recorder.save_json("A04_activity_final", activity_final)
    skeptic = next((a for a in activity_final.get("agents", []) if a["agent"] == "skeptic_agent"), None)
    recorder.save_json("A04_skeptic_entry_run2", skeptic)

    mock_log = compose.logs("mock-llm")
    recorder.save_text("A04_mock_llm_log", mock_log)

    client.close()

    # Restore defaults.
    compose.recreate_backend({
        "ALTAIR_LLM_PROVIDER": "none", "ALTAIR_LLM_BASE_URL": "", "ALTAIR_LLM_API_KEY": "",
        "ALTAIR_LLM_MODEL": "",
    })
    recorder.note("A04_backend_restored", "backend recreated with default (no LLM) settings")
    return {"project_id": project_id, "final_status": final, "activity": activity_final}


# --------------------------------------------------------------------------- #
# Worksheet B
# --------------------------------------------------------------------------- #

def tc01() -> dict:
    recorder = Recorder("TC-01")
    client = ApiClient(recorder, "clientTC01")
    project = client.create_project("LA3-TC01 normal operation")
    recorder.save_json("project_created", project)
    project_id = project["id"]

    t_upload_start = now_iso()
    dataset = client.upload_dataset(project_id, DATA / "breast_cancer.csv",
                                    target_column="diagnosis", auto_analyze=False).json()
    recorder.save_json("dataset_uploaded", dataset)

    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        prof = client.get_dataset_profile(dataset["id"]).json()
        if prof.get("profiling_status") in ("profiled", "failed"):
            break
        time.sleep(2)

    t_start = time.monotonic()
    t_start_iso = now_iso()
    client.start_analysis(project_id)
    final = poll_until_terminal(client, project_id, recorder)
    duration_s = time.monotonic() - t_start

    recommendation = client.get_recommendation(project_id).json()
    recorder.save_json("recommendation", recommendation)
    recorder.save_json("duration", {"start_time": t_start_iso, "end_time": now_iso(),
                                     "duration_seconds": duration_s})
    client.close()
    return {"project_id": project_id, "final_status": final, "duration_seconds": duration_s,
            "recommendation": recommendation}


def tc02() -> dict:
    recorder = Recorder("TC-02")
    client = ApiClient(recorder, "clientTC02")
    project = client.create_project("LA3-TC02 invalid file")
    recorder.save_json("project_created", project)
    project_id = project["id"]

    resp_a = client.upload_dataset(project_id, DATA / "script.py", content_type="text/x-python")
    recorder.save_json("upload_script_py", {"status_code": resp_a.status_code, "body": _safe_json(resp_a)})
    run_sql(recorder, "sql_after_script_py",
            f"SELECT id, original_filename, profiling_status, profiling_error FROM datasets "
            f"WHERE project_id = '{project_id}';")
    project_after_a = client.get_project(project_id).json()
    recorder.save_json("project_status_after_script_py", project_after_a)

    resp_b = client.upload_dataset(project_id, DATA / "header_only.csv")
    recorder.save_json("upload_header_only_csv", {"status_code": resp_b.status_code, "body": _safe_json(resp_b)})
    run_sql(recorder, "sql_after_header_only",
            f"SELECT id, original_filename, profiling_status, profiling_error FROM datasets "
            f"WHERE project_id = '{project_id}';")
    project_after_b = client.get_project(project_id).json()
    recorder.save_json("project_status_after_header_only", project_after_b)

    client.close()
    return {"project_id": project_id, "script_py": _safe_json(resp_a), "header_only": _safe_json(resp_b)}


def tc03() -> dict:
    recorder = Recorder("TC-03")
    client = ApiClient(recorder, "clientTC03")

    project = client.create_project("LA3-TC03a no dataset")
    recorder.save_json("project_a_created", project)
    resp_a = client.start_analysis(project["id"])
    recorder.save_json("TC03a_start_no_dataset", {"status_code": resp_a.status_code, "body": _safe_json(resp_a)})

    project_b = client.create_project("LA3-TC03b bad target")
    recorder.save_json("project_b_created", project_b)
    dataset_b = client.upload_dataset(project_b["id"], DATA / "breast_cancer.csv",
                                      target_column="diagnosis").json()
    recorder.save_json("project_b_dataset", dataset_b)
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        prof = client.get_dataset_profile(dataset_b["id"]).json()
        if prof.get("profiling_status") in ("profiled", "failed"):
            break
        time.sleep(2)
    resp_b = client.patch_target(dataset_b["id"], "no_such_column")
    recorder.save_json("TC03b_patch_bad_target", {"status_code": resp_b.status_code, "body": _safe_json(resp_b)})

    client.close()
    return {"project_a": project["id"], "a": _safe_json(resp_a), "project_b": project_b["id"],
            "b": _safe_json(resp_b)}


def tc04(variant: str = "unreachable") -> dict:
    recorder = Recorder("TC-04" if variant == "unreachable" else f"TC-04-{variant.upper()}")
    if variant == "unreachable":
        env = {"ALTAIR_LLM_PROVIDER": "openai_compatible",
               "ALTAIR_LLM_BASE_URL": "http://mock-llm:9",
               "ALTAIR_LLM_API_KEY": "lab3-dummy-key-not-a-secret",
               "ALTAIR_LLM_MODEL": "mock-model"}
    else:
        env = {"ALTAIR_LLM_PROVIDER": "openai_compatible",
               "ALTAIR_LLM_BASE_URL": "http://mock-llm:8080",
               "ALTAIR_LLM_API_KEY": "lab3-dummy-key-not-a-secret",
               "ALTAIR_LLM_MODEL": "mock-model",
               "ALTAIR_LLM_TIMEOUT_SECONDS": "3"}
        compose.mock_set_mode("slow")
        recorder.note("variant", "slow variant: mock-llm set to mode=slow, timeout=3s")

    compose.recreate_backend(env)
    recorder.note("backend_recreated", f"backend recreated with {env}")

    client = ApiClient(recorder, "clientTC04")
    project = client.create_project(f"LA3-TC04 {variant}")
    recorder.save_json("project_created", project)
    project_id = project["id"]
    dataset = client.upload_dataset(project_id, DATA / "breast_cancer.csv", target_column="diagnosis").json()
    recorder.save_json("dataset_uploaded", dataset)
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        prof = client.get_dataset_profile(dataset["id"]).json()
        if prof.get("profiling_status") in ("profiled", "failed"):
            break
        time.sleep(2)

    t0 = time.monotonic()
    client.start_analysis(project_id)
    final = poll_until_terminal(client, project_id, recorder, timeout_s=1200)
    duration_s = time.monotonic() - t0
    recorder.save_json("duration", {"duration_seconds": duration_s})

    activity = client.get_activity(project_id).json()
    recorder.save_json("activity_final", activity)
    reasoning_sources = {a["agent"]: a.get("reasoning_source") for a in activity.get("agents", [])}
    recorder.save_json("reasoning_sources", reasoning_sources)

    backend_log = compose.logs("backend")
    import re
    matching = "\n".join(l for l in backend_log.splitlines() if re.search(r"LLM|augmentation|provider", l, re.I))
    recorder.save_text("backend_log_llm_lines", matching)

    client.close()
    compose.recreate_backend({"ALTAIR_LLM_PROVIDER": "none", "ALTAIR_LLM_BASE_URL": "",
                              "ALTAIR_LLM_API_KEY": "", "ALTAIR_LLM_MODEL": "",
                              "ALTAIR_LLM_TIMEOUT_SECONDS": "60"})
    recorder.note("backend_restored", "backend recreated with default settings")
    return {"project_id": project_id, "final_status": final, "duration_seconds": duration_s,
            "reasoning_sources": reasoning_sources}


def tc05() -> dict:
    recorder = Recorder("TC-05")
    client = ApiClient(recorder, "clientTC05")

    compose.dc("stop", "db", timeout=60)
    recorder.note("db_stopped", "docker compose stop db")

    # (a) fallback disabled -> expect a hard startup failure.
    try:
        compose.recreate_backend({"ALTAIR_DB_FALLBACK_SQLITE": "false"}, wait=False)
    except Exception as exc:
        recorder.note("recreate_a_exception", str(exc))
    time.sleep(10)
    ps = compose.dc("ps", check=False)
    recorder.save_text("TC05a_compose_ps", ps.stdout + ps.stderr)
    backend_log = compose.logs("backend", tail=40)
    recorder.save_text("TC05a_backend_log_tail40", backend_log)
    status_a_result = None
    try:
        status_a = client.get_system_status()
        status_a_result = {"status_code": status_a.status_code, "body": _safe_json(status_a)}
        recorder.save_json("TC05a_system_status", status_a_result)
    except Exception as exc:
        status_a_result = {"error": str(exc)}
        recorder.save_text("TC05a_system_status_error", str(exc))

    # (b) fallback enabled.
    compose.recreate_backend({"ALTAIR_DB_FALLBACK_SQLITE": "true"})
    recorder.note("recreate_b", "backend recreated with ALTAIR_DB_FALLBACK_SQLITE=true, db still stopped")
    status_b = client.get_system_status()
    recorder.save_json("TC05b_system_status", {"status_code": status_b.status_code, "body": _safe_json(status_b)})
    projects_b = client.list_projects()
    recorder.save_json("TC05b_projects_count", {"status_code": projects_b.status_code,
                                                "count": _safe_json(projects_b).get("count")})

    # (c) restore db, recreate backend with defaults.
    compose.dc("start", "db", timeout=60)
    time.sleep(5)
    compose.recreate_backend({"ALTAIR_DB_FALLBACK_SQLITE": "false"})
    recorder.note("recreate_c", "db restarted, backend recreated with defaults")
    status_c = client.get_system_status()
    recorder.save_json("TC05c_system_status", {"status_code": status_c.status_code, "body": _safe_json(status_c)})
    projects_c = client.list_projects()
    recorder.save_json("TC05c_projects_count", {"status_code": projects_c.status_code,
                                                "count": _safe_json(projects_c).get("count")})

    client.close()
    return {"a": status_a_result, "b": _safe_json(status_b), "c": _safe_json(status_c)}


def tc06() -> dict:
    recorder = Recorder("TC-06")
    client_a = ApiClient(recorder, "clientA_owner")
    project = client_a.create_project("LA3-TC06 owner")
    recorder.save_json("project_created_by_A", project)
    project_id = project["id"]
    dataset = client_a.upload_dataset(project_id, DATA / "breast_cancer.csv", target_column="diagnosis").json()
    recorder.save_json("dataset_uploaded_by_A", dataset)

    # A fresh client with no cookies/headers inherited from client_a.
    client_b = ApiClient(recorder, "clientB_unauthenticated")
    r_list = client_b.list_projects()
    recorder.save_json("B_list_projects", {"status_code": r_list.status_code, "body": _safe_json(r_list)})
    r_get = client_b.get_project(project_id)
    recorder.save_json("B_get_project", {"status_code": r_get.status_code, "body": _safe_json(r_get)})
    r_preview = client_b.get_dataset_preview(dataset["id"])
    recorder.save_json("B_get_dataset_preview", {"status_code": r_preview.status_code, "body": _safe_json(r_preview)})
    r_delete = client_b.delete_project(project_id)
    recorder.save_json("B_delete_project", {"status_code": r_delete.status_code, "body": _safe_json(r_delete)})
    r_get_after = client_b.get_project(project_id)
    recorder.save_json("B_get_project_after_delete_attempt", {"status_code": r_get_after.status_code,
                                                               "body": _safe_json(r_get_after)})
    r_get_after_a = client_a.get_project(project_id)
    recorder.save_json("A_get_project_after_delete_attempt", {"status_code": r_get_after_a.status_code,
                                                               "body": _safe_json(r_get_after_a)})

    # (b) key exposure check.
    compose.recreate_backend({
        "ALTAIR_LLM_PROVIDER": "openai_compatible",
        "ALTAIR_LLM_BASE_URL": "http://mock-llm:8080",
        "ALTAIR_LLM_API_KEY": "lab3-dummy-key-not-a-secret",
        "ALTAIR_LLM_MODEL": "mock-model",
    })
    client_c = ApiClient(recorder, "clientC_key_check")
    status_resp = client_c.get_system_status()
    body_text = status_resp.text
    key_present = "lab3-dummy-key-not-a-secret" in body_text
    recorder.save_json("key_exposure_check", {"status_code": status_resp.status_code,
                                              "key_found_in_response": key_present,
                                              "body": _safe_json(status_resp)})
    compose.recreate_backend({"ALTAIR_LLM_PROVIDER": "none", "ALTAIR_LLM_BASE_URL": "",
                              "ALTAIR_LLM_API_KEY": "", "ALTAIR_LLM_MODEL": ""})
    recorder.note("backend_restored", "backend recreated with default settings")

    client_a.close(); client_b.close(); client_c.close()
    return {"project_id": project_id,
            "list": r_list.status_code, "get": r_get.status_code, "preview": r_preview.status_code,
            "delete": r_delete.status_code, "key_found": key_present}


def tc07(variant: str = "classification") -> dict:
    recorder = Recorder("TC-07" if variant == "classification" else f"TC-07-{variant.upper()}")
    client = ApiClient(recorder, f"clientTC07_{variant}")
    if variant == "classification":
        csv_name, target = "breast_cancer_leak.csv", "diagnosis"
    else:
        csv_name, target = "regression_leak.csv", "outcome"

    project = client.create_project(f"LA3-TC07 {variant} leakage")
    recorder.save_json(f"{variant}_project_created", project)
    project_id = project["id"]
    dataset = client.upload_dataset(project_id, DATA / csv_name, target_column=target).json()
    recorder.save_json(f"{variant}_dataset_uploaded", dataset)

    deadline = time.monotonic() + 120
    while time.monotonic() < deadline:
        prof = client.get_dataset_profile(dataset["id"]).json()
        if prof.get("profiling_status") in ("profiled", "failed"):
            break
        time.sleep(2)
    recorder.save_json(f"{variant}_profile", prof)
    leakage_risks = (prof.get("profile") or {}).get("leakage_risks")
    recorder.save_json(f"{variant}_leakage_risks", leakage_risks)

    client.start_analysis(project_id)
    final = poll_until_terminal(client, project_id, recorder, timeout_s=1200)

    run_sql(recorder, f"{variant}_iterations_db",
            f"SELECT agent_key, iteration, status, output->>'verdict' AS verdict, started_at, finished_at "
            f"FROM agent_runs WHERE project_id = '{project_id}' AND agent_key = 'skeptic_agent' "
            f"ORDER BY started_at;")
    run_sql(recorder, f"{variant}_recommendations_db",
            f"SELECT iteration, stage, algorithm_name, library, adversarial_verdict, superseded, "
            f"round(confidence::numeric,3) FROM recommendations WHERE project_id = '{project_id}' "
            f"ORDER BY iteration, stage;")

    recommendation = client.get_recommendation(project_id).json()
    recorder.save_json(f"{variant}_recommendation", recommendation)

    client.close()
    return {"project_id": project_id, "final_status": final, "leakage_risks": leakage_risks,
            "recommendation": recommendation}


def tc08() -> dict:
    recorder = Recorder("TC-08")
    client = ApiClient(recorder, "clientTC08")
    project = client.create_project("LA3-TC08 restart during run")
    recorder.save_json("project_created", project)
    project_id = project["id"]
    dataset = client.upload_dataset(project_id, DATA / "large_synthetic.csv", target_column="target").json()
    recorder.save_json("dataset_uploaded", dataset)

    deadline = time.monotonic() + 180
    while time.monotonic() < deadline:
        prof = client.get_dataset_profile(dataset["id"]).json()
        if prof.get("profiling_status") in ("profiled", "failed"):
            break
        time.sleep(3)
    recorder.save_json("profile_ready", prof)

    client.start_analysis(project_id)
    recorder.note("start_requested", f"analysis started for {project_id}")

    # Wait until the run is in progress with at least two completed agent runs.
    deadline = time.monotonic() + 300
    while time.monotonic() < deadline:
        analysis = client.get_analysis(project_id).json()
        if analysis.get("status") in ("analyzing", "experimenting") and len(analysis.get("agents_completed", [])) >= 2:
            break
        time.sleep(2)
    recorder.save_json("pre_restart_analysis", analysis)

    compose.dc("restart", "backend", timeout=120)
    recorder.note("backend_restarted", "docker compose restart backend")
    compose.wait_for_backend()

    post_restart = client.get_analysis(project_id).json()
    recorder.save_json("post_restart_analysis_immediate", post_restart)
    run_sql(recorder, "post_restart_agent_runs_db",
            f"SELECT agent_key, iteration, status, started_at, finished_at FROM agent_runs "
            f"WHERE project_id = '{project_id}' ORDER BY started_at;")

    time.sleep(60)
    post_restart_60s = client.get_analysis(project_id).json()
    recorder.save_json("post_restart_analysis_60s", post_restart_60s)
    run_sql(recorder, "post_restart_60s_agent_runs_db",
            f"SELECT agent_key, iteration, status, started_at, finished_at FROM agent_runs "
            f"WHERE project_id = '{project_id}' ORDER BY started_at;")

    resp_no_force = client.start_analysis(project_id, force=False)
    recorder.save_json("restart_no_force", {"status_code": resp_no_force.status_code,
                                            "body": _safe_json(resp_no_force)})
    resp_force = client.start_analysis(project_id, force=True)
    recorder.save_json("restart_with_force", {"status_code": resp_force.status_code,
                                              "body": _safe_json(resp_force)})

    final = poll_until_terminal(client, project_id, recorder, timeout_s=1800)
    client.close()
    return {"project_id": project_id, "pre_restart": analysis, "post_restart": post_restart,
            "final_status": final}


def tc09() -> dict:
    recorder = Recorder("TC-09")
    compose.mock_set_mode("garbage")
    recorder.note("mock_mode", "mock-llm set to mode=garbage")
    compose.recreate_backend({
        "ALTAIR_LLM_PROVIDER": "openai_compatible",
        "ALTAIR_LLM_BASE_URL": "http://mock-llm:8080",
        "ALTAIR_LLM_API_KEY": "lab3-dummy-key-not-a-secret",
        "ALTAIR_LLM_MODEL": "mock-model",
    })

    client = ApiClient(recorder, "clientTC09")
    project = client.create_project("LA3-TC09 malformed llm output")
    recorder.save_json("project_created", project)
    project_id = project["id"]
    dataset = client.upload_dataset(project_id, DATA / "breast_cancer.csv", target_column="diagnosis").json()
    recorder.save_json("dataset_uploaded", dataset)
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        prof = client.get_dataset_profile(dataset["id"]).json()
        if prof.get("profiling_status") in ("profiled", "failed"):
            break
        time.sleep(2)

    client.start_analysis(project_id)
    final = poll_until_terminal(client, project_id, recorder)

    activity = client.get_activity(project_id).json()
    recorder.save_json("activity_final", activity)
    reasoning_sources = {a["agent"]: a.get("reasoning_source") for a in activity.get("agents", [])}
    recorder.save_json("reasoning_sources", reasoning_sources)

    mock_log = compose.logs("mock-llm")
    recorder.save_text("mock_llm_log", mock_log)
    import re
    backend_log = compose.logs("backend")
    matching = "\n".join(l for l in backend_log.splitlines() if re.search(r"unusable|JSON|augmentation", l, re.I))
    recorder.save_text("backend_log_json_lines", matching)

    client.close()
    compose.recreate_backend({"ALTAIR_LLM_PROVIDER": "none", "ALTAIR_LLM_BASE_URL": "",
                              "ALTAIR_LLM_API_KEY": "", "ALTAIR_LLM_MODEL": ""})
    return {"project_id": project_id, "final_status": final, "reasoning_sources": reasoning_sources}


def tc10() -> dict:
    recorder = Recorder("TC-10")
    client = ApiClient(recorder, "clientTC10")
    project = client.create_project("LA3-TC10 duplicate start")
    recorder.save_json("project_created", project)
    project_id = project["id"]
    dataset = client.upload_dataset(project_id, DATA / "breast_cancer.csv", target_column="diagnosis").json()
    recorder.save_json("dataset_uploaded", dataset)
    deadline = time.monotonic() + 60
    while time.monotonic() < deadline:
        prof = client.get_dataset_profile(dataset["id"]).json()
        if prof.get("profiling_status") in ("profiled", "failed"):
            break
        time.sleep(2)

    import concurrent.futures
    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(client.start_analysis, project_id)
        f2 = pool.submit(client.start_analysis, project_id)
        resp1, resp2 = f1.result(), f2.result()
    recorder.save_json("start_response_1", {"status_code": resp1.status_code, "body": _safe_json(resp1)})
    recorder.save_json("start_response_2", {"status_code": resp2.status_code, "body": _safe_json(resp2)})

    time.sleep(3)
    count = run_sql(recorder, "dataset_analyst_rows_iter1",
                    f"SELECT count(*) FROM agent_runs WHERE project_id = '{project_id}' "
                    f"AND agent_key = 'dataset_analyst_agent' AND iteration = 1;")
    poll_until_terminal(client, project_id, recorder)
    client.close()
    return {"project_id": project_id, "resp1": _safe_json(resp1), "resp2": _safe_json(resp2),
            "dataset_analyst_rows_iter1": count}


def _safe_json(resp) -> dict:
    try:
        return resp.json()
    except ValueError:
        return {"raw_text": resp.text[:2000]}


COMMANDS = {
    "A-01": lambda: a01_a02_a03_a05(),
    "A-02": lambda: a01_a02_a03_a05(),
    "A-03": lambda: a01_a02_a03_a05(),
    "A-04": a04_run2_llm_mock,
    "A-05": lambda: a01_a02_a03_a05(),
    "A-06": lambda: a01_a02_a03_a05(),
    "TC-01": tc01,
    "TC-02": tc02,
    "TC-03": tc03,
    "TC-04": lambda: tc04("unreachable"),
    "TC-04-SLOW": lambda: tc04("slow"),
    "TC-05": tc05,
    "TC-06": tc06,
    "TC-07": lambda: tc07("classification"),
    "TC-07-REGRESSION": lambda: tc07("regression"),
    "TC-08": tc08,
    "TC-09": tc09,
    "TC-10": tc10,
}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("test_id", choices=sorted(COMMANDS.keys()))
    args = parser.parse_args()
    result = COMMANDS[args.test_id]()
    print(f"{args.test_id} done. Evidence saved under lab3/evidence/")
    print(result)


if __name__ == "__main__":
    main()
