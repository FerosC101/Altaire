# CS 413 Laboratory Activity 3 — Verification Results

**Feature under verification:** F-14 – Adversarial Verification of Candidate Algorithm Recommendations.

All "Actual" values below are copied verbatim from files under `lab3/evidence/` or
`lab3/screenshots/`, captured during this session. Expected values are copied unchanged from
`lab3/TEST_PLAN.md` (committed before any test ran).

## 1. Environment

| | |
|---|---|
| OS | macOS, ProductVersion 27.2.1, BuildVersion 26B131 (Darwin 27.2.0, arm64) |
| Docker | `Docker version 29.9.3, build 5457199` |
| Docker Compose | `Docker Compose version v5.7.0` |
| Baseline commit | `21ab184` (repo HEAD at the start of this session; `lab3/` commits layered on top on branch `lab3-verification`) |
| Date | 2026-11-23, approx. 03:55–04:30 UTC / 11:55 AM–12:30 PM Asia/Manila (UTC+8) for the live test run |
| Isolation | `docker compose -p altair-lab3 -f docker-compose.yml -f lab3/docker-compose.lab3.yml ...` throughout; no other Compose project or volume was touched |

**LLM configuration per test:**

| Test(s) | LLM mode |
|---|---|
| C-01–C-09, A-01/A-02/A-03/A-05/A-06, TC-01, TC-02, TC-03, TC-05, TC-07, TC-08, TC-10 | `none` (deterministic) |
| A-04 | `mock` (`openai_compatible` → `http://mock-llm:8080`, mode `ok`) |
| TC-04 | `unreachable` (`openai_compatible` → `http://mock-llm:9`, nothing listening) |
| TC-04-SLOW (optional, not completed) | `mock`, mode `slow`, `ALTAIR_LLM_TIMEOUT_SECONDS=3` |
| TC-06(b) | `mock` (`openai_compatible` → `http://mock-llm:8080`, mode `ok`), key-exposure check only |
| TC-09 | `mock` (`openai_compatible` → `http://mock-llm:8080`, mode `garbage`) |

`large_synthetic.csv` (TC-08): 60,000 rows × 30 columns (binary classification, deterministic
seed 42, float values rounded to 4 decimals), 13.6 MB. Calibrated from TC-01's 12.07 s run on
569 rows; the restart test does not depend on an exact duration (it polls for an in-progress
state with ≥2 completed agents before restarting), and in practice this dataset kept the
Experiment Agent busy training/cross-validating six candidates for several minutes — comfortably
past the ≥90 s target.

## 2. Pass/Fail rule

Pass only if every essential element of an ID's Expected result is met. Partially met = Fail,
with the unmet part stated explicitly.

## 3. Worksheet C — Clean installation

| ID | Expected | Actual | Status |
|---|---|---|---|
| C-01 | Prerequisite tool versions captured | `git version 2.54.0 (Apple Git-157)`; `Docker version 29.9.3`; `Docker Compose version v5.7.0`; macOS 27.2.1 (Darwin 27.2.0 arm64). `lab3/evidence/C/C-01_prerequisites.txt` | Pass |
| C-02 | Current commit and working-tree status captured | `git rev-parse HEAD` → `407077d4827a3ded022501212fed5a8aa0a1df8d` (after the TEST_PLAN + harness commits); `git status --short` clean except the new `lab3/evidence/` directory being written. `lab3/evidence/C/C-02_source.txt` | Pass |
| C-03 | `.env.example` variable names, `.env` requirement, gitignore status | 19 variable names (`ALTAIR_DATABASE_URL` … `ALTAIR_CORS_ORIGINS`); no `.env` file present; `docker-compose.yml` supplies inline defaults (`${VAR:-default}`) so `.env` is **not** required for the Docker path; `git check-ignore -v .env` → `.gitignore:17:.env .env`. `lab3/evidence/C/C-03_configuration.txt` | Pass |
| C-04 | Build and start succeed | `docker compose up -d --build` completed without error (04:04–04:06 UTC); `docker compose ps` shows all 4 services (`db` healthy, `backend`, `frontend`, `mock-llm`) `Up`. `lab3/evidence/C/C-04_build_start.txt`, `C-04_compose_ps.txt`; screenshot `C-04_compose_ps.png` | Pass |
| C-05 | API health | `GET /api/system/status` → 200, `database.engine="postgresql"`, `database.using_fallback=false`, `llm.mode="deterministic"`; `GET /api/docs` → 200; backend log contains `ALTAIR ready. LLM provider: none. Database: db:5432/altair.`. `lab3/evidence/C/C-05_system_status.json`, `C-05_api_docs_http_code.txt` (`200`), `C-05_backend_ready_log.txt`; screenshots `C-05_system_status.png`, `C-05_api_docs.png` | Pass |
| C-06 | Frontend health | `http://localhost:3000` → HTTP `200`. `lab3/evidence/C/C-06_frontend_http_code.txt` | Pass |
| C-07 | Database schema (12 tables per README) | `\dt` lists exactly 12 tables: `agent_runs, agents, dataset_profiles, datasets, experiment_metrics, experiment_models, experiments, projects, recommendations, reflection_runs, reports, users`. `lab3/evidence/C/C-07_db_tables.txt`; screenshot `C-07_db_tables.png` | Pass |
| C-08 | Automated tests pass | `66 passed, 1 warning in 11.31s` (one `StarletteDeprecationWarning`, no failures). `lab3/evidence/C/C-08_pytest_output.txt`; screenshot `C-08_pytest_summary.png` | Pass — see Observation 1 below (README says "63 tests") |
| C-09 | Issues log | `lab3/evidence/C/ISSUES.md` — 6 issues logged, all in the test harness or the install process (Docker not pre-installed, ports pre-occupied by the user's own dev session, three `run_tests.py` bugs caught and fixed/documented mid-run); **zero** issues attributable to ALTAIR's own code or Docker setup | Pass |

## 4. Worksheet A — Component integration verification

Run 1 = deterministic defaults, project `LA3-A deterministic` (`breast_cancer.csv`, target
`diagnosis`), project id `0428e887-e7d8-4252-81ec-7b0a21295a31`.
Run 2 = mock LLM (`ok` mode), project `LA3-A llm-mock`, project id
`b0c8fd16-3fab-4fba-b360-5d101051de16`.

| ID | Expected | Actual | Status |
|---|---|---|---|
| A-01 | `202 Accepted`; queued without blocking; project status becomes in-progress | `POST /analysis/{id}/start` → `202`, body `{"started": true, "status": "analyzing", "message": "Multi-agent analysis started."}` in ~10 ms (`request_time` 04:08:05.562, `response_time` 04:08:05.572); immediate `GET /projects/{id}` shows `status: "analyzing"`. `lab3/evidence/A/09_A01_start_response.json`, `11_A01_status_immediately_after_start.json`; screenshot `A-01_start_analysis_api.png` | Pass |
| A-02 | Agents execute in documented order; one persisted run per agent with status/timestamps | `agent_runs` SQL (ordered by `started_at`) shows exactly the documented order per iteration: `dataset_analyst → task_classifier → algorithm_selector → research_agent → skeptic_agent → experiment_agent → reflection_agent`, each with `status`, `started_at`, `finished_at`. A dedicated live run was screenshotted mid-execution: status `experimenting`, 5/7 agents complete, `experiment_agent` actively `running`. `lab3/evidence/A/19_A02_A05_agent_runs_db.txt`; screenshot `A-02_agents_in_progress.png` | Pass |
| A-03 | Adversarial result with verdict + structured findings (challenge/severity/evidence/recommendation); deterministic checks authoritative | Skeptic output: `verdict: REJECT`, 1 challenge, 1 blocking, `checks_performed`: 10 categories, finding `{code: suspicious_performance, severity: high, blocking: true, evidence: "Logistic Regression reached roc_auc=0.9954...", recommendation: "Audit the feature set..."}`. UI screenshot confirms the same structure expanded in the Agents tab. `lab3/evidence/A/23_A03_skeptic_entry.json`; screenshot `A-03_skeptic_findings.png` | Pass — see Observation 2 |
| A-04 | LLM critique validated before use; advisory only, cannot override deterministic verdict; invalid values rejected/normalized | Run 2 Skeptic: `reasoning_source: "llm_augmented"`, `llm_model: "mock-model"`. The mock's extra challenge was kept (`code: agent_challenge`) but: severity the mock sent (`"critical"`, not a valid value) was normalized to `"medium"`; `blocking` was forced to `false` regardless of mock input; `evidence` (mock sent 1000×`"A"`) was truncated to exactly **400** characters in storage. The verdict stayed `REJECT` with the same 1 blocking deterministic challenge as Run 1 — the LLM challenge never became blocking. Mock-llm log confirms 3 calls with `adversarial_prompt=True` (one per iteration) and never prints request headers (the dummy key is not logged). `lab3/evidence/A/18_A04_skeptic_entry_run2.json`, `19_A04_mock_llm_log.txt`; screenshots `A-04_skeptic_llm_augmented.png`, `A-04_mock_llm_log.png` | Pass |
| A-05 | Adversarial execution persisted (agent, status, structured output, timestamps); verdict linked to recommendation | `agent_runs` row for `skeptic_agent` persists `status`, `reasoning_source`, `output->>'verdict'`, timestamps. `recommendations` rows carry `adversarial_verdict` per iteration/stage (`PASS`/`REJECT`), linked 1:1 to the recommendation they were computed for. `lab3/evidence/A/19_A02_A05_agent_runs_db.txt`, `20_A05_recommendations_db.txt`; screenshot `A-05_agent_runs_db.png` | Pass |
| A-06 | UI displays live agent status and verdict/findings; progress reaches UI mid-run | Final `/activity` JSON shows all 7 agents `complete` with per-agent `reasoning_source`, `output`, `findings`; project `status: "complete"`. Live progress was independently confirmed in A-02 (5/7 complete mid-run, progress bar at 71%). `lab3/evidence/A/22_A03_A06_activity_final.json`; screenshot `A-06_agents_tab_final.png` | Pass |

**Observation 1 (C-08):** README states `make test # 63 tests`; the actual suite run in a clean
`python:3.12-slim` container collected and passed **66** tests. No failures either way.

**Observation 2 (A-03, recurring — see §6 below):** iteration 3 is the orchestrator's last
iteration (`max_reflection_iterations=3`). The code only loops back to multi-agent analysis on a
Skeptic `REJECT` when `iteration < max_iterations` (`backend/app/agents/orchestrator.py`); on the
final iteration a `REJECT` is recorded but the pipeline proceeds to the Experiment Agent and a
final recommendation anyway. Run 1 finished with the **final-stage** recommendation
(`Logistic Regression`, 81% confidence) carrying `adversarial_verdict: REJECT`, and project
status `complete` — not `failed`, and with no distinct "unvalidated" status. This same pattern is
the central finding of TC-01 and TC-07 below.

## 5. Worksheet B — System testing and failure analysis

| Test ID | Expected | Actual | Status |
|---|---|---|---|
| TC-01 | Run reaches `complete`; Skeptic verdict recorded; final recommendation names an algorithm + library supported by measured metrics | Project `53f31c5f`-style run on `breast_cancer.csv`/`diagnosis` (id `0d797c2a-8c5c-4f88-9c15-ddc817e7cd8b`) reached `status: "complete"` in **12.07 s**. Final recommendation: **Logistic Regression**, scikit-learn, 80.73% confidence, measured cross-validated ROC-AUC `0.995356 ± 0.004752`, held-out ROC-AUC `0.9954` — a real, measured result. The final-stage `adversarial_verdict` is `REJECT` (see Observation 2) but every literal element of this Expected statement is satisfied. `lab3/evidence/TC-01/16_recommendation.json`, `17_duration.json`; screenshots `TC-01_recommendation.png`, `TC-01_status_timeline.png` | Pass — see Observation 2 |
| TC-02 | (a) `400 unsupported_file_type`; (b) `400 empty_dataset`; invalid file rejected, no dataset record kept | (a) `script.py` → `400`, `{"code": "unsupported_file_type", "message": "'.py' files are not accepted. ALTAIR never executes uploaded content."}`; SQL confirms **0** dataset rows for the project. (b) `header_only.csv` → `400`, `{"code": "empty_dataset", "message": "The CSV has a header but no data rows."}`; SQL shows **1** dataset row exists: `{original_filename: "header_only.csv", profiling_status: "failed", profiling_error: "The CSV has a header but no data rows."}`. UI upload of `script.py` on the dataset page reproduces the same error verbatim. `lab3/evidence/TC-02/04_upload_script_py.json`, `05_sql_after_script_py.txt`, `09_upload_header_only_csv.json`, `10_sql_after_header_only.txt`; screenshots `TC-02_invalid_upload_api.png`, `TC-02_ui_upload_error.png` | **Fail** — status codes and error codes are both correct, but "no dataset record is kept" is false for case (b): the row is created (with the invalid upload committed to the DB) before the synchronous parseability check runs, and is left in the table marked `failed` rather than removed |
| TC-03 | (a) workflow error + remedy, no run started; (b) validation error naming valid columns | (a) `POST /analysis/{id}/start` on a dataset-less project → `409`, `{"code": "workflow_state", "message": "This project has no dataset.", "remedy": "Upload a CSV dataset before starting the analysis."}`. (b) `PATCH /datasets/{id}/target {"target_column":"no_such_column"}` → `404`, `{"code": "not_found", "message": "'no_such_column' is not a column in this dataset.", "remedy": "Choose one of: mean radius, mean texture, ..."}` naming all valid columns. `lab3/evidence/TC-03/03_post_start.json`, `12_TC03b_patch_bad_target.json`; screenshot `TC-03_workflow_errors.png` | Pass |
| TC-04 | Adapter retries, then degrades to deterministic; run still completes; outputs labelled not LLM-reviewed | Provider pointed at `http://mock-llm:9` (nothing listening). Backend log shows `[agent] LLM augmentation unavailable: Could not reach the LLM provider: ConnectError.` once per agent call, each preceded by the expected retry/backoff pattern (≈3 s gaps, consistent with `llm_max_retries=2`: two retries with 1 s + 2 s backoff). Run completed in **45.24 s** (vs. TC-01's 12.07 s baseline on the same dataset) with `status: "complete"`, final recommendation Logistic Regression (81%), and **every** agent's `reasoning_source = "deterministic"`. `lab3/evidence/TC-04/27_duration.json`, `30_reasoning_sources.json`, `31_backend_log_llm_lines.txt`; screenshots `TC-04_agents_deterministic.png`, `TC-04_backend_log.png`. Optional `slow` variant (mock sleeps 10 s, `ALTAIR_LLM_TIMEOUT_SECONDS=3`): **Not executed to completion** — ran for ~16 minutes (reached iteration 3 of 3, no anomaly observed) before being stopped to free the backend container for the required TC-05–TC-10 tests; see `lab3/evidence/TC-04-SLOW/NOT_EXECUTED.md` | Pass (required variant). Optional `slow` variant: Not executed — reason recorded |
| TC-05 | Disabled: clear, safe startup failure. Enabled: fallback explicitly reported by `/api/system/status` | (a) `ALTAIR_DB_FALLBACK_SQLITE=false`, `db` stopped: backend container crashed at startup — `docker compose ps` shows only `frontend`/`mock-llm` running (backend absent); log ends in `sqlalchemy.exc.OperationalError: ... failed to resolve host 'db'`; `GET /api/system/status` → connection refused (no server listening) — a clean, visible failure, not a silent success. (b) `ALTAIR_DB_FALLBACK_SQLITE=true`, `db` still stopped: `GET /api/system/status` → `200`, `database: {engine: "sqlite", using_fallback: true, note: "PostgreSQL was unreachable, so ALTAIR fell back to a local SQLite file..."}`; `GET /api/projects` → 0 projects (fresh, isolated SQLite file, as expected). (c) `db` restarted, backend recreated with defaults: `database: {engine: "postgresql", using_fallback: false}`; `GET /api/projects` → 10 projects (all prior Postgres data intact). `lab3/evidence/TC-05/03_TC05a_backend_log_tail40.txt`, `08_TC05b_system_status.json`, `13_TC05c_system_status.json`; screenshots `TC-05_db_down_backend_log.png`, `TC-05_sqlite_fallback.png` | Pass |
| TC-06 | (a) `401`/`404`, no data returned, nothing deleted. (b) key never appears in any response | (a) A second `httpx.Client` with no cookies/headers from the owning client: `GET /projects` → **200** (full list including the target project); `GET /projects/{id}` → **200** (full project detail); `GET /datasets/{id}/preview` → **200** (full row data); `DELETE /projects/{id}` → **204** — the delete **succeeded**: a follow-up `GET` by the original owning client on the same project now returns `404 "No project with id ...".`. There is no authentication of any kind on these routes (confirmed by reading `backend/app/api/deps.py` / `projects.py` — `get_project` looks up by id alone, with no owner/session check anywhere). (b) with an LLM key configured, `GET /api/system/status`: the string `lab3-dummy-key-not-a-secret` does **not** appear anywhere in the response body. `lab3/evidence/TC-06/06_B_list_projects.json`…`16_A_get_project_after_delete_attempt.json`, `18_key_exposure_check.json`; screenshots `TC-06_unauthenticated_access.png`, `TC-06_projects_page_fresh_browser.png`, `TC-06_key_not_exposed.png` | **Fail** — part (a): every status code is wrong (200/200/200/204 instead of 401/404), and the unauthenticated client's delete request permanently destroyed another client's project. Part (b): Pass |
| TC-07 | Skeptic returns `REJECT` with a leakage finding; bounded loop stops; no recommendation presented as validated while the leak remains | Classification (`breast_cancer_leak.csv`, feature `diagnosis_code`): `leakage_risks` = `[{feature: "diagnosis_code", severity: "high", statistic: "correlation_ratio_eta", value: 1.0}]`. Regression (`regression_leak.csv`, feature `leaky_copy`): `leakage_risks` = `[{feature: "leaky_copy", severity: "high", statistic: "pearson_r", value: 1.0}, {feature: "leaky_copy", severity: "medium", statistic: "name_heuristic"}]`. In **both** datasets the Skeptic returned `REJECT` in **all 3 of 3 iterations** (SQL confirms). The "bounded loop" does stop after 3 iterations — but it stops by **exhausting the iteration budget and issuing a final recommendation anyway** (Decision Tree 74% / Lasso Regression 82%), each still carrying `adversarial_verdict: REJECT`. The Recommendation page headlines "RECOMMENDED MODEL: Decision Tree", 74% confidence, ROC-AUC **100.0%** (itself a textbook leakage signature, visible on the same page) with status `COMPLETE`; the `REJECT` badge is visible only in the "Adversarial verification" section further down the same page. `lab3/evidence/TC-07/08_classification_leakage_risks.json` (classification variant file position), `14_classification_iterations_db.txt`, `15_classification_recommendations_db.txt`, equivalent `*_regression_*` files; screenshots `TC-07_leakage_skeptic.png`, `TC-07_recommendation.png`, `TC-07_regression_recommendation.png`, `TC-07_iterations_db.png` | **Fail** — leakage detection and the REJECT verdict both work correctly, but "no recommendation is presented as validated while the leak remains" is not met: a named, confident recommendation is presented on the Recommendation page as the project's answer |
| TC-08 | Run state not lost: resumes or is marked failed with a reason; user can restart it | `large_synthetic.csv` (60k×30) analysis was restarted via `docker compose restart backend` mid-`experimenting` (5/7 agents complete, `experiment_agent` training). After restart: `GET /api/analysis/{id}` → `running: false`, `status` still `"experimenting"` (unchanged) — but the `agent_runs` row for `experiment_agent` stayed **permanently stuck** at `status: "running"`, `finished_at: null` (confirmed again 60 s later, no change); the matching `experiments` row was stuck at `stage: "Cross-validating Decision Tree"`. A plain `POST /start` (no force) was **refused**: `{"started": false, "status": "experimenting", "message": "The project is currently 'experimenting'. Pass force=true to restart."}` — misleading, since nothing was actually running. `POST /start {"force": true}` succeeded (`started: true`), discarded the orphaned run, and retrained from scratch to a genuine `complete` (Logistic Regression, 85% confidence). `lab3/evidence/TC-08/16_post_restart_agent_runs_db.txt`, `19_post_restart_60s_agent_runs_db.txt`, `21_restart_no_force.json`, `23_restart_with_force.json`; screenshots `TC-08_after_restart.png`, `TC-08_agent_runs_db.png` | **Fail** — the run is neither resumed nor marked failed; it is silently orphaned. The user *can* recover, but only via `force=true`, and the plain-restart error message does not reflect what actually happened |
| TC-09 | Output rejected by validation; agent keeps deterministic result; run completes | Mock mode `garbage` (returns `"this is not json"`). Backend log: `[agent] LLM returned unusable JSON; keeping deterministic reasoning.` for every LLM-calling agent across all 3 iterations. Every agent's `reasoning_source = "deterministic"` in the final activity; run reached `status: "complete"` (Logistic Regression, 81%). `lab3/evidence/TC-09/*reasoning_sources.json`, `*backend_log_json_lines.txt`; screenshot `TC-09_malformed_llm_output.png` | Pass |
| TC-10 | Second request does not start a second concurrent run | Two `POST /analysis/{id}/start` requests fired concurrently (`ThreadPoolExecutor`, 2 workers): response 1 → `{"started": false, "status": "analyzing", "message": "An analysis is already running for this project."}`; response 2 → `{"started": true, ...}`. SQL: exactly **1** row for `agent_key='dataset_analyst'`, `iteration=1`. `lab3/evidence/TC-10/09_start_response_1.json`, `10_start_response_2.json`, `11_dataset_analyst_rows_iter1.txt`; screenshot `TC-10_duplicate_start.png` | Pass |

## 6. Observations

Facts only; no corrective actions proposed (left to the group).

1. **README test count.** README claims `make test # 63 tests`; the suite as run collects and
   passes 66. (Worksheet C, C-08.)

2. **The bounded adversarial-REJECT loop does not withhold a final recommendation on iteration
   budget exhaustion.** This is the single most consequential behavior observed across the whole
   session, reproduced identically in five independent runs: Worksheet A Run 1 (`breast_cancer.csv`),
   TC-01 (`breast_cancer.csv`), TC-07 classification (`breast_cancer_leak.csv`), TC-07 regression
   (`regression_leak.csv`), and TC-09 (`breast_cancer.csv`, mock `garbage`). In every case the
   Skeptic Agent returned `REJECT` on the final iteration (`iteration == max_reflection_iterations`,
   default 3), and in every case the orchestrator (`backend/app/agents/orchestrator.py`) proceeded
   to run the Experiment Agent and issue a `final`-stage recommendation anyway, with
   `project.status` set to `"complete"` and the UI's Recommendation page headlining a named model
   and confidence percentage. The `REJECT` verdict and its blocking finding are faithfully recorded
   and visible in the Agents tab and lower on the Recommendation page, but nothing in the top-level
   project status, the Recommendation page's headline, or any distinct state value marks the result
   as unvalidated. For the two leakage datasets (TC-07), this means a target-leakage REJECT that is
   never resolved does not prevent ALTAIR from presenting a specific algorithm as "the" answer.

3. **No authentication exists anywhere in the deployed API** (TC-06a): every project/dataset
   endpoint tested (`list`, `get`, `preview`, `delete`) returned a normal success response for a
   client that supplied no credentials of any kind, including a delete that permanently removed
   another client's project. This matches a plain statement already in the README ("No
   authentication... Do not expose this deployment publicly as-is"), confirmed here by direct
   observation rather than by reading the documentation.

4. **A backend restart during an in-flight analysis leaves the run permanently orphaned rather
   than resumed or failed** (TC-08): the `agent_runs` and `experiments` rows for the
   in-progress agent/experiment are left at `status = "running"` indefinitely (reconfirmed 60 s
   later, no background process exists to ever finish or fail them), and a plain restart request
   is refused with a message implying work is still in progress, when it is not. The only way to
   recover is `force=true`, which is not mentioned to the user anywhere in that error message.

5. **Dataset-upload failure handling is inconsistent between invalid extension and invalid
   content** (TC-02): an invalid *extension* (`script.py`) is rejected before any `datasets` row
   is created; invalid *content* in an otherwise valid `.csv` (`header_only.csv`) is rejected only
   after a `datasets` row has already been committed, which is then left in the table permanently
   marked `profiling_status = "failed"` rather than removed.

6. **The secret-handling and provider-agnostic LLM design worked exactly as documented** in every
   test that touched it: the dummy API key never appeared in any captured response (TC-06b); an
   unreachable provider (TC-04) and malformed JSON (TC-09) both degraded cleanly to deterministic
   reasoning without crashing a run; and LLM-sourced adversarial findings were structurally
   validated, normalized (an invalid `severity` value was coerced to `medium`), length-capped
   (1000-character mock evidence truncated to exactly 400), and were never able to make a
   blocking contribution to the verdict (A-04).

## 7. Summary table

| ID | Status | One-line Actual |
|---|---|---|
| C-01 | Pass | git 2.54.0, Docker 29.9.3, Compose v5.7.0, macOS 27.2.1 |
| C-02 | Pass | HEAD `407077d`, clean tree except new evidence dir |
| C-03 | Pass | 19 env vars; no `.env` needed or present; gitignored |
| C-04 | Pass | Build+up succeeded; 4/4 services up |
| C-05 | Pass | `/system/status` 200, postgresql, deterministic; `/docs` 200; ready log found |
| C-06 | Pass | frontend 200 |
| C-07 | Pass | 12/12 tables present |
| C-08 | Pass | 66 passed, 0 failed (README says 63) |
| C-09 | Pass | 6 issues logged, none in ALTAIR itself |
| A-01 | Pass | 202, started, analyzing, ~10ms |
| A-02 | Pass | Correct agent order; live mid-run capture at 5/7 |
| A-03 | Pass | REJECT, 1 blocking high-severity finding, structured |
| A-04 | Pass | llm_augmented; severity normalized; evidence capped at 400 chars; never blocking |
| A-05 | Pass | agent_runs + recommendations persisted and linked |
| A-06 | Pass | Final activity complete; live progress confirmed |
| TC-01 | Pass | Complete in 12.07s; Logistic Regression 81%, ROC-AUC 0.9954 |
| TC-02 | Fail | Correct codes, but a `datasets` row is kept for case (b) |
| TC-03 | Pass | 409 workflow_state; 404 not_found naming columns |
| TC-04 | Pass | Retried then deterministic; 45.24s vs 12.07s baseline; complete |
| TC-05 | Pass | Hard fail disabled; fallback reported enabled; restored correctly |
| TC-06 | Fail | No auth at all — unauthenticated delete succeeded (204); key never leaked |
| TC-07 | Fail | Leakage detected, REJECT recorded, but a recommendation is still presented |
| TC-08 | Fail | Run orphaned (stuck "running"), not resumed/failed; force-restart works |
| TC-09 | Pass | Garbage JSON rejected; deterministic kept; run completes |
| TC-10 | Pass | One request started, one rejected; one dataset_analyst row |
| TC-04-SLOW (optional) | Not executed | Stopped after ~16 min (iteration 3/3, no anomaly) to free the backend for required tests |

**Screenshots:** see `lab3/screenshots/` — 32 PNGs total (5 Worksheet C, 7 Worksheet A, 20 Worksheet B).
