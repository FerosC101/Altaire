"""Request/response models for the ALTAIR API."""
from __future__ import annotations

from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field, field_validator


class ProjectCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    description: str = Field(default="", max_length=4000)

    @field_validator("name")
    @classmethod
    def _strip(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Project name cannot be empty.")
        return value


class ProjectUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    description: str | None = Field(default=None, max_length=4000)


class ProjectOut(BaseModel):
    id: str
    name: str
    description: str
    status: str
    status_detail: str
    detected_task: str | None
    task_confidence: float | None
    current_iteration: int
    is_demo: bool
    created_at: datetime
    updated_at: datetime
    dataset: dict | None = None
    experiment_count: int = 0
    agent_run_count: int = 0
    recommendation: dict | None = None


class TargetUpdate(BaseModel):
    target_column: str | None = Field(default=None, max_length=300)


class ExperimentCreate(BaseModel):
    project_id: str
    candidates: list[str] = Field(min_length=1, max_length=12)
    name: str = Field(default="", max_length=200)
    cv_folds: int | None = Field(default=None, ge=2, le=10)
    random_seed: int | None = None


class AnalysisStart(BaseModel):
    force: bool = False


class ErrorPayload(BaseModel):
    code: str
    message: str
    remedy: str = ""
    details: dict[str, Any] = Field(default_factory=dict)
