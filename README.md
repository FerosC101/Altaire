# ALTAIR

**Autonomous Learning, Testing, and Adaptive Intelligence with Reflection**

> *A Self-Reflective Multi-Agent Framework for Autonomous Machine Learning Algorithm
> Selection and Adversarial Model Validation*

Upload a dataset. Autonomous agents analyze it, challenge possible approaches, test models,
and determine which algorithm and library best fit your data — then audit their own decision
against the evidence and revise it when the evidence does not support it.

---

## The system principle

ALTAIR is deliberately **not** this:

```
Dataset → LLM → "use Random Forest"
```

It is this:

```
Dataset
   ↓
Dataset Profile            deterministic measurement
   ↓
Multi-Agent Analysis       specialists reason over the profile
   ↓
Candidate Algorithms       scored by explicit rules
   ↓
Adversarial Verification   a skeptic tries to break the recommendation
   ↓
Empirical Experimentation  real training, real cross-validation, real metrics
   ↓
Self-Reflection            was the recommendation actually supported?
   ↓
Revision if necessary      back to multi-agent analysis
   ↓
Final Recommendation       evidence-based, with the trail attached
```

**The language model never sets a number and never picks the answer.** Profiling, training,
evaluation and the final scoring are deterministic Python. The LLM interprets and articulates
what was measured. With no LLM configured at all, ALTAIR runs end to end on its rule-based
engines and labels every agent output `deterministic`.

---

## Quick start

### Option A — Docker (Postgres included)

```bash
cp .env.example .env      # optional; defaults work
docker compose up --build
```

Create your account, then open <http://localhost:3000> and sign in:

```bash
docker compose exec backend python -m app.cli create-user --email you@example.com --name "Your Name"
```

### Option B — Local

On macOS, install the OpenMP runtime first. XGBoost needs it to load:

```bash
brew install libomp
```

Without it ALTAIR still runs, but XGBoost shows as unavailable in the algorithm catalogue, is
skipped in experiments, and its tests are reported as skipped.

```bash
make install          # backend venv + npm install
make backend          # FastAPI on :8000
make frontend         # Next.js on :3000  (second terminal)
make create-user email=you@example.com   # prompts for a password (12+ characters)
```

There is no public sign-up: an administrator creates every account. The first account becomes
an administrator and takes ownership of any projects created before sign-in existed.
`python -m app.cli set-password --email ...` (in `backend/`) resets a password and signs that
user out everywhere.

The dev server runs on Turbopack (`next dev --turbopack`). Webpack refuses to run from any
path that contains a `!` (it is reserved for loader syntax), so plain `next dev` and
`npm run build` fail if the repo lives under such a directory. From a path like that, use
`npm run build:turbo` for a local production build, or move the repo. Docker builds are
unaffected because they build in `/app`.

PostgreSQL is the production target. If it is unreachable, ALTAIR falls back to a local
SQLite file so the platform still boots — and says so in the UI and in `GET /api/system/status`.
Set `ALTAIR_DB_FALLBACK_SQLITE=false` to make an unreachable database a hard failure.

Click **View Example Project** on the landing page to run the whole pipeline on a synthetic
churn dataset. The data is synthetic; the profiling, agents and model training are real.

---

## Configuring an LLM (optional)

ALTAIR is provider-agnostic — nothing is hard-coded. Set these and restart the API:

```bash
ALTAIR_LLM_PROVIDER=anthropic          # none | anthropic | openai | openai_compatible
ALTAIR_LLM_API_KEY=sk-ant-...          # never sent to the browser
ALTAIR_LLM_MODEL=claude-opus-5
# ALTAIR_LLM_BASE_URL=...              # required for openai_compatible
```

`openai_compatible` covers Azure OpenAI gateways, vLLM, Ollama's compatibility endpoint,
OpenRouter, Together and similar. Adding a provider means adding one adapter class in
`backend/app/llm/provider.py`.

### OpenRouter

```bash
ALTAIR_LLM_PROVIDER=openai_compatible
ALTAIR_LLM_BASE_URL=https://openrouter.ai/api      # no trailing /v1
ALTAIR_LLM_API_KEY=sk-or-v1-...
ALTAIR_LLM_MODEL=nex-agi/nex-n2.5-mini:free
ALTAIR_LLM_MAX_TOKENS=3000
ALTAIR_LLM_EXTRA_BODY={"reasoning": {"enabled": false}}
```

**Reasoning models need that last line.** Left alone, a reasoning model spends its entire
token budget on chain-of-thought and returns *empty* content — ALTAIR then correctly falls
back to deterministic reasoning, so the platform still works but the LLM contributes nothing.
Measured on `nex-agi/nex-n2.5-mini:free`: 0/3 usable responses with reasoning on at a
1200-token budget, 3/3 with it disabled. Raising `ALTAIR_LLM_MAX_TOKENS` to 3000 also fixes
it (3/3) at the cost of latency.

`ALTAIR_LLM_EXTRA_BODY` is a generic escape hatch: any JSON object in it is merged into the
request body, so gateway-specific options never have to leak into ALTAIR's code. Fields
ALTAIR controls (`model`, `messages`, `system`) cannot be overridden.

An OpenRouter free-tier key can only reach `:free` models. Of those tested,
`nex-agi/nex-n2.5-mini:free` (~3s) and `liquid/lfm-2.5-2.6b:free` (~2.5s) reliably returned
strict JSON; `openrouter/free` worked but took ~38s per call.

**What changes when an LLM is present:** agents gain narrative interpretation, additional
adversarial challenges, and richer per-candidate commentary. **What does not change:** every
measurement, every metric, the candidate suitability scores, and the final recommendation
arithmetic. An LLM-generated adversarial challenge is recorded but is never *blocking* —
only deterministic checks can reject a recommendation.

---

## The agents

| Agent | Responsibility |
|---|---|
| **Dataset Analyst** | Interprets the Dataset Profile: scale, composition, quality risks, relevant features |
| **Task Classifier** | Binary / multiclass / regression, with a confidence and the reason |
| **Algorithm Selection** | Scores every catalogue algorithm against the profile; shortlists a diverse set |
| **Research Agent** | Strengths, weaknesses, data requirements, preprocessing, compute, and the right library |
| **Adversarial / Skeptic** | Attacks the recommendation across ten challenge categories; returns **PASS** or **REJECT** |
| **Experiment Agent** | Preprocessing, splitting, cross-validation, training, evaluation, metric recording |
| **Self-Reflection** | Audits the decision against the evidence; revises and re-enters analysis when unsupported |

### What the Skeptic actually checks

Evidence basis · simpler-model sufficiency · sample size vs. model capacity · dimensionality ·
scale ceilings · class imbalance and rare classes · target leakage · whether the strongest
predictors exist at prediction time · imputation bias (judged on the worst column, not the
table average) · missingness that predicts the target · placeholder codes (`"unknown"`, `999`) ·
encoding explosion · duplicate rows straddling the split · target and task certainty ·
post-experiment plausibility, ranking stability, and comparison completeness.

Each challenge is recorded as **Challenge / Risk / Severity / Evidence / Recommendation**.
The Skeptic is never allowed to return an empty challenge list — if it finds nothing, it says
so explicitly and records what it checked.

---

## Research decisions worth knowing about

These are choices that affect whether the output is trustworthy, not implementation details.

**Selection uses cross-validated scores, not the held-out split.** Ranking on a single test
split is how model comparisons become irreproducible. ALTAIR ranks on the cross-validated
mean and reports the untouched held-out score as independent confirmation. When the two
disagree about the winner, that disagreement is surfaced in the UI and recorded as a
limitation.

**Accuracy is not the default metric.** The selection metric is chosen from the data:
PR-AUC for severe binary imbalance, ROC-AUC for binary, macro-F1 for multiclass, MAE for
heavy-tailed regression targets, R² otherwise — and the reason is shown next to it.

**A near-unique column is not automatically an identifier.** Every continuous target
(a price, a duration, a measurement) has near-unique values. Excluding those as "ID-like"
silently destroys the problem, so the identifier test requires a name signal, a near-unique
*categorical*, or a near-consecutive integer run.

**Preprocessing is fitted inside each model's pipeline**, on training folds only. No
test-set statistic ever reaches a model.

**Missing values stay visible.** A missing categorical becomes an explicit `__missing__` level
rather than the column's most common value. Median imputation for numeric columns adds a
missing-indicator feature, so missingness that depends on the outcome is kept, not erased.

**Some leakage cannot be detected statistically.** A feature recorded after the outcome (the
classic case is call `duration` in UCI Bank Marketing, which lifts ROC AUC from about 0.80 to
0.95) is often only moderately associated with the target, about as strongly as honest
predictors. ALTAIR flags near-perfect associations automatically. For everything else, the
Skeptic names the strongest predictors and asks for confirmation that they are available at
prediction time.

**Confidence is arithmetic, not opinion.** The final number is a weighted combination of
dataset fit (20%), agent reasoning (10%), adversarial verification (15%), measured
performance (40%) and self-reflection (15%). Before experiments only the first three exist
and the weights are renormalised — which is exactly why that result is labelled *initial*
and carries lower confidence. A candidate that was never measured cannot win.

**The self-reflective loop terminates.** A revision that points back at an already-measured
candidate is not new information, so it converges instead of oscillating.

---

## Architecture

```
backend/app/
  core/          deterministic engines — no LLM reaches these
    dataset_io.py    untrusted-CSV ingestion, validation, sanitisation
    profiling.py     the Dataset Profile: types, missingness, cardinality,
                     correlation, outliers, leakage, class balance, task detection
    algorithms.py    algorithm + library catalogue and the suitability scorer
    experiments.py   pipelines, splits, cross-validation, metrics
    scoring.py       the five-component recommendation fusion
  agents/        one module per specialist + the orchestrator and its loop
  mcp/           MCP-compatible tool layer (registry + 4 tool modules)
  llm/           provider-agnostic client (anthropic / openai / openai_compatible / none)
  services/      datasets, experiments, pipeline driver, report generation
  api/           REST routers
  models.py      PostgreSQL schema — the full decision trail is persisted
frontend/
  app/           Next.js App Router: landing, dashboard, project workspace
  src/components charts, timeline, agent activity, experiment view, UI primitives
```

### MCP tool layer

Agents never touch pandas or scikit-learn directly. They call named tools through a registry
that records every call, its arguments, duration and outcome, and attaches them to the agent
run. The registry emits MCP-shaped descriptors (`name`, `description`, `inputSchema`), so the
same tools can be served over an MCP transport without rewriting a handler.

| Category | Tools |
|---|---|
| Dataset | `inspect_dataset` `profile_dataset` `analyze_features` `detect_target` |
| ML | `train_model` `evaluate_model` `compare_models` `cross_validate` |
| Research | `search_algorithm` `retrieve_documentation` `compare_algorithms` |
| Experiment | `create_experiment` `run_experiment` `track_experiment` |

Research tools read from ALTAIR's own versioned algorithm catalogue rather than browsing the
web, so every claim in a report is reproducible and attributable.

---

## API

```
POST   /api/projects                        GET /api/projects
GET    /api/projects/{id}                   DELETE /api/projects/{id}
GET    /api/projects/{id}/history           full decision trail

POST   /api/datasets/upload                 GET /api/datasets
GET    /api/datasets/{id}/profile           GET /api/datasets/{id}/preview
PATCH  /api/datasets/{id}/target            override the detected target

POST   /api/analysis/{project_id}/start     GET /api/analysis/{project_id}
POST   /api/agents/{project_id}/run         GET /api/agents/{project_id}/activity

POST   /api/experiments                     GET /api/experiments
GET    /api/experiments/{id}                GET /api/experiments/{id}/results
POST   /api/experiments/{id}/run

GET    /api/projects/{id}/recommendation
GET    /api/projects/{id}/report

GET    /api/system/status                   redacted config, library availability
GET    /api/system/tools                    MCP tool catalogue
GET    /api/system/algorithms               what ALTAIR can actually run
POST   /api/demo                            create and run the example project
```

Interactive docs at <http://localhost:8000/api/docs>.

Profiling, the agent pipeline and model training all run off the request thread. Errors carry
a machine `code`, a plain-language `message` and a `remedy` — a generic 500 is a bug, not a
fallback.

---

## Database

Twelve tables record the whole process, not just the answer: `users`, `projects`, `datasets`,
`dataset_profiles`, `agents`, `agent_runs`, `recommendations`, `experiments`,
`experiment_models`, `experiment_metrics`, `reflection_runs`, `reports`.

Structured payloads use `JSONB` on PostgreSQL and `JSON` elsewhere. Recommendations are keyed
by `(project, iteration, stage)` so the initial and final decisions of every iteration survive
independently, and superseded ones are marked rather than deleted.

### Migrations

The schema is managed with Alembic (`backend/migrations/`). The API applies pending migrations
on startup, so `make backend` and `docker compose up` keep the database current on their own.
Migrations run against the same engine as the API, PostgreSQL fallback to SQLite included.

```bash
make migrate                          # apply pending migrations by hand
make migration m="add user roles"     # autogenerate a revision from model changes
```

Review every autogenerated revision before committing it. `tests/test_migrations.py` fails if
the models and the migration history drift apart.

Databases created before migrations existed (by `metadata.create_all`) are recognised on
startup and stamped at the baseline revision `0001`, with no data touched. Later migrations
then apply to them normally.

---

## Security

- Every API route requires a signed-in user except `POST /api/auth/login`, `POST /api/auth/logout`
  and `GET /api/system/health`. A test walks the OpenAPI schema and fails if any other route
  answers without a session.
- Sessions are an HttpOnly, SameSite=Lax cookie holding a random 256-bit token. Only its
  SHA-256 is stored, so a leaked database cannot be replayed as cookies. Sessions last 7 days
  (`ALTAIR_SESSION_TTL_HOURS`) and logout ends them on the server. Set
  `ALTAIR_SESSION_COOKIE_SECURE=true` whenever ALTAIR is served over HTTPS.
- Passwords are hashed with scrypt (standard library). A failed sign-in gives the same answer and
  takes the same time whether or not the account exists.
- Users only see their own projects and everything under them. Another user's record answers
  404, exactly like a missing one, so ids cannot be probed.
- Uploads are treated as hostile input: extension and MIME allow-list, size capped before
  parsing, executable and deserialisable formats (`.py`, `.sh`, `.pkl`, `.joblib`, `.npy`, …)
  refused outright.
- Files are stored content-addressed; the client-supplied filename never reaches the filesystem.
- No uploaded content is ever executed, `eval`'d or unpickled. Estimator import paths come from
  ALTAIR's own catalogue, never from user input or model output.
- Values echoed back to clients are neutralised against spreadsheet formula injection.
- API keys live in server-side environment variables. `GET /api/system/status` returns the
  provider and model name only — the test suite asserts the key never appears in a response.

---

## Tests

```bash
make test          # 100 tests
```

Covering: profiling and target/task detection (including the continuous-target-as-identifier
trap), metric selection rules, leakage-safe preparation, real training and reproducibility,
candidate scoring, the Skeptic's structure and blocking behaviour, self-reflection convergence,
the five-component fusion, upload security, the provider-agnostic LLM layer, database
migrations (fresh, pre-Alembic and drift), profiling heuristics on a real dataset with
documented problems (UCI Bank Marketing sample), and a full
API workflow test that walks all fourteen success criteria end to end.

---

## What is not built

Stated plainly rather than stubbed behind a UI:

- **No hyperparameter search.** Models are compared at library defaults with a fixed seed, so
  the ranking reflects out-of-the-box behaviour, not tuned potential. This is disclosed in
  every report's Limitations section.
- **Minimal authentication only.** Sign-in, sessions and per-user ownership exist. There is
  no sign-in rate limiting or lockout, no password reset by email, no roles beyond the admin
  flag, and no sharing between users. Put it behind HTTPS and a rate-limiting proxy before
  exposing it beyond a trusted network.
- **Supervised tabular only.** Classification and regression. Time series, clustering, ranking,
  text and image tasks are detected and refused with an explanation rather than mishandled.
- **MLflow is optional and off by default.** ALTAIR's own database is always the system of
  record; setting `ALTAIR_MLFLOW_TRACKING_URI` adds MLflow as a second sink.
- **Deep learning libraries are not in the catalogue.** Adding one means adding entries to
  `core/algorithms.py` plus an availability probe — nothing else changes.

---

## Adding an ML library

1. Add a `LibrarySpec` to `LIBRARIES` in `backend/app/core/algorithms.py`.
2. Add `AlgorithmSpec` entries with the capability profile the scorer and Research Agent read.
3. That is all. Availability is probed by real import, candidates are generated automatically,
   and if the library is missing its algorithms are reported as unavailable and skipped —
   never silently scored from assumption.
