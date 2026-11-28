"""ALTAIR persistence model.

The schema records the *entire* decision trail, not just the final answer:
every agent run, every adversarial challenge, every experiment metric and every
reflection verdict is durable and queryable, so a researcher can reconstruct why
ALTAIR changed its mind.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
    false,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base, JSONType


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now, nullable=False
    )


# --------------------------------------------------------------------------- #
# Users & projects
# --------------------------------------------------------------------------- #
class User(Base, TimestampMixin):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False, index=True)
    display_name: Mapped[str] = mapped_column(String(200), nullable=False, default="")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # scrypt hash (see app.auth). NULL means the account cannot sign in.
    password_hash: Mapped[str | None] = mapped_column(String(255))
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False, server_default=false(), nullable=False)

    projects: Mapped[list["Project"]] = relationship(back_populates="owner", cascade="all, delete-orphan")
    sessions: Mapped[list["UserSession"]] = relationship(back_populates="user", cascade="all, delete-orphan")


class UserSession(Base):
    """A signed-in browser. Only a SHA-256 of the cookie token is stored."""

    __tablename__ = "sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    user_id: Mapped[str] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)

    user: Mapped[User] = relationship(back_populates="sessions")


class Project(Base, TimestampMixin):
    __tablename__ = "projects"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    owner_id: Mapped[str | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), index=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)

    # Lifecycle: created | profiling | profiled | analyzing | experimenting
    #            | reflecting | complete | failed
    status: Mapped[str] = mapped_column(String(32), default="created", nullable=False, index=True)
    status_detail: Mapped[str] = mapped_column(Text, default="", nullable=False)
    detected_task: Mapped[str | None] = mapped_column(String(48))
    task_confidence: Mapped[float | None] = mapped_column(Float)
    current_iteration: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)

    owner: Mapped["User | None"] = relationship(back_populates="projects")
    datasets: Mapped[list["Dataset"]] = relationship(
        back_populates="project", cascade="all, delete-orphan", order_by="Dataset.created_at"
    )
    agent_runs: Mapped[list["AgentRun"]] = relationship(
        back_populates="project", cascade="all, delete-orphan", order_by="AgentRun.started_at"
    )
    recommendations: Mapped[list["Recommendation"]] = relationship(
        back_populates="project", cascade="all, delete-orphan", order_by="Recommendation.iteration"
    )
    experiments: Mapped[list["Experiment"]] = relationship(
        back_populates="project", cascade="all, delete-orphan", order_by="Experiment.sequence"
    )
    reflection_runs: Mapped[list["ReflectionRun"]] = relationship(
        back_populates="project", cascade="all, delete-orphan", order_by="ReflectionRun.iteration"
    )
    reports: Mapped[list["Report"]] = relationship(
        back_populates="project", cascade="all, delete-orphan", order_by="Report.created_at"
    )

    @property
    def active_dataset(self) -> "Dataset | None":
        return self.datasets[-1] if self.datasets else None


# --------------------------------------------------------------------------- #
# Datasets
# --------------------------------------------------------------------------- #
class Dataset(Base, TimestampMixin):
    __tablename__ = "datasets"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    original_filename: Mapped[str] = mapped_column(String(500), nullable=False)
    storage_path: Mapped[str] = mapped_column(Text, nullable=False)
    content_hash: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    size_bytes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    file_format: Mapped[str] = mapped_column(String(16), default="csv", nullable=False)

    n_rows: Mapped[int | None] = mapped_column(Integer)
    n_columns: Mapped[int | None] = mapped_column(Integer)
    target_column: Mapped[str | None] = mapped_column(String(300))
    target_source: Mapped[str] = mapped_column(String(24), default="pending", nullable=False)  # user|inferred|pending

    # pending | profiling | profiled | failed
    profiling_status: Mapped[str] = mapped_column(String(24), default="pending", nullable=False, index=True)
    profiling_error: Mapped[str | None] = mapped_column(Text)

    project: Mapped["Project"] = relationship(back_populates="datasets")
    profile: Mapped["DatasetProfile | None"] = relationship(
        back_populates="dataset", cascade="all, delete-orphan", uselist=False
    )


class DatasetProfile(Base, TimestampMixin):
    __tablename__ = "dataset_profiles"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    dataset_id: Mapped[str] = mapped_column(
        ForeignKey("datasets.id", ondelete="CASCADE"), nullable=False, unique=True, index=True
    )
    profile_version: Mapped[str] = mapped_column(String(16), default="1.0", nullable=False)

    # Denormalised headline numbers (cheap dashboard/filter queries)
    n_rows: Mapped[int] = mapped_column(Integer, nullable=False)
    n_columns: Mapped[int] = mapped_column(Integer, nullable=False)
    n_numerical: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    n_categorical: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    n_datetime: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    n_text: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    missing_ratio: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    duplicate_rows: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    detected_task: Mapped[str | None] = mapped_column(String(48))
    task_confidence: Mapped[float | None] = mapped_column(Float)
    task_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    target_column: Mapped[str | None] = mapped_column(String(300))
    imbalance_ratio: Mapped[float | None] = mapped_column(Float)

    # Full structured profile - the primary input to the agent system.
    profile: Mapped[dict] = mapped_column(JSONType, nullable=False, default=dict)
    columns: Mapped[list] = mapped_column(JSONType, nullable=False, default=list)
    correlations: Mapped[dict] = mapped_column(JSONType, nullable=False, default=dict)
    warnings: Mapped[list] = mapped_column(JSONType, nullable=False, default=list)
    profiling_seconds: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)

    dataset: Mapped["Dataset"] = relationship(back_populates="profile")


# --------------------------------------------------------------------------- #
# Agents
# --------------------------------------------------------------------------- #
class Agent(Base, TimestampMixin):
    """Registry row describing a specialist agent (seeded at startup)."""

    __tablename__ = "agents"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    key: Mapped[str] = mapped_column(String(64), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    role: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    order_index: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    tools: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    runs: Mapped[list["AgentRun"]] = relationship(back_populates="agent")


class AgentRun(Base, TimestampMixin):
    __tablename__ = "agent_runs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    agent_id: Mapped[str | None] = mapped_column(ForeignKey("agents.id", ondelete="SET NULL"))
    agent_key: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    iteration: Mapped[int] = mapped_column(Integer, default=1, nullable=False, index=True)

    # pending | running | complete | failed | skipped
    status: Mapped[str] = mapped_column(String(24), default="pending", nullable=False, index=True)
    current_task: Mapped[str] = mapped_column(Text, default="", nullable=False)
    summary: Mapped[str] = mapped_column(Text, default="", nullable=False)

    # Concise decision rationale / evidence / findings. Never raw chain-of-thought.
    rationale: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)
    evidence: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)
    findings: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)
    output: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)
    tool_calls: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)

    reasoning_source: Mapped[str] = mapped_column(String(24), default="deterministic", nullable=False)
    llm_model: Mapped[str | None] = mapped_column(String(120))
    error: Mapped[str | None] = mapped_column(Text)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    duration_ms: Mapped[int | None] = mapped_column(Integer)

    project: Mapped["Project"] = relationship(back_populates="agent_runs")
    agent: Mapped["Agent | None"] = relationship(back_populates="runs")


# --------------------------------------------------------------------------- #
# Recommendations
# --------------------------------------------------------------------------- #
class Recommendation(Base, TimestampMixin):
    __tablename__ = "recommendations"
    __table_args__ = (UniqueConstraint("project_id", "iteration", "stage", name="uq_reco_project_iter_stage"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    iteration: Mapped[int] = mapped_column(Integer, default=1, nullable=False, index=True)
    # initial (pre-experiment) | final (post-reflection)
    stage: Mapped[str] = mapped_column(String(24), default="initial", nullable=False, index=True)

    algorithm_key: Mapped[str] = mapped_column(String(96), nullable=False)
    algorithm_name: Mapped[str] = mapped_column(String(160), nullable=False)
    library: Mapped[str] = mapped_column(String(96), nullable=False)
    library_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)
    confidence: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)

    # Component scores that produced `confidence`. The LLM never sets this alone.
    score_breakdown: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)
    justifications: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)
    candidates: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)
    alternatives: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)
    adversarial_verdict: Mapped[str | None] = mapped_column(String(16))  # PASS | REJECT
    adversarial_findings: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)
    superseded: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    project: Mapped["Project"] = relationship(back_populates="recommendations")


# --------------------------------------------------------------------------- #
# Experiments
# --------------------------------------------------------------------------- #
class Experiment(Base, TimestampMixin):
    __tablename__ = "experiments"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    dataset_id: Mapped[str | None] = mapped_column(ForeignKey("datasets.id", ondelete="SET NULL"))
    sequence: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    iteration: Mapped[int] = mapped_column(Integer, default=1, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(200), default="", nullable=False)

    # queued | running | complete | failed | partial
    status: Mapped[str] = mapped_column(String(24), default="queued", nullable=False, index=True)
    progress: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    stage: Mapped[str] = mapped_column(String(64), default="queued", nullable=False)
    task_type: Mapped[str] = mapped_column(String(48), nullable=False)
    primary_metric: Mapped[str] = mapped_column(String(48), nullable=False)
    primary_metric_reason: Mapped[str] = mapped_column(Text, default="", nullable=False)

    config: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)
    preprocessing: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)
    random_seed: Mapped[int] = mapped_column(Integer, default=42, nullable=False)
    cv_folds: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    n_train_rows: Mapped[int | None] = mapped_column(Integer)
    n_test_rows: Mapped[int | None] = mapped_column(Integer)
    error: Mapped[str | None] = mapped_column(Text)
    mlflow_run_id: Mapped[str | None] = mapped_column(String(64))
    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    duration_ms: Mapped[int | None] = mapped_column(Integer)

    project: Mapped["Project"] = relationship(back_populates="experiments")
    models: Mapped[list["ExperimentModel"]] = relationship(
        back_populates="experiment", cascade="all, delete-orphan", order_by="ExperimentModel.position"
    )


class ExperimentModel(Base, TimestampMixin):
    __tablename__ = "experiment_models"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    experiment_id: Mapped[str] = mapped_column(
        ForeignKey("experiments.id", ondelete="CASCADE"), nullable=False, index=True
    )
    algorithm_key: Mapped[str] = mapped_column(String(96), nullable=False, index=True)
    algorithm_name: Mapped[str] = mapped_column(String(160), nullable=False)
    library: Mapped[str] = mapped_column(String(96), nullable=False)
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)

    # queued | running | complete | failed | skipped
    status: Mapped[str] = mapped_column(String(24), default="queued", nullable=False)
    hyperparameters: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)
    train_seconds: Mapped[float | None] = mapped_column(Float)
    predict_seconds: Mapped[float | None] = mapped_column(Float)
    cv_mean: Mapped[float | None] = mapped_column(Float)
    cv_std: Mapped[float | None] = mapped_column(Float)
    # primary_score is the selection score (cross-validated mean when available);
    # holdout_score is the single held-out test split. Both are kept so the UI
    # can show that they agree - or that they do not.
    primary_score: Mapped[float | None] = mapped_column(Float, index=True)
    holdout_score: Mapped[float | None] = mapped_column(Float)
    rank: Mapped[int | None] = mapped_column(Integer)
    error: Mapped[str | None] = mapped_column(Text)
    extras: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)

    experiment: Mapped["Experiment"] = relationship(back_populates="models")
    metrics: Mapped[list["ExperimentMetric"]] = relationship(
        back_populates="model", cascade="all, delete-orphan"
    )


class ExperimentMetric(Base):
    __tablename__ = "experiment_metrics"
    __table_args__ = (
        UniqueConstraint("experiment_model_id", "name", "split", name="uq_metric_model_name_split"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    experiment_model_id: Mapped[str] = mapped_column(
        ForeignKey("experiment_models.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(48), nullable=False)
    value: Mapped[float] = mapped_column(Float, nullable=False)
    split: Mapped[str] = mapped_column(String(24), default="test", nullable=False)  # test | cv | train
    std: Mapped[float | None] = mapped_column(Float)
    higher_is_better: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now, nullable=False)

    model: Mapped["ExperimentModel"] = relationship(back_populates="metrics")


# --------------------------------------------------------------------------- #
# Reflection & reports
# --------------------------------------------------------------------------- #
class ReflectionRun(Base, TimestampMixin):
    __tablename__ = "reflection_runs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    experiment_id: Mapped[str | None] = mapped_column(ForeignKey("experiments.id", ondelete="SET NULL"))
    iteration: Mapped[int] = mapped_column(Integer, default=1, nullable=False, index=True)

    original_algorithm: Mapped[str] = mapped_column(String(160), default="", nullable=False)
    supported: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    should_change: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    revised_algorithm: Mapped[str | None] = mapped_column(String(160))
    failure_mode: Mapped[str | None] = mapped_column(String(120))
    verdict: Mapped[str] = mapped_column(String(24), default="validated", nullable=False)  # validated | revised
    explanation: Mapped[str] = mapped_column(Text, default="", nullable=False)
    evidence: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)
    revised_ranking: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)
    triggered_new_iteration: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    reasoning_source: Mapped[str] = mapped_column(String(24), default="deterministic", nullable=False)

    project: Mapped["Project"] = relationship(back_populates="reflection_runs")


class Report(Base, TimestampMixin):
    __tablename__ = "reports"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_id: Mapped[str] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), nullable=False, index=True
    )
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    sections: Mapped[list] = mapped_column(JSONType, default=list, nullable=False)
    markdown: Mapped[str] = mapped_column(Text, default="", nullable=False)
    summary: Mapped[dict] = mapped_column(JSONType, default=dict, nullable=False)
    initial_recommendation: Mapped[str | None] = mapped_column(String(160))
    final_recommendation: Mapped[str | None] = mapped_column(String(160))
    decision_changed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    project: Mapped["Project"] = relationship(back_populates="reports")
