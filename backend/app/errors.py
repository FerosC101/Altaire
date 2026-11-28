"""Domain errors with researcher-facing explanations.

Every error carries a machine `code`, a human `message` explaining what ALTAIR
found, and a `remedy` telling the user what to do about it. Generic 500s are a
bug, not a fallback.
"""
from __future__ import annotations

from fastapi import HTTPException


class AltairError(Exception):
    code = "altair_error"
    status_code = 400
    remedy = ""

    def __init__(self, message: str, *, remedy: str | None = None, details: dict | None = None):
        super().__init__(message)
        self.message = message
        if remedy is not None:
            self.remedy = remedy
        self.details = details or {}

    def to_payload(self) -> dict:
        return {
            "error": {
                "code": self.code,
                "message": self.message,
                "remedy": self.remedy,
                "details": self.details,
            }
        }

    def as_http(self) -> HTTPException:
        return HTTPException(status_code=self.status_code, detail=self.to_payload()["error"])


class NotFoundError(AltairError):
    code = "not_found"
    status_code = 404
    remedy = "Check the identifier, or list the resource collection to find a valid one."


class InvalidFileError(AltairError):
    code = "invalid_file"
    remedy = "Upload a UTF-8 (or Latin-1) encoded CSV file with a header row."


class UnsupportedFileTypeError(AltairError):
    code = "unsupported_file_type"
    remedy = "ALTAIR currently accepts .csv and .tsv files only."


class FileTooLargeError(AltairError):
    code = "file_too_large"
    status_code = 413
    remedy = "Reduce the file size, or sample the dataset before uploading."


class EmptyDatasetError(AltairError):
    code = "empty_dataset"
    remedy = "Upload a dataset with at least one header row and one data row."


class DatasetTooLargeError(AltairError):
    code = "dataset_too_large"
    remedy = "Sample the dataset, or raise ALTAIR_MAX_ROWS_HARD_LIMIT if your host can handle it."


class MissingTargetError(AltairError):
    code = "missing_target"
    remedy = "Select a target column explicitly on the dataset page."


class UnsupportedTargetTypeError(AltairError):
    code = "unsupported_target_type"
    remedy = (
        "ALTAIR's experiment engine supports classification and regression targets. "
        "Free-text, datetime and identifier-like targets are out of scope for this release."
    )


class ExcessiveMissingValuesError(AltairError):
    code = "excessive_missing_values"
    remedy = "Impute or drop the affected rows/columns before uploading, or choose another target."


class InsufficientSamplesError(AltairError):
    code = "insufficient_samples"
    remedy = "Provide more rows. Cross-validated model selection needs a meaningful sample."


class InsufficientClassesError(AltairError):
    code = "insufficient_classes"
    remedy = "A classification target needs at least two classes with enough members to stratify."


class ProfileNotReadyError(AltairError):
    code = "profile_not_ready"
    status_code = 409
    remedy = "Wait for dataset profiling to finish, then retry."


class ExperimentFailureError(AltairError):
    code = "experiment_failed"
    status_code = 500
    remedy = "Inspect the per-model errors in the experiment results; other models may still have succeeded."


class ModelTrainingError(AltairError):
    code = "model_training_failed"
    remedy = "This model was skipped. Other candidates were still evaluated."


class AgentTimeoutError(AltairError):
    code = "agent_timeout"
    status_code = 504
    remedy = "The agent exceeded its time budget; ALTAIR fell back to deterministic reasoning for this step."


class LLMProviderError(AltairError):
    code = "llm_provider_error"
    status_code = 502
    remedy = (
        "Check ALTAIR_LLM_PROVIDER / ALTAIR_LLM_API_KEY / ALTAIR_LLM_MODEL. "
        "ALTAIR continues with deterministic reasoning when the provider is unavailable."
    )


class WorkflowStateError(AltairError):
    code = "workflow_state"
    status_code = 409
    remedy = "Complete the prior stage first (upload -> profile -> analyse -> experiment -> reflect)."


class AuthenticationError(AltairError):
    code = "not_authenticated"
    status_code = 401
    remedy = "Sign in, then retry the request."
