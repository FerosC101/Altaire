# CS 413 Laboratory Activity 3 — Verification Test Plan

**Feature under verification:** F-14 – Adversarial Verification of Candidate Algorithm Recommendations.

Expected results below are fixed before any test runs and are never edited after the fact.
A mismatch between Expected and Actual is recorded as a Fail in `RESULTS.md`.

## Worksheet A – Component integration verification

| ID | Component interaction | Expected result (Lab 2 reference) |
|---|---|---|
| A-01 | Frontend / client → `POST /api/analysis/{project_id}/start` → `pipeline.start_pipeline_async` | `202 Accepted`; analysis queued and acknowledged without blocking the request; project status changes to an in-progress state (Lab 2 I-1, steps 1–2) |
| A-02 | Background worker → `AgentOrchestrator` → Dataset Analyst, Task Classifier, Algorithm Selection, Research agents | Agents execute in the documented order; one persisted execution record per agent with status and timestamps (Lab 2 steps 3–4) |
| A-03 | `AgentOrchestrator` → `SkepticAgent.execute(context)` → MCP tool `analyze_features` | Adversarial result with a verdict and structured, categorized findings (challenge, severity, evidence, recommendation); deterministic checks are authoritative (Lab 2 I-2, step 6) |
| A-04 | `SkepticAgent` → `LLMClient.complete` (OpenAI-compatible adapter) → JSON validation of the LLM output | LLM critique is validated before use; LLM findings are advisory only and cannot lower or override the deterministic verdict; invalid values are rejected or normalized (Lab 2 I-3, I-4, merge rule) |
| A-05 | `AgentOrchestrator` → database (`agent_runs`, `recommendations`) | Adversarial execution persisted with agent name, status, structured output and timestamps; verdict linked to the recommendation (Lab 2 step 9) |
| A-06 | Agents page ← `GET /api/agents/{project_id}/activity` | UI displays live agent status and the verification verdict with its findings; progress reaches the UI while the run is in progress (Lab 2 I-5, steps 10–11) |

## Worksheet B – System testing and failure analysis

| Test ID / Type | Input or condition | Expected result (reference) |
|---|---|---|
| TC-01 / Normal operation | `breast_cancer.csv`, target `diagnosis`, analysis started | Run reaches `complete`; Skeptic verdict recorded; final recommendation names an algorithm and library supported by measured metrics (TR UC-01; Lab 2 Worksheet A) |
| TC-02 / Invalid input – file | (a) upload `script.py`; (b) upload `header_only.csv` | (a) `400 unsupported_file_type`; (b) `400 empty_dataset`; the invalid file is rejected and no dataset record is kept (TR §13.9, §15.2, TC-02) |
| TC-03 / Invalid input – workflow | (a) start analysis on a project with no dataset; (b) set target to a non-existent column | (a) rejected with a workflow error and a remedy, no run started; (b) validation error naming the valid columns (TR §16.1; Lab 2 I-1 precondition errors) |
| TC-04 / Service failure – LLM provider unreachable | Provider `openai_compatible` pointed at a local port with nothing listening | Adapter retries, then the platform degrades to deterministic reasoning; the run still completes; outputs labelled as not LLM-reviewed (Lab 2 I-2, I-3; FR-24) |
| TC-05 / Service failure – database unavailable | PostgreSQL stopped; backend restarted with SQLite fallback disabled, then enabled | Disabled: clear, safe startup failure (no silent success). Enabled: fallback is explicitly reported by `GET /api/system/status` (TR §16.1 Database Failure) |
| TC-06 / Security – authorization and secret exposure | (a) a second, unauthenticated client lists, reads, previews and deletes a project it did not create; (b) `GET /api/system/status` with an LLM key configured | (a) `401` without credentials / `404` for another user's project; no data returned and nothing deleted (Lab 2 I-1; TR §15.1, TC-12). (b) key never appears in any response (TR §15.3) |
| TC-07 / Project-specific – target leakage | `breast_cancer_leak.csv` (a column copying the target), and `regression_leak.csv` | Skeptic returns `REJECT` with a leakage finding; the bounded loop stops; no recommendation is presented as validated while the leak remains (Lab 2 bounded REJECT loop; TR §4.7, §11.1, §21.1) |
| TC-08 / Communication failure – backend restart during a run | Backend container restarted while an analysis is running | Run state is not lost: the run resumes, or is marked failed with a reason; the user can restart it (Lab 2 Worksheet A rationale for the worker; TR §6.2) |
| TC-09 / Extra – malformed LLM output | Mock LLM returns non-JSON text | Output rejected by validation; agent keeps deterministic result; run completes (Lab 2 I-4) |
| TC-10 / Extra – duplicate start request | Two start requests sent back-to-back for one project | Second request does not start a second concurrent run (TR §6.2; Lab 2 I-1 duplicate prevention) |
