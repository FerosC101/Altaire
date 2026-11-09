"""Optional MLflow experiment tracking.

ALTAIR's own database is always the system of record - every parameter and
metric is persisted there regardless. MLflow is an additional sink, enabled by
setting ALTAIR_MLFLOW_TRACKING_URI. If MLflow is not installed or the tracking
server is unreachable, the run is recorded locally and the response says so
rather than failing the experiment.
"""
from __future__ import annotations

import importlib.util
import logging
from typing import Any

from ..config import settings

log = logging.getLogger("altair.tracking")


def available() -> bool:
    return bool(settings.mlflow_tracking_uri) and importlib.util.find_spec("mlflow") is not None


def status() -> dict:
    installed = importlib.util.find_spec("mlflow") is not None
    return {
        "backend": "mlflow" if available() else "database",
        "mlflow_installed": installed,
        "tracking_uri_configured": bool(settings.mlflow_tracking_uri),
        "experiment": settings.mlflow_experiment,
        "note": (
            "Metrics are written to MLflow and to ALTAIR's database."
            if available() else
            "MLflow is not active; ALTAIR's database is the system of record. "
            + ("Set ALTAIR_MLFLOW_TRACKING_URI to enable MLflow."
               if installed else "Install mlflow and set ALTAIR_MLFLOW_TRACKING_URI to enable it.")
        ),
    }


def log_experiment(*, run_name: str, params: dict[str, Any], models: list[dict],
                   tags: dict[str, str] | None = None) -> dict:
    """Log one ALTAIR experiment as a parent MLflow run with a child run per model."""
    if not available():
        return {"tracked": False, **status()}
    try:
        import mlflow

        mlflow.set_tracking_uri(settings.mlflow_tracking_uri)
        mlflow.set_experiment(settings.mlflow_experiment)
        with mlflow.start_run(run_name=run_name) as parent:
            mlflow.set_tags({"platform": "altair", **(tags or {})})
            mlflow.log_params({k: str(v)[:250] for k, v in params.items()})
            for model in models:
                with mlflow.start_run(run_name=model["algorithm"], nested=True):
                    mlflow.set_tag("library", model.get("library", ""))
                    mlflow.log_params({k: str(v)[:250]
                                       for k, v in (model.get("hyperparameters") or {}).items()})
                    for name, value in (model.get("metrics") or {}).items():
                        if isinstance(value, (int, float)):
                            mlflow.log_metric(name, float(value))
                    if model.get("cv_mean") is not None:
                        mlflow.log_metric("cv_mean", float(model["cv_mean"]))
                    if model.get("cv_std") is not None:
                        mlflow.log_metric("cv_std", float(model["cv_std"]))
            return {"tracked": True, "backend": "mlflow", "run_id": parent.info.run_id,
                    "experiment": settings.mlflow_experiment}
    except Exception as exc:  # noqa: BLE001 - tracking must never fail an experiment
        log.warning("MLflow logging failed: %s", exc)
        return {"tracked": False, "backend": "database",
                "note": f"MLflow logging failed ({exc.__class__.__name__}); "
                        "metrics were still stored in ALTAIR's database."}
