# ALTAIR — Stabilisation TODO

Goal: fix the current system as a whole before adding new features.
Items are in priority order. Work top to bottom.

---

## 1. Make `make frontend` work out of the box  ← start here

**Why first:** it blocks everything else. Nobody can run or check the UI
without a manual workaround, and every later task needs a working dev loop.

**Problem:** `next dev` (webpack) fails because the repo path contains a `!`
(`.../!Aila/...`). Next's webpack config schema treats `!` as loader syntax.
Turbopack (`--turbo`) works.

- [x] Change the `dev` script in [frontend/package.json](frontend/package.json) to `next dev --turbopack -p 3000`
- [x] Check that `next build` still works from this path. Webpack build fails here too, so added `npm run build:turbo`; `build` stays on webpack for Docker (builds in `/app`)
- [x] Add a note to the README about the `!` limitation for anyone who needs webpack
- [x] **Done when:** a fresh `make frontend` serves every page (dashboard, projects, datasets, experiments, reports) with no manual steps. Verified: all static routes return 200

## 2. Add database migrations (Alembic) ✅

- [x] Add `alembic` to [backend/requirements.txt](backend/requirements.txt) (runtime, not dev: the API runs migrations at startup) and initialise it in `backend/`
- [x] Point `env.py` at the app's `Base.metadata` and engine (follows the Postgres → SQLite fallback)
- [x] Generate a baseline revision `0001` that matches the current schema. Verified: `alembic check` is clean and the SQLite DDL matches `create_all`'s, apart from constraint order
- [x] Replace `create_all` at startup with `alembic upgrade head`. Pre-Alembic databases are stamped at `0001`; partial schemas are refused with a clear error
- [x] Add `make migrate` and `make migration m="..."`. Copy `alembic.ini` and `migrations/` into the backend Docker image
- [x] Tests in [backend/tests/test_migrations.py](backend/tests/test_migrations.py): fresh DB, legacy adoption, partial-schema refusal, model drift
- [ ] Verify on PostgreSQL (`docker compose up`, including an existing pre-Alembic volume). Not done yet: Docker daemon was not running

## 3. Restore XGBoost on this host (libomp) ✅

- [x] `brew install libomp`. `import xgboost` (3.4.1) now works in `backend/.venv`
- [x] Document the macOS prerequisite in the README. `make install` now warns if XGBoost cannot load
- [x] Make the skip visible. The catalogue already reported XGBoost as "unavailable" with the load error and logged a warning. Pytest now runs with `-rs`, so skipped tests and their reasons always show in the summary
- [x] No test actually trained XGBoost before. Added real classifier/regressor training tests to [backend/tests/test_experiments.py](backend/tests/test_experiments.py), which skip with the load error if it is missing
- [x] **Done when:** verified. `make test` runs the XGBoost cases (72 passed), and a full demo pipeline run puts `xgboost_classifier` on the leaderboard (rank 4/6, ROC AUC 0.672)

## 4. End-to-end check on a real (non-synthetic) dataset ✅

Datasets: **UCI Bank Marketing** (41,188 rows; problems documented by its authors) and
**Titanic** (891 rows; real NaN missingness). Both ran upload → profile → agents → experiments → report
through the API.

| Known problem | Before | After |
|---|---|---|
| Titanic `Cabin` 77% missing (overall ratio only 8.1%) | not flagged | `high_missing_columns` + Skeptic `imputation_bias` (judged on worst column) |
| Titanic: missing `Cabin` predicts survival (30% vs 67%) | not flagged; signal erased by mode imputation | `informative_missingness`; pipeline keeps a `__missing__` level / missing indicator |
| Bank `"unknown"` in 5 columns | reported 0% missing | `disguised_missing` + Skeptic `placeholder_values` |
| Bank `pdays = 999` (96%) | treated as a magnitude | `sentinel_values` |
| Bank `duration` leak (AUC 0.80 → 0.95) | silent | named first in Skeptic `prediction_time_availability` (cannot be detected statistically, so it is asked) |
| Imbalance, duplicates, ID columns, target/task detection | correct | unchanged |

- [x] Pick 1–2 public datasets with known quirks
- [x] Run the full flow: upload → profile → experiment → report
- [x] Write down expected vs. actual findings for each heuristic (table above)
- [x] Fix the heuristic bugs found; add a CC BY 4.0 Bank Marketing sample as a regression fixture ([backend/tests/test_real_data.py](backend/tests/test_real_data.py)). 8 of its 9 tests fail on the old code
- [x] **Done when:** both datasets pass end to end and their known issues are flagged

Follow-ups (not fixed here, worth tracking):
- `Age`'s missingness on Titanic is mildly informative (Cramér's V ≈ 0.09), just under the 0.10 threshold
- ALTAIR flags placeholder codes but does not recode them; the user decides whether `"unknown"` is a category or a gap
- A `duration`-style leak still produces a PASS verdict with a high score; only a human can confirm when a value is known

## 5. Clear the Starlette `TestClient` deprecation warning ✅

- [x] Cause: Starlette 1.10's test client prefers `httpx2` and warns when it falls back to `httpx`. Added `httpx2` to [backend/requirements-dev.txt](backend/requirements-dev.txt) (test-only; the app's own LLM client keeps using `httpx`)
- [x] The blanket `ignore::DeprecationWarning` in [backend/pytest.ini](backend/pytest.ini) was hiding a second one in our code: FastAPI's deprecated `@app.on_event("startup")`. Moved startup to a `lifespan` handler in [backend/app/main.py](backend/app/main.py)
- [x] Replaced the blanket ignore: deprecation, pending-deprecation, future and Starlette deprecation warnings now fail the suite. Verified by uninstalling `httpx2`, which makes the suite stop with the warning as an error
- [x] Also fixed: the startup log printed the configured Postgres URL even after falling back to SQLite; it now prints the database actually in use
- [x] **Done when:** `make test` runs with no deprecation warnings (81 passed, 0 warnings)

## 6. Minimal authentication / authorisation

**Why last in this phase:** it matters most for any deployment beyond local
use, but it is new functionality. It relies on #2 (migrations), because it will
almost certainly change the `users` table (password hash, roles, etc.).

- [ ] Decide the approach: session cookie or JWT, and password hashing (argon2/bcrypt)
- [ ] Add a migration for any `users` columns that are needed
- [ ] Add login/logout endpoints and a `current_user` FastAPI dependency. Protect the existing routes
- [ ] Scope projects/datasets/experiments to their owner (basic authorisation)
- [ ] Frontend: login page, redirect for unauthenticated users, send credentials on API calls
- [ ] Tests for protected vs. unprotected access
- [ ] Update the README "not suitable for public deployment" note once this is done
- [ ] **Done when:** every API route except health/login needs auth, and users only see their own data

---

### Out of scope until the above is done
- New features and new pages
