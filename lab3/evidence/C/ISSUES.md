# Worksheet C — Issues encountered during clean installation

1. **Docker was not installed on the test machine.** `docker`, `podman` and `colima` were all
   absent. Resolved by installing Docker Desktop (`brew install --cask docker`); the Homebrew
   cask install itself failed partway through (`sudo: a password is required` when linking
   `docker-credential-desktop`, since no interactive TTY was available to the harness), so the
   user completed the install manually (entered their password, launched Docker Desktop).
   Verified afterwards: `docker --version` → `Docker version 29.9.3, build 5457199`;
   `docker compose version` → `Docker Compose version v5.7.0`.
2. **Ports 3000 and 8000 were already bound** by the user's own pre-existing local ALTAIR dev
   session (a `uvicorn app.main:app` process on :8000 and a Next.js dev server on :3000, started
   outside Docker via the README's "Option B — Local" path). Resolved with the user's explicit
   approval: both processes were stopped before bringing up the isolated `altair-lab3` Compose
   project, freeing 3000/8000/5432/8089 for this verification run.
3. **A shell scripting mistake while running Worksheet C, not an ALTAIR defect**: the first
   attempt at C-04 used `DC="docker compose -p altair-lab3 -f ..."` followed by `$DC up -d
   --build`. zsh does not word-split unquoted variables the way bash does, so the whole string
   was passed as a single (nonexistent) command name, and `docker compose ... ps` immediately
   afterward showed no containers. Fixed by writing the full command out directly (and, for
   later steps, using a zsh array: `DC=(docker compose -p altair-lab3 -f docker-compose.yml -f
   lab3/docker-compose.lab3.yml)` then `"${DC[@]}" ...`).

4. **A bug in `lab3/run_tests.py`, not an ALTAIR defect**: `tc04()` built its `Recorder` with the
   fixed id `"TC-04"` regardless of `variant`, so the first attempt at the optional `TC-04-SLOW`
   variant wrote into `lab3/evidence/TC-04/` and overwrote one in-progress evidence file from the
   `TC-04` (unreachable-port) run (`07_get_profile.json`, an intermediate profiling-status poll —
   not one of the files RESULTS.md's TC-04 section relies on; `duration.json`,
   `reasoning_sources.json`, `status_timeline.json`, `analysis_final.json` and the backend-log
   card were all written later in that run and were untouched). Caught mid-run by inspecting the
   evidence directory; the slow-variant run was killed, the stray/overwritten files were removed,
   `tc04()` was fixed to use a variant-specific Recorder id (`TC-04-SLOW`), and the variant was
   re-run cleanly into its own `lab3/evidence/TC-04-SLOW/` directory.

5. **Same `run_tests.py` Recorder-naming bug as #4, lower severity**: `tc07()` also builds its
   `Recorder` with the fixed id `"TC-07"` regardless of variant, so running `TC-07-REGRESSION`
   after `TC-07` (classification) overwrote a handful of generically-named raw-capture files in
   `lab3/evidence/TC-07/` (`01_post_projects.json`, one `post_upload.json`, one `get_profile.json`)
   with the regression run's versions of the same low-value, redundant request/response dumps.
   Every file RESULTS.md actually cites — the `classification_*` and `regression_*` prefixed
   summaries (leakage risks, iteration SQL, recommendation) — is distinctly named per variant and
   was unaffected, so the existing evidence was kept as-is rather than re-run. `tc07()` was
   patched the same way as `tc04()` (variant-specific Recorder id) so a future run of either
   variant writes to its own directory.

6. **A harness typo, not an ALTAIR defect**: the first TC-10 SQL check queried
   `agent_key = 'dataset_analyst_agent'`, which doesn't exist — `DatasetAnalystAgent.key` is
   `"dataset_analyst"` (no `_agent` suffix; unlike `research_agent`/`skeptic_agent`/
   `experiment_agent`/`reflection_agent`, which do carry it). That produced a meaningless
   `count = 0`. Caught immediately, the query was corrected to `agent_key = 'dataset_analyst'`
   (confirming exactly one row) and the evidence file was overwritten with the correct result
   before anything was recorded in RESULTS.md.

No other errors were encountered bringing up the `altair-lab3` stack: `docker compose ... up -d
--build` completed on the first properly-invoked attempt, all four services (`db`, `backend`,
`frontend`, `mock-llm`) reported `Up`, `db` reported `(healthy)`, and `GET /api/system/status`
returned `200` with `database.engine = "postgresql"` and `database.using_fallback = false` on
the first try — no fallback was needed.
