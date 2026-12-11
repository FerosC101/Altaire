<p align="center">
  <img src="docs/assets/altair-banner.png" alt="ALTAIR: Autonomous Learning, Testing, and Adaptive Intelligence with Reflection" width="100%">
</p>

<p align="center">
  <em>A self-reflective multi-agent framework for autonomous machine-learning algorithm selection and adversarial model validation.</em>
</p>

<p align="center">
  <a href="docs/ALTAIR_Technical_Report.pdf">Technical report (PDF)</a> ·
  <a href="#13-installation-and-setup">Installation</a> ·
  <a href="#6-software-engineering-principles-and-their-application-in-altair">Engineering principles</a> ·
  <a href="#18-development-team-and-contributions">Team</a>
</p>

---

## Contents

2. [Project overview](#2-project-overview)
3. [Core features](#3-core-features)
4. [System workflow](#4-system-workflow)
5. [Software architecture](#5-software-architecture)
6. [Software engineering principles and their application in ALTAIR](#6-software-engineering-principles-and-their-application-in-altair)
7. [Multi-agent architecture](#7-multi-agent-architecture)
8. [Adversarial verification and self-reflection](#8-adversarial-verification-and-self-reflection)
9. [Machine learning and recommendation methodology](#9-machine-learning-and-recommendation-methodology)
10. [Technology stack](#10-technology-stack)
11. [Database design](#11-database-design)
12. [API documentation](#12-api-documentation)
13. [Installation and setup](#13-installation-and-setup)
14. [Configuration](#14-configuration)
15. [Testing and quality assurance](#15-testing-and-quality-assurance)
16. [Security considerations](#16-security-considerations)
17. [Limitations and future improvements](#17-limitations-and-future-improvements)
18. [Development team and contributions](#18-development-team-and-contributions)
19. [License and acknowledgments](#19-license-and-acknowledgments)

---

## 2. Project overview

**ALTAIR (Autonomous Learning, Testing, and Adaptive Intelligence with Reflection)** is a web platform that takes a tabular dataset and decides which machine-learning algorithm, and which library implementation, best fits it. It does not stop at a suggestion. It measures the data, argues about the options, trains the candidates, and then checks whether its own first answer survived contact with the evidence. When it did not, ALTAIR revises the answer and records why.

### The problem

Choosing a model for a new dataset is usually a mix of habit and trial and error. Asking a large language model (LLM) for advice is quicker, but an LLM's recommendation is a prediction about a dataset it has never measured. It cannot know that one column is 77% missing, that the minority class is 3% of the rows, or that a feature leaks the target, unless something measures those facts first. It also cannot tell whether its pick actually wins on held-out data. A recommendation that is never tested is an opinion.

### ALTAIR's approach

ALTAIR treats algorithm selection as a small, auditable research process:

```
Dataset → deterministic profile → specialist agents → rule-scored candidates
        → adversarial verification → real experiments → self-reflection
        → revision if the evidence disagrees → final recommendation with its evidence trail
```

The defining principle is a strict division of labour. **Deterministic Python engines do every measurement and every calculation**: dataset profiling, algorithm suitability scoring, model training, cross-validation, evaluation and the final confidence arithmetic. **An LLM, when one is configured, only interprets and articulates** what those engines measured. It never sets a number, never picks the winner, and an LLM-generated objection can never block a recommendation on its own. With no LLM configured at all, ALTAIR runs end to end on its rule-based engines and labels every agent output `deterministic`.

### Intended users

- **Data-science students and instructors**, who can see each step of a model-selection argument, from data quality to the metric choice, rather than only the final answer.
- **Researchers and analysts** starting a supervised tabular problem who want a defensible, reproducible baseline comparison with the reasoning attached.
- **Reviewers and evaluators** who need to audit why a model was chosen. Every agent run, tool call, challenge, metric and revision is persisted and shown in the interface and the generated report.

ALTAIR currently supports **supervised tabular learning only**: binary classification, multiclass classification and regression on CSV or TSV files.

---

## 3. Core features

| Feature | What it actually does | Where |
|---|---|---|
| Dataset ingestion | Accepts `.csv` and `.tsv` uploads, validates extension, MIME type and size before parsing, sniffs the delimiter, refuses executable and serialised formats, and stores files content-addressed by SHA-256 | `backend/app/core/dataset_io.py`, `backend/app/api/datasets.py` |
| Dataset profiling | Classifies every column (numeric, categorical, datetime, text, identifier), measures missingness, cardinality, outliers, duplicates, correlations and feature–target association, and flags data-quality risks | `backend/app/core/profiling.py` |
| Target and task detection | Scores columns as likely targets from name and distribution signals (overridable by the user), then classifies the task with an explicit confidence and reason | `profiling.detect_target`, `profiling.detect_task` |
| Multi-agent analysis | Seven specialist agents run in a fixed order under an orchestrator; each run is persisted live so the interface shows progress | `backend/app/agents/` |
| Algorithm and library selection | Scores 19 catalogue algorithms from scikit-learn and XGBoost against the profile with explicit rules and shortlists a diverse set of up to six | `backend/app/core/algorithms.py` |
| Adversarial verification | The Skeptic Agent attacks the issued recommendation with deterministic checks and returns PASS or REJECT; a REJECT sends the pipeline back to candidate selection | `backend/app/agents/skeptic.py` |
| Automated experimentation | Builds a leakage-safe preprocessing pipeline per model, holds out a 20% test split, runs stratified or plain k-fold cross-validation (default 5 folds, seed 42) and records every metric | `backend/app/core/experiments.py` |
| Metric selection | Chooses the selection metric from the data (PR-AUC, ROC-AUC, macro-F1, MAE or R²) and records the reason | `experiments.select_primary_metric` |
| Self-reflection | Compares the pre-experiment recommendation with measured results, names the failure mode when it was unsupported, revises the ranking and can trigger another iteration | `backend/app/agents/reflection.py` |
| Confidence scoring | Fuses five recorded components (dataset fit, agent reasoning, adversarial result, measured performance, reflection) with fixed weights | `backend/app/core/scoring.py` |
| LLM provider configurability | One client with adapters for Anthropic, OpenAI and any OpenAI-compatible endpoint, selected by environment variables | `backend/app/llm/provider.py` |
| Deterministic fallback | No provider, a missing key, a timeout, an HTTP error or unusable JSON all leave the agent's deterministic result in place | `backend/app/agents/base.py` (`augment`) |
| Experiment history and reports | Every experiment, model, metric, recommendation and reflection is stored; a report of up to 12 sections is generated from those records when a run completes | `backend/app/services/reports.py` |
| Authentication and project management | Administrator-created accounts, scrypt password hashing, HttpOnly session cookies, and per-user project isolation | `backend/app/auth.py`, `backend/app/api/deps.py` |

---

## 4. System workflow

1. **Ingestion and validation.** `POST /api/datasets/upload` checks the extension against an allow-list (`.csv`, `.tsv`), rejects blocked types such as `.py`, `.pkl` and `.joblib` outright, checks the declared MIME type and enforces `ALTAIR_MAX_UPLOAD_MB` before parsing. The bytes are stored under their SHA-256 hash, and the first 1,000 rows are parsed synchronously so a malformed file fails immediately with a specific error.
2. **Profiling.** A background thread builds the Dataset Profile and stores it in `dataset_profiles`. Files longer than `ALTAIR_PROFILING_SAMPLE_ROWS` (default 200,000) are read only up to that many rows, taken from the top of the file and flagged as truncated.
3. **Multi-agent analysis.** `POST /api/analysis/{project_id}/start` returns `202 Accepted` and starts the `AgentOrchestrator` in a background thread. The Dataset Analyst and Task Classifier run once; an unsupported task stops the run with a stated reason.
4. **Candidate generation and selection.** The Algorithm Selection Agent scores every available algorithm for the task and shortlists up to six, at most two per family, always including an interpretable linear baseline. The Research Agent attaches strengths, weaknesses, preprocessing needs and the library rationale from the catalogue. `scoring.build_recommendation` then issues an *initial* recommendation from three components.
5. **Adversarial verification.** The Skeptic Agent challenges that recommendation. Any blocking challenge produces `REJECT`; if iterations remain, the rejected algorithm is demoted and the pipeline returns to step 4.
6. **Empirical experimentation.** The Experiment Agent trains every shortlisted candidate under identical preprocessing, split and seed.
7. **Performance evaluation.** Candidates are ranked on the cross-validated mean of the selection metric; the untouched held-out score is reported as independent confirmation.
8. **Self-reflection and evidence auditing.** The Self-Reflection Agent asks whether the initial recommendation was supported by the measurements.
9. **Revision.** If it was not, and the better candidate has not already been carried into an experiment, a revision directive is recorded and the pipeline returns to step 4 with that feedback. The loop is bounded by `ALTAIR_MAX_REFLECTION_ITERATIONS` (default 3).
10. **Final recommendation and report.** A *final* recommendation is computed from all five components and the report is generated from the stored records.

```mermaid
flowchart TD
    U["CSV upload"] --> V{"Validate upload"}
    V -- "rejected" --> E["Error response<br/>extension, MIME, size or parse failure"]
    V -- "accepted" --> P["Deterministic profiling<br/>core/profiling.py"]
    P --> DA["Dataset Analyst"]
    DA --> TC["Task Classifier"]
    TC -- "unsupported task" --> X["Project marked failed<br/>with the reason"]
    TC -- "binary, multiclass or regression" --> AS["Algorithm Selection<br/>rule-based suitability scores"]
    AS --> RA["Research Agent<br/>catalogue analysis and library choice"]
    RA --> IR["Initial recommendation<br/>3-component fusion"]
    IR --> SK{"Skeptic verdict"}
    SK -- "REJECT and iterations remain" --> AS
    SK -- "PASS, or REJECT on the last iteration" --> EX["Experiment Agent<br/>pipelines, stratified k-fold CV, held-out split"]
    EX -- "no model could be measured" --> UF["Project marked failed<br/>recommendation unvalidated"]
    EX --> RF{"Self-Reflection<br/>was the recommendation supported?"}
    RF -- "revise to an untried candidate and iterations remain" --> AS
    RF -- "validated, converged or budget exhausted" --> FR["Final recommendation<br/>5-component fusion"]
    FR --> RP["Report generated from persisted records"]
```

Every decision point in the diagram is deterministic: the Skeptic's verdict comes from rule-based checks, and the loop conditions are evaluated by the orchestrator, not by a model.

---

## 5. Software architecture

```mermaid
flowchart TB
    subgraph Client
        B["Browser"]
    end
    subgraph Frontend["Next.js 15 frontend"]
        UI["App Router pages<br/>dashboard, project workspace"]
        AC["src/lib/api.ts<br/>fetch with session cookie"]
    end
    subgraph Backend["FastAPI backend"]
        R["API routers<br/>app/api"]
        AU["Authentication<br/>app/auth.py"]
        S["Services<br/>datasets, pipeline, experiments, reports"]
        O["AgentOrchestrator<br/>self-reflective loop"]
        AG["Seven specialist agents<br/>app/agents"]
        T["MCP-compatible tool registry<br/>14 tools, app/mcp"]
        C["Deterministic engines<br/>dataset_io, profiling, algorithms, experiments"]
        SC["Recommendation fusion<br/>core/scoring.py"]
        L["LLMClient and adapters<br/>app/llm/provider.py"]
    end
    DB[("PostgreSQL 16<br/>SQLite fallback")]
    FS[("Content-addressed<br/>CSV storage")]
    LLM["Anthropic, OpenAI or<br/>OpenAI-compatible endpoint"]
    ML[("MLflow, optional")]
    B --> UI --> AC -->|"JSON over HTTP"| R
    R --> AU
    R --> S
    S -->|"background thread"| O
    O --> AG
    AG -->|"registry.call"| T
    T --> C
    O --> SC
    AG -.->|"optional interpretation"| L -.-> LLM
    S --> DB
    O --> DB
    C --> FS
    S -.-> ML
```

| Component | Responsibility |
|---|---|
| **Next.js frontend** (`frontend/`) | Landing page, sign-in, dashboard, and the project workspace (Overview, Dataset, Analysis, Agents, Challenge, Experiments, Recommendation, Report). It polls the API while a run is active and redirects to sign-in on `401`. |
| **FastAPI backend** (`backend/app/main.py`) | Applies migrations and seeds the agent registry at startup, mounts the routers under `/api`, enforces authentication on every router except sign-in and the health probe, and converts domain errors into `{code, message, remedy, details}` responses. |
| **Agent orchestration** (`agents/orchestrator.py`) | Runs the agents in order, persists each `AgentRun` as it starts and finishes, records recommendations and reflections, and implements the bounded revision loop. |
| **Specialist agents** (`agents/*.py`) | Seven classes sharing `BaseAgent`. Each produces a summary, rationale, evidence, findings and a structured output. |
| **Deterministic engines** (`core/`) | `dataset_io` (untrusted-file ingestion), `profiling` (the Dataset Profile), `algorithms` (catalogue and suitability scorer), `experiments` (pipelines, CV, metrics) and `scoring` (recommendation fusion). No LLM reaches these modules. |
| **MCP-compatible tool registry** (`mcp/`) | Fourteen named tools in four categories. Every call is timed and recorded on the agent run. Descriptors use the MCP `tools/list` shape (`name`, `description`, `inputSchema`). |
| **LLM provider abstraction** (`llm/provider.py`) | `LLMClient` with Anthropic, OpenAI and OpenAI-compatible adapters, retries with backoff for retryable statuses, and JSON extraction with required-key validation. |
| **Services** (`services/`) | Dataset storage and profiling jobs, the pipeline driver with an in-process duplicate-run guard, the experiment runner, and report generation. |
| **PostgreSQL** | The primary database (PostgreSQL 16 in Docker Compose). Structured payloads use `JSONB`. |
| **SQLite fallback** | If PostgreSQL is unreachable at startup and `ALTAIR_DB_FALLBACK_SQLITE=true`, the API uses a local SQLite file and reports it in `GET /api/system/status` and in a banner in the interface. |
| **Docker Compose** | Three services: `db` (postgres:16-alpine with a health check), `backend` (python:3.12-slim with `libgomp1` for XGBoost) and `frontend` (node:22-alpine, multi-stage build). |

### Repository layout

```
backend/
  app/
    main.py            FastAPI app, lifespan (migrations + agent seeding), error handlers, router wiring
    config.py          pydantic-settings; every ALTAIR_* environment variable
    db.py              engine creation, PostgreSQL → SQLite fallback, Alembic-driven init_db
    models.py          SQLAlchemy models: 13 tables
    auth.py            scrypt hashing, sessions, current_user dependency
    cli.py             create-user and set-password commands
    errors.py          AltairError hierarchy (code, message, remedy, HTTP status)
    api/               routers: auth, projects, datasets, analysis, experiments, recommendations, system, demo
    agents/            BaseAgent, seven specialist agents, AgentOrchestrator
    core/              dataset_io, profiling, algorithms, experiments, scoring
    mcp/               ToolRegistry and the dataset, ml, research and experiment tool modules
    llm/               provider-agnostic LLM client
    services/          datasets, pipeline, experiments, reports
    tracking/          optional MLflow sink
  migrations/          Alembic environment and revisions 0001 (baseline) and 0002 (auth)
  tests/               pytest suite (100 tests) and a real-data fixture
frontend/
  app/                 Next.js App Router pages, including /login and the (app) route group
  src/components/      Shell, StepTracker, Timeline, ExperimentView, charts, UI primitives
  src/lib/             typed API client, polling hook, formatting helpers
lab3/                  CS 413 Laboratory Activity 3: test plan, results, evidence and screenshots
docs/                  this documentation: technical report, banner, diagrams, screenshots
```

### The interface

<p align="center">
  <img src="docs/assets/screenshots/recommendation.png" alt="Recommendation page showing the final model, its confidence breakdown and the model comparison" width="100%">
</p>

<table>
<tr>
<td width="50%"><img src="docs/assets/screenshots/agent-activity.png" alt="Agent Activity view listing each agent run"></td>
<td width="50%"><img src="docs/assets/screenshots/adversarial-challenge.png" alt="Challenge stage showing the Skeptic's findings"></td>
</tr>
<tr>
<td><img src="docs/assets/screenshots/dataset-profile.png" alt="Dataset profile with quality findings"></td>
<td><img src="docs/assets/screenshots/report.png" alt="Generated research report"></td>
</tr>
</table>

<sub>Captured from a local run of the built-in example project (synthetic churn data, deterministic mode, SQLite fallback, which the yellow banner reports). Fonts fell back to system fonts because Google Fonts was unreachable from the capture environment.</sub>

---

## 6. Software Engineering Principles and Their Application in ALTAIR

This section describes how each principle shows up in the code, and where the implementation falls short of it.

### A. Separation of concerns

**Principle.** Each part of a system should deal with one kind of problem, so changes in one area do not ripple into others.

**How ALTAIR applies it.** The concerns map onto distinct directories:

| Concern | Module(s) |
|---|---|
| Presentation | `frontend/app`, `frontend/src/components` |
| API handling (HTTP, validation, ownership) | `backend/app/api/*.py`, `backend/app/api/deps.py` |
| Business workflow | `backend/app/services/*.py` |
| Agent reasoning | `backend/app/agents/*.py` |
| Deterministic ML computation | `backend/app/core/*.py` |
| Persistence | `backend/app/models.py`, `backend/app/db.py`, `backend/migrations/` |
| LLM communication | `backend/app/llm/provider.py` |

**Concrete example.** The recommendation's confidence is computed only in `core/scoring.py`. Agents supply inputs (suitability, research assessments, challenges, measurements, reflection verdict), but none of them calculates the final number, and the LLM layer cannot reach it.

**Why it matters.** The most important claim ALTAIR makes, that "the LLM never sets a number", is enforced by module boundaries rather than by convention.

**Limitation.** The boundary between agents and engines is not absolute. The Algorithm Selection, Research and Skeptic agents import `core/algorithms.py` directly to read the catalogue and call `score_algorithm`, rather than going through a tool.

### B. Modularity

**Principle.** A system built from independent modules with narrow interfaces is easier to maintain, test and extend.

**How ALTAIR applies it.** Each agent is a separate class in its own file. Tools live in four modules grouped by category. Each LLM provider is an adapter class. The services wrap persistence-facing work so that agents and tools do not import the database.

**Concrete example.** `mcp/experiment_tools.py` has no database import. Its handlers call service functions injected through `ToolContext.services`, which `services/pipeline.build_tool_context` supplies at run time.

**Why it matters.** The tool modules can be exercised in tests with stub services, and the experiment engine (`core/experiments.run_experiment`) can be tested on a plain DataFrame without a database.

### C. Abstraction

**Principle.** Hide implementation details behind a stable interface.

**How ALTAIR applies it.**
- **Shared agent interface.** `BaseAgent` defines `run`, `execute`, `call_tool` and `augment`. The orchestrator only ever calls `execute(ctx)` and receives an `AgentOutput`.
- **Orchestration contract.** `AgentContext` carries everything an agent may read: the profile, columns, the shared `state` dictionary, accumulated feedback and the optional LLM client.
- **LLM abstraction.** `LLMClient.complete(system, prompt)` hides the request format of each provider. `_Adapter.build_request` and `parse_response` are the only provider-specific code.
- **Database access.** SQLAlchemy models and the `get_db` and `session_scope` helpers hide the dialect, which is how the same code runs on PostgreSQL and SQLite. `JSONType` resolves to `JSONB` on PostgreSQL and `JSON` elsewhere.
- **Tool descriptors.** `Tool.descriptor()` exposes the MCP shape without exposing the handler.

**Why it matters.** The deterministic fallback is possible because agents depend on `augment()` returning "a dict or `None`", not on any specific provider.

### D. Single Responsibility Principle (SRP)

**Principle.** A module should have one reason to change.

**How ALTAIR applies it.** Representative examples:
- `core/dataset_io.py` only turns untrusted bytes into a DataFrame safely (validation, sanitisation, delimiter sniffing, formula neutralisation).
- `core/profiling.py` only measures the data and never trains a model.
- `core/experiments.py` only prepares data, builds pipelines, trains and evaluates.
- `core/scoring.py` only fuses components into a ranked recommendation.
- `SkepticAgent` only challenges; `SelfReflectionAgent` only audits against evidence.
- Each API router covers one resource (`projects`, `datasets`, `analysis`, `experiments`, `recommendations`, `system`, `auth`, `demo`).

**Limitation.** `core/profiling.py` (922 lines) and `core/experiments.py` (729 lines) are large. Profiling combines type inference, statistics, leakage heuristics and warning construction in one module, and would be easier to maintain split by concern.

### E. Open–Closed Principle (OCP)

**Principle.** Software should be open to extension but closed to modification.

**How ALTAIR applies it.** These extension points are genuinely supported:
- **New ML algorithms or libraries.** Add an `AlgorithmSpec` (and, for a new library, a `LibrarySpec`) to `core/algorithms.py`. Candidate generation, scoring, availability probing and the catalogue endpoint pick it up without changes elsewhere, and unavailable libraries are reported and skipped.
- **New tools.** Decorate a handler with `@registry.tool(...)`. It is then callable through `registry.call` and appears in `GET /api/system/tools`.
- **New LLM providers.** Subclass `_Adapter` and add it to the `_ADAPTERS` mapping in `llm/provider.py`.
- **New agents.** Subclass `BaseAgent`. The agent registry table is seeded from `AGENT_CLASSES` on startup.

**Limitation.** Adding an agent still requires editing the orchestrator, because the pipeline order and loop logic are written explicitly in `AgentOrchestrator.run`. A provider requires one dictionary entry and an algorithm requires catalogue metadata, so these are extensions with small, local edits rather than zero-modification plug-ins.

### F. Dependency inversion and loose coupling

**Principle.** High-level policy should depend on abstractions, not on concrete low-level details.

**How ALTAIR applies it.** Agents depend on the `LLMClient` interface (or `None`), never on a provider SDK; `get_llm()` constructs the concrete adapter from configuration. Agents call tools by name through the registry, and the registry depends on handler callables. Experiment tools depend on injected service callables rather than on the database. No vendor SDK is used: provider calls are plain HTTPS requests through `httpx`.

**Why it matters.** Switching from no LLM to Anthropic, OpenAI or OpenRouter is a configuration change with no code change.

### G. DRY (Don't Repeat Yourself)

**How ALTAIR applies it.**
- `BaseAgent.augment` implements the LLM call, JSON validation and fallback once for every agent. `SYSTEM_PREAMBLE` is the single instruction that forbids LLMs from inventing numbers.
- `BaseAgent.finding` and `evidence_item` give every agent the same output shape.
- `core/experiments.METRIC_DIRECTION` and `METRIC_LABELS` are the single source for metric semantics, used by scoring, reflection, the Skeptic and reports.
- `AltairError` and its subclasses produce one error format for the whole API.
- On the frontend, `src/lib/api.ts` is the only place that talks to the backend, and `useApi` provides polling for every page.

**Limitation.** `_issued_recommendation` is implemented twice, in `skeptic.py` and `reflection.py`.

### H. Testability and maintainability

**How ALTAIR applies it.** Deterministic engines take DataFrames and dictionaries and return plain data, so they are unit-testable without a server. The suite has 100 tests across eight files covering profiling, experiments, agents, scoring, migrations, the API workflow, authentication and security. `pytest.ini` turns deprecation and future warnings into errors, so dependency changes surface early. `tests/test_migrations.py` fails if the models and the migration history drift apart. `tests/test_auth.py` walks the OpenAPI schema and fails if any non-public route answers without a session.

**Limitation.** There are no automated frontend tests. Dependencies are lower-bounded only (`scikit-learn>=1.5`), so a new upstream release can fail the strict warning policy; see [section 15](#15-testing-and-quality-assurance).

### I. Security by design

**How ALTAIR applies it.**
- **Default-deny routing.** `main.py` attaches `Depends(current_user)` to every router except sign-in, sign-out and `/system/health`.
- **Sessions.** A random 256-bit token is sent as an HttpOnly, SameSite=Lax cookie. Only its SHA-256 is stored, so a database leak cannot be replayed as cookies.
- **Password hashing.** scrypt from the Python standard library (N = 2¹⁵, r = 8, p = 1, 16-byte salt), compared with `hmac.compare_digest`. Unknown accounts are checked against a dummy hash, so a failed sign-in takes the same time either way.
- **Project isolation.** Every lookup filters by owner, and another user's record answers `404`, the same as a missing one.
- **Untrusted uploads.** Extension and MIME allow-list, an explicit block-list of executable and serialised formats, and a size cap enforced before parsing. Content-addressed storage means the client filename never reaches the filesystem path.
- **No code execution from data.** Nothing uploaded is executed, evaluated or unpickled. Estimator import paths come from the catalogue, never from user input or model output.
- **Spreadsheet formula injection.** `neutralize_cell` prefixes values that start with `=`, `+`, `-`, `@`, tab or carriage return before echoing them.
- **Secrets.** The LLM key lives only in server environment variables. `provider_status()` returns the provider and model but never the key, which a test asserts.

### J. Reliability and fault tolerance

- **Deterministic fallback.** `get_llm()` returns `None` for a missing or unknown provider, an empty key or a missing model. `augment()` returns `None` on transport errors, non-retryable statuses, exhausted retries or JSON without the required keys; the agent then keeps its deterministic output.
- **SQLite fallback.** `db._make_engine()` tests the PostgreSQL connection and falls back when allowed, logging the fact and exposing it in the API and the interface.
- **Actionable errors.** Domain errors carry a machine `code`, a plain-language `message` and a `remedy`. Validation errors list the offending fields. Unhandled exceptions are logged and returned with a non-generic message.
- **Agent isolation.** A failing agent is recorded as `failed` with its error, and the run record is never lost. A failing tool call is captured in its `ToolCall` record rather than raised.
- **Model availability.** Libraries are probed by real import. An unavailable library's algorithms are excluded from candidates and reported, never scored from assumption.
- **Controlled convergence.** The loop stops when reflection validates the recommendation, when it points back at an already-measured candidate, or when the iteration budget is exhausted. Each case is recorded as the `stop_reason`.

**Limitation.** Background work runs in daemon threads within the API process. A restart mid-run leaves the project in its in-progress state with a `running` agent row; recovery currently requires `force=true` on the start endpoint (Laboratory Activity 3, TC-08).

### K. Reproducibility and evidence-based engineering

- **Fixed seeds.** The train/test split, the k-fold shuffles and every estimator that accepts `random_state` use `ALTAIR_EXPERIMENT_RANDOM_SEED` (default 42), which is stored on each experiment.
- **Cross-validation.** Ranking uses the cross-validated mean, not a single split.
- **Deterministic scoring.** The fusion weights are constants in `core/scoring.py`, and every recommendation stores its components and weights.
- **Experiment tracking.** Each experiment stores its configuration, preprocessing summary, per-model metrics by split, timings and errors. MLflow can be added as a second sink.
- **Decision trail.** Recommendations are unique per `(project, iteration, stage)`. Superseded ones are marked, not deleted. `GET /api/projects/{id}/history` returns the full trail.

**Limitation.** Reproducibility holds for a fixed library version. Results can change across scikit-learn or XGBoost releases because versions are not pinned.

---

## 7. Multi-agent architecture

All agents inherit from `BaseAgent` (`backend/app/agents/base.py`). The deterministic engine always runs first and always produces the findings. If an LLM is configured, `augment()` sends the agent's measurements with a strict system preamble and accepts the reply only if it parses as JSON with the required keys. Agents publish four structured lists (rationale, evidence, findings, output) and never raw chain-of-thought.

| Order | Agent (`key`) | Inputs | Tools called | Output used downstream |
|---|---|---|---|---|
| 1 | Dataset Analyst (`dataset_analyst`) | Dataset Profile | `profile_dataset`, `analyze_features` | Scale, composition, quality risks, relevant features |
| 2 | Task Classifier (`task_classifier`) | Profile, target detection | `detect_target` | Task, confidence, reason, `supported` flag (stops unsupported runs) |
| 3 | Algorithm Selection Agent (`algorithm_selector`) | Profile, task, revision directive | `search_algorithm`, `compare_algorithms` | Up to six scored candidates with reasons and caveats; excluded algorithms |
| 4 | Research Agent (`research_agent`) | Candidates | `retrieve_documentation`, `compare_algorithms` | Strengths, weaknesses, preprocessing, compute profile, library and rationale, expected suitability |
| 5 | Adversarial / Skeptic Agent (`skeptic_agent`) | Issued recommendation, profile, previous experiment outcome if any | `analyze_features` | Verdict, challenges, blocking challenges, checks performed |
| 6 | Experiment Agent (`experiment_agent`) | Candidates | `create_experiment`, `run_experiment`, `track_experiment`, `compare_models` | Measured outcome stored in shared state |
| 7 | Self-Reflection Agent (`reflection_agent`) | Issued recommendation, measured outcome, adversarial findings | `compare_models`, `evaluate_model` | Supported or not, failure mode, revised ranking, preferred algorithm |

The orchestrator (`AgentOrchestrator`) runs agents 1–2 once, then iterates over 3–7. It shares results through `AgentContext.state`, carries a `revision_directive` and human-readable `feedback` into the next iteration, and keeps an `attempted` set of algorithms already carried into experiments.

### Tool registry

Agents call named tools through `registry.call(name, ToolContext, **arguments)`. Each call returns a `ToolCall` record (tool, arguments, status, duration, summary, error) that is stored in `agent_runs.tool_calls`. Agents never import pandas or scikit-learn: dataset access, training and evaluation go through the tools. The catalogue scoring functions in `core/algorithms.py` are the exception noted in section 6A.

| Category | Tools |
|---|---|
| Dataset | `inspect_dataset`, `profile_dataset`, `analyze_features`, `detect_target` |
| ML | `train_model`, `evaluate_model`, `cross_validate`, `compare_models` |
| Research | `search_algorithm`, `retrieve_documentation`, `compare_algorithms` |
| Experiment | `create_experiment`, `run_experiment`, `track_experiment` |

Research tools read ALTAIR's own versioned algorithm catalogue rather than the web, so every claim in a report is attributable. The registry is *MCP-compatible* in shape: descriptors follow the MCP `tools/list` format, but no MCP transport server is included in this repository.

```mermaid
sequenceDiagram
    autonumber
    participant API as API router
    participant P as pipeline.py
    participant O as AgentOrchestrator
    participant A as Agent
    participant T as Tool registry
    participant S as scoring.py
    participant DB as Database
    API->>P: start_pipeline_async(project_id)
    P-->>API: 202 Accepted
    P->>O: run() in a background thread
    loop each agent in order
        O->>DB: insert agent_runs row (running)
        O->>A: execute(AgentContext)
        A->>T: call_tool(name, arguments)
        T-->>A: result and ToolCall record
        opt LLM provider configured
            A->>A: augment() asks the LLM to interpret findings
        end
        A-->>O: AgentOutput
        O->>DB: update agent_runs (complete or failed)
    end
    O->>S: build_recommendation(stage = initial or final)
    S-->>O: confidence and score breakdown
    O->>DB: recommendations and reflection_runs
    P->>DB: reports (generated when the run completes)
```

---

## 8. Adversarial verification and self-reflection

A recommendation produced by agents is a hypothesis. ALTAIR treats it that way twice: once before training (the Skeptic) and once after (Self-Reflection).

### The Skeptic Agent

Before experiments, the Skeptic checks the *issued* recommendation, not simply the selector's first candidate. Each check that finds a problem adds a challenge recorded as **Challenge, Risk, Severity, Evidence, Recommendation**, plus a `code` and a `blocking` flag.

| Check (code) | What it looks for | Can block? |
|---|---|---|
| `pre_empirical` | The recommendation rests on heuristics only | No |
| `unjustified_complexity`, `within_noise` | A complex model is preferred over a simpler baseline; once a previous iteration has measured both, whether the margin exceeds CV noise | `within_noise` only |
| `insufficient_samples` | Fewer rows than the algorithm's stated minimum | Yes |
| `high_dimensionality` | Few rows per feature for a high-capacity model | For boosting and kernel models |
| `scale_ceiling` | Rows beyond the algorithm's practical ceiling | Yes |
| `class_imbalance`, `rare_class` | Imbalance the model cannot weight; classes too rare to cross-validate | `class_imbalance` when unhandled and ≥ 10:1; `rare_class` always |
| `leakage` | Near-perfect feature–target association, or a target-like feature name | High-severity risks only |
| `prediction_time_availability` | Strongest predictors that may only be known after the outcome | No (asks a human to confirm) |
| `imputation_bias`, `informative_missingness` | Worst-column missingness; missingness that predicts the target | No |
| `placeholder_values` | Placeholder codes such as `"unknown"` or `999` | No |
| `encoding_explosion` | High-cardinality categoricals for dense models | No |
| `duplicate_leakage` | Duplicate rows straddling the split | Above 25% duplicates |
| `uncertain_target`, `uncertain_task` | An inferred target or low task confidence | `uncertain_target` below 0.5 confidence |
| `suspicious_performance`, `unstable_cv`, `incomplete_comparison` | After an experiment: scores above 0.995, CV variation above 10%, failed candidates | Only `suspicious_performance` |

The verdict is **REJECT if any challenge is blocking, otherwise PASS**. If an LLM is configured, it may add challenges. These are parsed, their severity is normalised to `high`, `medium` or `low`, their text is length-capped, and they are always `blocking=False`. An LLM can inform the reviewer but cannot reject a recommendation. The Skeptic never returns an empty list silently; it records every check it ran in `checks_performed`.

### Self-Reflection

After experiments, the Self-Reflection Agent compares the issued recommendation with the measured ranking and assigns a failure mode when the recommendation was not supported:

| Failure mode | Condition |
|---|---|
| `original_candidate_failed` | The recommended model produced no measurable result |
| `outperformed_by_alternative` | Another candidate beat it by more than the larger of the two CV standard deviations |
| `unjustified_complexity` | An interpretable model ties the winner within CV noise |
| `no_results` | No candidate produced a usable score (inconclusive) |

### Revision and convergence

On `REJECT` (with iterations left) the rejected algorithm is demoted. On an unsupported reflection, the empirically preferred algorithm is promoted, and the original may be demoted. Both are passed to the next iteration as a `revision_directive`, and the earlier recommendations are marked `superseded`. Three rules prevent endless loops:

1. The loop is capped at `ALTAIR_MAX_REFLECTION_ITERATIONS` (default 3).
2. If reflection prefers an algorithm already carried into an experiment, the revised ranking is adopted and the loop stops (`converged_on_revision`): re-running would only re-derive the same evidence.
3. If no experiment can run, the project is marked `failed` and the recommendation is explicitly described as unvalidated.

```mermaid
flowchart TD
    A["Proposed recommendation<br/>for this iteration"] --> D["Deterministic checks<br/>evidence basis, sample size, dimensionality,<br/>scale, imbalance, leakage, missingness,<br/>placeholders, encoding, duplicates,<br/>target and task certainty"]
    A --> L["Optional LLM critique<br/>validated JSON, severity normalised,<br/>never blocking"]
    D --> V{"Any blocking challenge?"}
    L --> REC["Recorded with the findings"]
    V -- "yes" --> REJ["REJECT"]
    V -- "no" --> PASS["PASS"]
    REJ -- "iterations remain" --> BACK["Revision directive recorded,<br/>return to Algorithm Selection"]
    REJ -- "last iteration" --> EXP["Experiment Agent"]
    PASS --> EXP
    EXP --> RF{"Self-Reflection"}
    RF -- "not supported" --> REV["Revise the ranking<br/>failure mode: candidate failed,<br/>beaten beyond CV noise,<br/>or a simpler model ties"]
    RF -- "supported by the evidence" --> FIN["Final recommendation"]
    REV -- "new candidate and iterations remain" --> BACK
    REV -- "candidate already measured, or budget exhausted" --> FIN
```

**Known gap.** On the last iteration, a Skeptic `REJECT` does not stop the run: the pipeline still experiments and issues a final recommendation that carries the `REJECT` verdict. Laboratory Activity 3 test TC-07 recorded this on two deliberately leaky datasets, and it is listed in [section 17](#17-limitations-and-future-improvements).

---

## 9. Machine learning and recommendation methodology

### Dataset profiling and data quality

`core/profiling.build_profile` produces the Dataset Profile:

- **Column types.** Numeric, categorical, datetime (parsed when at least 95% of values parse), text and identifier. A column is treated as an identifier only with a name signal, a near-unique categorical, or a near-consecutive integer run. This protects continuous targets such as prices, which are also near-unique.
- **Quality measures.** Missing ratio (overall and per column), duplicates, constant and near-constant columns, cardinality, outliers, skew and histograms.
- **Relationships.** A Pearson correlation matrix for numeric columns, plus feature–target association by Pearson *r*, the correlation ratio η or Cramér's V depending on the types.
- **Warnings.** High-missing columns, informative missingness (missingness associated with the target), disguised missing values (`"unknown"`, `"n/a"` and similar), sentinel values (such as `999`), leakage risks (association ≥ 0.98, or a target-like name) and class imbalance.

### Target and task detection

`detect_target` scores columns by conventional target names (`target`, `label`, `y`, …), target-like tokens and distribution signals. The user can override the target, which re-profiles the dataset. `detect_task` then decides:

- **binary classification:** exactly two distinct values (confidence 0.96);
- **multiclass classification:** a categorical target with up to a bounded number of classes;
- **regression:** a numeric target with many distinct values;
- **unsupported**, with a reason: a free-text target, a datetime target (forecasting is out of scope), or a single-valued target. A missing target yields `unknown`.

### Algorithm suitability scoring

The catalogue holds **19 algorithms**: linear, ridge and lasso regression; logistic regression; Gaussian naive Bayes; SVM classifier and SVR; k-NN classifier and regressor; decision trees; random forests; extra trees; histogram gradient boosting (classifier and regressor); gradient boosting regressor; and XGBoost classifier and regressor. Each algorithm maps to one library: scikit-learn or XGBoost.

`score_algorithm` starts every algorithm at **0.55** and adds or subtracts explicit, explained adjustments, for example:

- −0.30 below the algorithm's minimum rows;
- +0.12 for linear or probabilistic models under 1,000 rows;
- −0.25 for kernel or instance methods above 100,000 rows;
- +0.14 for regularised linear models with fewer than 10 rows per feature;
- ±0.12 depending on whether the strongest linear correlation is weak (favouring nonlinear models) or strong (favouring linear ones);
- ±0.10 for class weighting under imbalance;
- +0.08 for ridge under collinearity;
- ±0.06–0.08 for outlier robustness.

The score is clipped to [0.02, 0.99]. `rank_candidates` keeps the top six with at most two per family, and guarantees an interpretable baseline (logistic, linear or ridge regression).

### Preprocessing, splitting and leakage control

`prepare_data` drops identifier and unusable columns, expands datetimes into numeric parts, subsamples above `ALTAIR_EXPERIMENT_MAX_TRAIN_ROWS`, and makes a seeded **80/20 train/test split**, stratified on the target for classification. `build_pipeline` wraps preprocessing and the estimator in one scikit-learn `Pipeline`:

- **numeric:** median imputation **with a missing-indicator feature** for models that cannot handle missing values natively, plus standard scaling for models the catalogue marks as scale-sensitive;
- **categorical:** constant imputation to an explicit `__missing__` level, then one-hot encoding (infrequent categories grouped for high cardinality).

Because preprocessing is fitted inside the pipeline, `cross_val_score` refits it on each training fold. No test-fold or held-out statistic reaches a model. This is the main defence against preprocessing leakage.

### Cross-validation and metric selection

Classification uses `StratifiedKFold` and regression uses `KFold`, both shuffled with the experiment seed. The default is 5 folds; for classification the number is reduced to the size of the smallest class (minimum 2). The **selection metric** comes from the data:

| Situation | Metric | Reason recorded |
|---|---|---|
| Binary, imbalance ≥ 10:1 | PR-AUC (average precision) | Focuses on the minority class |
| Binary, otherwise | ROC-AUC | Threshold-free, insensitive to the base rate |
| Multiclass | Macro-F1 | Weights every class equally |
| Regression, outlier rate > 5% or \|skew\| > 2 | MAE | Robust to extreme rows |
| Regression, otherwise | R² | Scale-free, comparable across models |

Accuracy is always recorded but never used for selection: a constant majority-class prediction can score high accuracy on imbalanced data while being useless. Candidates are ranked on the **cross-validated mean**, and the held-out score is kept separately so that a disagreement between the two is visible.

### Five-component confidence

`core/scoring.build_recommendation` computes, for every candidate *c*:

| Component | Meaning | Weight (final) | Weight (initial) |
|---|---|---|---|
| Dataset fit *F* | `score_algorithm` suitability | 0.20 | 0.55 |
| Agent reasoning *R* | Research Agent's expected suitability | 0.10 | 0.20 |
| Adversarial *A* | 1.0 minus challenge penalties | 0.15 | 0.25 |
| Empirical *E* | Normalised measured score | 0.40 | — |
| Reflection *S* | Reflection verdict for this candidate | 0.15 | — |

Before experiments, only *F*, *R* and *A* exist. Their weights (0.55, 0.20, 0.25) are renormalised over what is present, which is why the initial recommendation is labelled *initial* and is usually less confident.

- **Adversarial component.** Penalties are 0.25 (high), 0.10 (medium) and 0.02 (low); halved for challenges aimed at another algorithm; multiplied by 1.6 for blocking challenges; with a further −0.15 when this algorithm was the one rejected. The result is clipped to [0, 1].
- **Empirical component.** For bounded metrics: *E* = 0.6·rel + 0.4·score, where rel = 0.5 + 0.5·(score − worst)/(best − worst), inverted for lower-is-better metrics. Unbounded metrics use rel alone.
- **Reflection component.** 1.0 if this candidate is reflection's winner and no change was needed; 0.9 if it is the winner after a revision; 0.25 for non-winners when a change was made; 0.5 otherwise.
- **Confidence** = Σ wᵢ·componentᵢ / Σ wᵢ. A candidate that was never measured has its confidence multiplied by 0.4, so **an untested candidate cannot win**. Confidence is capped at 0.99.

---

## 10. Technology stack

| Category | Technology (version) | Role in ALTAIR |
|---|---|---|
| Languages | Python 3.12 (Docker image), TypeScript 5.7.2 | Backend engines and API; typed frontend |
| Frontend framework | Next.js 15.5.4, React 19.1.0 | App Router pages; dev server on Turbopack |
| Styling and charts | Tailwind CSS 3.4.17, Recharts 2.15.0 | Design tokens and layout; model-comparison and profile charts |
| Backend framework | FastAPI ≥ 0.115, Uvicorn ≥ 0.30, Pydantic ≥ 2.7, pydantic-settings ≥ 2.3 | REST API, request validation, OpenAPI docs, configuration |
| Data and ML | pandas ≥ 2.2, NumPy ≥ 1.26, SciPy ≥ 1.13, scikit-learn ≥ 1.5 | Profiling, preprocessing pipelines, 17 of the 19 algorithms, metrics |
| Optional ML | XGBoost (installed in the Docker image), MLflow ≥ 2.14 | Two catalogue algorithms; optional second tracking sink |
| LLM integration | httpx ≥ 0.27 | Provider-agnostic HTTPS calls (no vendor SDK) |
| Database | PostgreSQL 16 (Docker), SQLite (fallback), SQLAlchemy ≥ 2.0.30, psycopg 3, Alembic ≥ 1.13 | Persistence, JSONB payloads, migrations at startup |
| Containerisation | Docker Compose; python:3.12-slim, node:22-alpine, postgres:16-alpine | One-command development stack |
| Testing | pytest ≥ 8.0, httpx2 (Starlette test client) | Backend unit, integration and API tests |
| Development tools | Make, npm, `tsc --noEmit` | Install, run, test, type-check |

---

## 11. Database design

ALTAIR persists the whole process, not just the answer. The schema has **13 tables**: the 12 baseline tables from migration `0001`, plus `sessions`, added with authentication in migration `0002`.

```mermaid
erDiagram
    users ||--o{ sessions : "signs in with"
    users ||--o{ projects : owns
    projects ||--o{ datasets : contains
    datasets ||--o| dataset_profiles : "profiled as"
    projects ||--o{ agent_runs : records
    agents ||--o{ agent_runs : "executed as"
    projects ||--o{ recommendations : issues
    projects ||--o{ experiments : runs
    datasets ||--o{ experiments : "trained on"
    experiments ||--o{ experiment_models : compares
    experiment_models ||--o{ experiment_metrics : measures
    projects ||--o{ reflection_runs : audits
    experiments ||--o{ reflection_runs : "evidence for"
    projects ||--o{ reports : produces
    users {
        string id PK
        string email UK
        string password_hash
        bool is_admin
    }
    sessions {
        string id PK
        string token_hash UK
        string user_id FK
        datetime expires_at
    }
    projects {
        string id PK
        string owner_id FK
        string status
        string detected_task
        int current_iteration
    }
    datasets {
        string id PK
        string project_id FK
        string content_hash
        string target_column
        string profiling_status
    }
    dataset_profiles {
        string id PK
        string dataset_id FK
        json profile
        json warnings
    }
    agents {
        string id PK
        string key UK
        json tools
    }
    agent_runs {
        string id PK
        string project_id FK
        string agent_id FK
        int iteration
        string reasoning_source
        json output
        json tool_calls
    }
    recommendations {
        string id PK
        string project_id FK
        int iteration
        string stage
        float confidence
        json score_breakdown
        string adversarial_verdict
        bool superseded
    }
    experiments {
        string id PK
        string project_id FK
        string dataset_id FK
        string primary_metric
        int random_seed
        int cv_folds
    }
    experiment_models {
        string id PK
        string experiment_id FK
        string algorithm_key
        float cv_mean
        float cv_std
        float holdout_score
        int rank
    }
    experiment_metrics {
        string id PK
        string experiment_model_id FK
        string name
        string split
        float value
    }
    reflection_runs {
        string id PK
        string project_id FK
        string experiment_id FK
        string verdict
        string failure_mode
    }
    reports {
        string id PK
        string project_id FK
        int version
        text markdown
        bool decision_changed
    }
```

| Table | Purpose |
|---|---|
| `users` | Accounts: email, display name, scrypt hash, admin flag |
| `sessions` | Signed-in browsers: SHA-256 of the token, expiry |
| `projects` | One study: owner, status lifecycle (`created` → `profiling` → `profiled` → `analyzing` → `experimenting` → `reflecting` → `complete` or `failed`), detected task, current iteration, demo flag |
| `datasets` | Uploaded files: storage path, content hash, target and its source (`user`, `inferred`, `pending`), profiling status |
| `dataset_profiles` | One per dataset: headline numbers plus the full profile, columns, correlations and warnings as JSON |
| `agents` | Registry of the seven agents, seeded from code at startup |
| `agent_runs` | Every agent execution: iteration, status, summary, rationale, evidence, findings, output, tool calls, reasoning source, LLM model, timing, error |
| `recommendations` | Initial and final recommendation per iteration; unique on `(project_id, iteration, stage)`; score breakdown, candidates, alternatives, adversarial verdict and findings, `superseded` flag |
| `experiments` | One candidate comparison: task, selection metric and reason, configuration, preprocessing, seed, folds, row counts, status, MLflow run id |
| `experiment_models` | One row per candidate: hyperparameters, timings, CV mean and std, selection score, held-out score, rank, error |
| `experiment_metrics` | Every metric by split (`test`, `cv`, `train`); unique on `(model, name, split)` |
| `reflection_runs` | Each reflection: original and revised algorithm, failure mode, verdict, evidence, revised ranking, whether it triggered a new iteration |
| `reports` | Versioned reports: sections, Markdown, summary, initial and final recommendation, decision-changed flag |

**Persistence layer.** SQLAlchemy 2.0 typed models (`Mapped[...]`) with UUID string keys and timezone-aware timestamps. Project-owned rows cascade on delete.

**Migrations.** Alembic migrations live in `backend/migrations/`. `init_db()` runs `alembic upgrade head` in one transaction at startup. Databases created before Alembic (all 12 baseline tables present, no version table) are stamped at `0001` and then upgraded; a partial schema is refused with instructions. `make migration m="..."` autogenerates a revision, and `tests/test_migrations.py` checks fresh databases, legacy adoption, partial-schema refusal and model drift.

---

## 12. API documentation

All routes are under `/api`. Interactive OpenAPI documentation is served at `http://localhost:8000/api/docs`. Every route except those marked *public* requires a session cookie.

| Group | Method and path | Description |
|---|---|---|
| Authentication | `POST /auth/login` *(public)* | Sign in; sets the session cookie |
| | `POST /auth/logout` *(public)* | End the session |
| | `GET /auth/me` | The signed-in user |
| Projects | `POST /projects` · `GET /projects` | Create; list your projects |
| | `GET /projects/{id}` · `PATCH /projects/{id}` · `DELETE /projects/{id}` | Read, rename or describe, delete |
| | `GET /projects/{id}/history` | Full decision trail: recommendations, rejections, experiments, reflections |
| Datasets | `POST /datasets/upload` | Upload a CSV or TSV, store it content-addressed, start profiling (optionally auto-analyse) |
| | `GET /datasets` · `GET /datasets/{id}` | List; read |
| | `GET /datasets/{id}/profile` · `GET /datasets/{id}/preview` | Dataset Profile; formula-neutralised preview rows |
| | `PATCH /datasets/{id}/target` | Override the target column and re-profile |
| Analysis and agents | `POST /analysis/{project_id}/start` | Start (or, with `force`, restart) the pipeline; `202 Accepted` |
| | `GET /analysis/{project_id}` | Status, iteration and per-agent progress |
| | `POST /agents/{project_id}/run` | Alias for starting the pipeline |
| | `GET /agents/{project_id}/activity` | Per-agent status, task, summary and expandable reasoning |
| | `GET /agents` | The agent registry |
| Experiments | `POST /experiments` · `GET /experiments` | Define an experiment manually; list |
| | `GET /experiments/{id}` · `GET /experiments/{id}/results` | Read; per-model results |
| | `POST /experiments/{id}/run` | Run a defined experiment in the background |
| Recommendations and reports | `GET /projects/{id}/recommendation` | Current, initial and final recommendations |
| | `GET /projects/{id}/report` | Latest report (`?regenerate=true` rebuilds it) |
| | `GET /projects/{id}/reports` | All report versions |
| System | `GET /system/health` *(public)* | Liveness probe |
| | `GET /system/status` | Redacted configuration, database engine and fallback, LLM mode, library availability |
| | `GET /system/tools` | MCP-compatible tool catalogue |
| | `GET /system/algorithms` | The algorithm catalogue and availability |
| | `GET /system/stats` | Counts for the signed-in user's own work |
| Demo | `POST /demo` · `GET /demo` | Create (or return) and run the user's example project on a synthetic churn dataset |

Errors use one shape: `{"code", "message", "remedy", "details"}`.

---

## 13. Installation and setup

### Prerequisites

- **Docker route:** Docker with Docker Compose.
- **Local route:** Python 3.12 or newer, Node.js 22 with npm, and GNU Make. PostgreSQL 16 is optional, because ALTAIR falls back to SQLite.
- **macOS only:** the OpenMP runtime for XGBoost (`brew install libomp`). Without it, ALTAIR still runs, but XGBoost is reported as unavailable and skipped.

### Clone

```bash
git clone https://github.com/FerosC101/Altaire.git
cd Altaire
```

### Option A: Docker Compose (PostgreSQL included)

```bash
cp .env.example .env      # optional; the compose file has working defaults
docker compose up --build # or: make docker
```

Create your account (there is no public sign-up), then open <http://localhost:3000> and sign in:

```bash
docker compose exec backend python -m app.cli create-user --email you@example.com --name "Your Name"
```

The command prompts for a password of at least 12 characters. The API is at <http://localhost:8000>, with interactive docs at <http://localhost:8000/api/docs>.

### Option B: local development

```bash
make install                              # backend venv + requirements-dev + xgboost, and npm install
make backend                              # FastAPI on :8000 (applies migrations on start)
make frontend                             # Next.js on :3000, in a second terminal
make create-user email=you@example.com    # prompts for a password (12+ characters)
```

- **Database setup.** None is required. The API runs `alembic upgrade head` on startup. To use PostgreSQL locally, point `ALTAIR_DATABASE_URL` at it. If it is unreachable, ALTAIR uses `backend/var/altair.db` and says so in the interface. Set `ALTAIR_DB_FALLBACK_SQLITE=false` to make that a hard failure. Run `make migrate` to apply migrations by hand.
- **Accounts.** The first account becomes an administrator and adopts any projects created before sign-in existed. `python -m app.cli set-password --email ...` (run in `backend/`) resets a password and signs that user out everywhere.
- **Turbopack and `!` in paths.** The dev server runs on Turbopack (`next dev --turbopack`). Webpack refuses to run from any path that contains `!`, so plain `next dev` and `npm run build` fail if the repository lives under such a directory. From a path like that, use `npm run build:turbo`, or move the repository. Docker builds are unaffected because they build in `/app`.
- **First run.** Click **View example project** on the landing page to run the whole pipeline on a synthetic churn dataset. The data is synthetic; the profiling, agents and training are real.

### Accessing the application

| Service | URL |
|---|---|
| Web application | <http://localhost:3000> |
| API root | <http://localhost:8000> |
| API docs (Swagger UI) | <http://localhost:8000/api/docs> |
| Health probe | <http://localhost:8000/api/system/health> |

---

## 14. Configuration

Copy `.env.example` to `.env`. **Every setting is optional**: with no changes, ALTAIR runs deterministically on a local SQLite file. Settings are read with the `ALTAIR_` prefix from the repository root or `backend/.env`.

| Variable | Default | Purpose |
|---|---|---|
| `ALTAIR_DATABASE_URL` | `postgresql+psycopg://altair:altair@localhost:5432/altair` | Primary database |
| `ALTAIR_DB_FALLBACK_SQLITE` | `true` | Fall back to SQLite when PostgreSQL is unreachable |
| `ALTAIR_LLM_PROVIDER` | `none` | `none`, `anthropic`, `openai` or `openai_compatible` |
| `ALTAIR_LLM_API_KEY` | empty | Provider key; server-side only |
| `ALTAIR_LLM_MODEL` | empty | Model name; required when a provider is set |
| `ALTAIR_LLM_BASE_URL` | empty | Required for `openai_compatible` |
| `ALTAIR_LLM_MAX_TOKENS` | `2000` | Response budget |
| `ALTAIR_LLM_TIMEOUT_SECONDS` | `60` | Per-request timeout |
| `ALTAIR_LLM_EXTRA_BODY` | empty | JSON merged into every request body; cannot override `model`, `messages` or `system` |
| `ALTAIR_EXPERIMENT_RANDOM_SEED` | `42` | Seed for splits, folds and estimators |
| `ALTAIR_EXPERIMENT_CV_FOLDS` | `5` | Cross-validation folds |
| `ALTAIR_EXPERIMENT_MAX_TRAIN_ROWS` | `200000` | Subsample above this many rows |
| `ALTAIR_MAX_REFLECTION_ITERATIONS` | `3` | Upper bound on the revision loop |
| `ALTAIR_MAX_UPLOAD_MB` | `200` | Upload size cap |
| `ALTAIR_MAX_ROWS_HARD_LIMIT` | `2000000` | Hard row cap: larger loads are refused |
| `ALTAIR_PROFILING_SAMPLE_ROWS` | `200000` | Rows read from a file (the first rows) |
| `ALTAIR_MLFLOW_TRACKING_URI` / `ALTAIR_MLFLOW_EXPERIMENT` | empty / `altair` | Optional MLflow sink |
| `ALTAIR_CORS_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Allowed browser origins |
| `NEXT_PUBLIC_API_URL` | `http://localhost:8000/api` | Frontend's API base URL |

Authentication settings that are not in `.env.example`: `ALTAIR_SESSION_TTL_HOURS` (default 168, i.e. 7 days) and `ALTAIR_SESSION_COOKIE_SECURE` (default `false`; set it to `true` whenever ALTAIR is served over HTTPS).

### LLM provider examples

```bash
# Anthropic
ALTAIR_LLM_PROVIDER=anthropic
ALTAIR_LLM_API_KEY=<your Anthropic key>
ALTAIR_LLM_MODEL=<an Anthropic model name>

# OpenAI
ALTAIR_LLM_PROVIDER=openai
ALTAIR_LLM_API_KEY=<your OpenAI key>
ALTAIR_LLM_MODEL=gpt-4o-mini

# OpenRouter or any OpenAI-compatible gateway (Azure gateway, vLLM, Ollama, Together, …)
ALTAIR_LLM_PROVIDER=openai_compatible
ALTAIR_LLM_BASE_URL=https://openrouter.ai/api      # no trailing /v1
ALTAIR_LLM_API_KEY=<your OpenRouter key>
ALTAIR_LLM_MODEL=nex-agi/nex-n2.5-mini:free
ALTAIR_LLM_MAX_TOKENS=3000
ALTAIR_LLM_EXTRA_BODY={"reasoning": {"enabled": false}}
```

**Reasoning models need the last line.** Left alone, a reasoning model can spend its whole token budget on chain-of-thought and return *empty* content. ALTAIR then correctly falls back to deterministic reasoning, so the platform still works, but the LLM contributes nothing. The team measured this on `nex-agi/nex-n2.5-mini:free`: 0/3 usable responses with reasoning on at a 1,200-token budget, and 3/3 with it disabled. Raising `ALTAIR_LLM_MAX_TOKENS` to 3000 also fixed it, at the cost of latency. An OpenRouter free-tier key can only reach `:free` models. Of those the team tested, `nex-agi/nex-n2.5-mini:free` (about 3 s) and `liquid/lfm-2.5-2.6b:free` (about 2.5 s) reliably returned strict JSON.

**Deterministic fallback.** With `ALTAIR_LLM_PROVIDER=none`, or any misconfiguration, `get_llm()` returns `None` and every agent output is tagged `reasoning_source="deterministic"`.

**What an LLM changes:** narrative interpretation, extra advisory challenges, richer per-candidate commentary. **What it never changes:** measurements, metrics, suitability scores, the verdict and the final confidence arithmetic.

---

## 15. Testing and quality assurance

```bash
make test                    # cd backend && pytest -q (with -rs: skipped tests always list their reason)
make typecheck               # frontend: tsc --noEmit
```

The backend suite collects **100 tests** (89 test functions, some parametrised) in eight files:

| Kind | File | Covers |
|---|---|---|
| Unit: profiling | `test_profiling.py` | Type inference, target and task detection, the continuous-target-as-identifier trap |
| Unit and ML reproducibility | `test_experiments.py` | Metric-selection rules, leakage-safe preparation, real training, fixed-seed reproducibility, XGBoost training (skipped with the reason if XGBoost cannot load) |
| Agent behaviour | `test_agents.py` | Diverse scored candidates, scale penalties, unavailable libraries, Skeptic blocking (tiny data, leakage), reflection preferring a simpler tie, no oscillation, five-component fusion, an untested candidate cannot win |
| LLM provider and security | `test_security_and_llm.py` | Adapter request shapes, JSON extraction, retries, malformed `EXTRA_BODY`, upload refusal, formula neutralisation, key redaction |
| Database migrations | `test_migrations.py` | Fresh database, pre-Alembic adoption with data, partial-schema refusal, model/migration drift |
| Authentication | `test_auth.py` | Password hashing, HttpOnly cookie, identical answers for wrong password and unknown email, server-side logout, session expiry, hash-only token storage, ownership isolation, per-user demo, admin CLI, and a walk of every API operation for default-deny |
| API workflow (system level) | `test_api.py` | Upload validation, error shape, key never exposed, and a full upload → profile → agents → experiments → report workflow |
| Real-data regression | `test_real_data.py` | Heuristics on a CC BY 4.0 UCI Bank Marketing sample: placeholders, sentinels, informative missingness, prediction-time availability |

**Verified result (11 December 2026, commit `04decc4`, Python 3.13).** `100 passed` with scikit-learn 1.9.1 and XGBoost 3.4.1. With the newest scikit-learn at the time (1.10.0), `1 failed, 99 passed`: `test_real_data.py::test_imputation_keeps_missingness_as_its_own_category` fails because scikit-learn 1.10 deprecates `LogisticRegression(C=...)`, and `pytest.ini` turns that `FutureWarning` into an error. Until the catalogue hyperparameters are updated, install `scikit-learn<1.10` to reproduce a clean run.

**System testing.** `lab3/` contains the CS 413 Laboratory Activity 3 verification of the adversarial-verification feature: a test plan written before execution, raw evidence and screenshots, and `RESULTS.md`. That session (23 November 2026, an earlier commit) recorded **21 Pass and 4 Fail** across 25 checks. The failures were:

- **TC-02:** a header-only CSV leaves a `failed` dataset row behind.
- **TC-06:** no authentication. This was fixed afterwards by the authentication work and is covered by `test_auth.py`.
- **TC-07:** a final recommendation is still issued after a last-iteration REJECT.
- **TC-08:** a backend restart orphans an in-progress run.

The LLM-related checks passed: deterministic fallback with an unreachable provider (TC-04) and with malformed output (TC-09), and the rule that an LLM challenge can never become blocking (A-04).

There are no automated frontend tests. The frontend is checked by type-checking and manual use.

---

## 16. Security considerations

**Implemented controls**

- Default-deny authentication on every router except sign-in, sign-out and the health probe, enforced by a test that walks all API operations.
- scrypt password hashing (12-character minimum), constant-time comparison, and identical responses and timing for unknown email and wrong password.
- HttpOnly, SameSite=Lax session cookies; only token hashes are stored; server-side logout; a 7-day default lifetime.
- Per-user ownership on every query; another user's record answers `404`.
- Upload allow-list (`.csv`, `.tsv`), block-list of executable and serialised formats, MIME check, size cap before parsing, content-addressed storage, sanitised display names.
- No execution, evaluation or unpickling of uploaded content; estimator classes come from the catalogue only.
- Spreadsheet formula neutralisation for values echoed to clients.
- LLM keys kept server-side; redacted status endpoint; a test asserts the key never appears.
- CORS restricted to configured origins with credentials.

**Remaining limitations (deployment guidance)**

- No sign-in rate limiting or lockout, no email-based password reset, no roles beyond the admin flag, no sharing between users, and no self-registration.
- `ALTAIR_SESSION_COOKIE_SECURE` defaults to `false` for plain-HTTP localhost. Production must use HTTPS with it set to `true`.
- The Docker Compose file uses development database credentials (`altair` / `altair`).

Before exposing ALTAIR beyond a trusted network, put it behind HTTPS and a rate-limiting reverse proxy, change the database credentials, and set a secure cookie.

---

## 17. Limitations and future improvements

**Current limitations**

- **Supported tasks.** Supervised tabular binary, multiclass and regression only. Text and datetime targets are refused with a reason. Clustering, time-series forecasting, ranking, text and image tasks are not supported.
- **No hyperparameter tuning.** Models are compared at catalogue defaults with a fixed seed, so rankings reflect out-of-the-box behaviour. Every report discloses this.
- **Fixed library per algorithm.** Each catalogue algorithm has one implementation library. The Research Agent explains that library rather than choosing among several.
- **Last-iteration REJECT.** A recommendation is still finalised and the project marked `complete` (Lab 3 TC-07).
- **Run durability.** Background work runs in daemon threads, and the duplicate-run guard is an in-process lock. A restart orphans a running analysis (Lab 3 TC-08), and multiple API worker processes would not share the guard.
- **Failed uploads leave a record.** A file that passes the type checks but fails parsing leaves a `failed` dataset row (Lab 3 TC-02).
- **Unenforced setting.** `experiment_timeout_seconds` exists in `config.py` but is not used to stop long experiments.
- **Statistical leakage limits.** A feature recorded after the outcome but only moderately correlated with the target, such as call `duration` in UCI Bank Marketing, is not detected statistically. The Skeptic asks a human to confirm prediction-time availability instead.
- **Placeholder codes** are flagged but not recoded automatically.
- **Row limit on large files.** Files above `ALTAIR_PROFILING_SAMPLE_ROWS` are read from the top, not randomly sampled, so a file sorted by date or by class can yield an unrepresentative profile.
- **MCP transport.** The tool registry uses MCP-shaped descriptors, but no MCP server endpoint is included.
- **Unpinned dependencies.** These can break the strict test policy (see section 15).
- **Light theme only.** No automated frontend tests.

**Future improvements** (from `TODO.md` and the findings above)

- Self-registration with sign-in rate limiting and lockout, and an account page for changing name, email and password.
- A distinct "unvalidated" status when the last iteration ends in REJECT.
- A durable job queue with run recovery on startup.
- Removing dataset rows for uploads that fail validation.
- Enforcing the experiment timeout.
- Pinning dependency versions.
- Optional hyperparameter search, and serving the tool registry over an MCP transport.

---

## 18. Development Team and Contributions

<table>
<tr>
<td valign="top" width="33%">

### Vince Anjo Villar
**Multi-Agent Architecture and AI Integration**

- Designed and built the multi-agent pipeline: the Agent Orchestrator and the shared agent interface.
- Developed the Dataset Analyst, Task Classifier and Algorithm Selection agents.
- Implemented the Adversarial (Skeptic) Agent and its deterministic verification checks.
- Built the self-reflection loop that revises recommendations based on experiment results.
- Integrated the configurable LLM provider (Anthropic, OpenAI and OpenAI-compatible endpoints) with deterministic fallback.
- Wrote unit tests for agent behavior and the LLM layer.

</td>
<td valign="top" width="33%">

### Ian Emmanuel Comia
**Dataset Analysis and Machine Learning Engineering**

- Built the dataset profiling engine (feature types, missing values, class imbalance, leakage detection).
- Implemented the ML experimentation engine with scikit-learn and XGBoost pipelines, cross-validation and metric selection.
- Designed the five-component scoring model behind the final recommendation's confidence.
- Curated and prepared the test datasets (Breast Cancer Wisconsin, plus synthetic leakage and imbalance variants).
- Verified that experiment results are reproducible under a fixed random seed.
- Ran the system tests and documented the failure analysis.

</td>
<td valign="top" width="33%">

### Aila Roshiele Donayre
**Full-Stack Development and System Infrastructure**

- Developed the Next.js frontend: dashboard, project workspace, Agents tab and recommendation pages.
- Built the FastAPI backend routes for projects, datasets, analysis, experiments and reports.
- Designed the PostgreSQL schema (12 tables) and the persistence layer, including the SQLite fallback.
- Implemented secure CSV upload handling: file-type allow-list, size limits and filename sanitization.
- Set up Docker Compose deployment for the frontend, backend and database.
- Wrote the installation and setup documentation and verified a clean install.

</td>
</tr>
</table>

---

## 19. License and acknowledgments

**License.** No license file is present in this repository, so no license is granted by default. Contact the authors before reusing the code.

**Acknowledgments**

- The real-data regression fixture `backend/tests/fixtures/bank_marketing_sample.csv` is a sample of the UCI Bank Marketing dataset (Moro, Rita and Cortez), used under CC BY 4.0. See `backend/tests/fixtures/README.md`.
- The Laboratory Activity 3 test data in `lab3/data/` includes the Breast Cancer Wisconsin (Diagnostic) dataset and synthetic leakage variants.
- ALTAIR builds on scikit-learn, XGBoost, pandas, FastAPI, SQLAlchemy, Alembic, Next.js and Recharts.

Developed as the final project for **CS 413 – Advanced Software Engineering**. The [technical report](docs/ALTAIR_Technical_Report.pdf) expands on every section of this README.