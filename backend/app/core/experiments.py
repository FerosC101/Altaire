"""The empirical engine.

Everything here is deterministic scikit-learn / XGBoost code. No LLM touches a
metric. Given a dataset, a target and a list of candidate algorithms it builds
leakage-safe pipelines, cross-validates them, evaluates on a held-out split and
returns measured numbers.
"""
from __future__ import annotations

import logging
import time
import warnings
from dataclasses import dataclass, field
from typing import Any, Callable

import numpy as np
import pandas as pd

from ..config import settings
from ..errors import (
    InsufficientClassesError,
    InsufficientSamplesError,
    MissingTargetError,
    ModelTrainingError,
    UnsupportedTargetTypeError,
)
from . import algorithms as algo
from .profiling import BOOLEAN, CATEGORICAL, DATETIME, NUMERIC, TEXT

log = logging.getLogger("altair.experiments")

CLASSIFICATION = ("binary_classification", "multiclass_classification")
MAX_ONEHOT_CARDINALITY = 40
# Level used for missing categorical values (see build_pipeline).
MISSING_CATEGORY = "__missing__"


def _as_category_strings(X):
    """Cast categorical columns to strings, keeping real missing values as NaN.

    Categoricals can arrive as integers (a low-cardinality count, say). A string
    fill value cannot be imputed into those, and the encoder needs one type per
    column, so everything becomes a string except the gaps.
    Module-level so fitted pipelines stay picklable.
    """
    values = np.asarray(X, dtype=object)
    missing = pd.isna(values)
    out = values.astype(str).astype(object)
    out[missing] = np.nan
    return out


# --------------------------------------------------------------------------- #
# Metric selection - never "just use accuracy"
# --------------------------------------------------------------------------- #
METRIC_DIRECTION = {
    "accuracy": True, "balanced_accuracy": True, "precision_macro": True, "recall_macro": True,
    "f1_macro": True, "f1_weighted": True, "roc_auc": True, "average_precision": True,
    "matthews_corrcoef": True, "log_loss": False,
    "r2": True, "mae": False, "mse": False, "rmse": False, "mape": False, "explained_variance": True,
}

METRIC_LABELS = {
    "accuracy": "Accuracy", "balanced_accuracy": "Balanced accuracy", "precision_macro": "Precision (macro)",
    "recall_macro": "Recall (macro)", "f1_macro": "F1 (macro)", "f1_weighted": "F1 (weighted)",
    "roc_auc": "ROC-AUC", "average_precision": "PR-AUC", "matthews_corrcoef": "MCC", "log_loss": "Log loss",
    "r2": "R²", "mae": "MAE", "mse": "MSE", "rmse": "RMSE", "mape": "MAPE",
    "explained_variance": "Explained variance",
}


def select_primary_metric(task: str, profile: dict) -> tuple[str, str]:
    """Choose the model-selection metric and state why, from dataset evidence."""
    imbalance = profile.get("imbalance") or {}
    ratio = float(imbalance.get("ratio") or 1.0)
    n_classes = int(profile.get("n_classes") or 0)

    if task == "regression":
        stats = ((profile.get("target_stats") or {}).get("outliers") or {})
        outlier_ratio = float(stats.get("ratio") or 0.0)
        skew = abs(float(((profile.get("target_stats") or {}).get("stats") or {}).get("skew") or 0.0))
        if outlier_ratio > 0.05 or skew > 2.0:
            return "mae", (
                f"The target is heavy-tailed (outlier rate {outlier_ratio:.1%}, |skew| {skew:.2f}), so "
                "squared-error metrics would be dominated by a handful of extreme rows. MAE is reported "
                "as the selection metric; RMSE, MSE and R² are still recorded."
            )
        return "r2", (
            "The target is approximately well-behaved, so R² is used for selection because it is "
            "scale-free and comparable across models. MAE, MSE and RMSE are also recorded."
        )

    if task == "binary_classification":
        if ratio >= 10:
            return "average_precision", (
                f"Class imbalance is severe ({ratio:.1f}:1, minority class at "
                f"{float(imbalance.get('minority_ratio') or 0):.2%}). A constant majority prediction would "
                "already score high accuracy, so PR-AUC (average precision) - which focuses on the minority "
                "class - is used for selection."
            )
        if ratio >= 1.5:
            return "roc_auc", (
                f"Classes are imbalanced ({ratio:.1f}:1), so accuracy is misleading. ROC-AUC is threshold-free "
                "and insensitive to the base rate, making it the appropriate selection metric."
            )
        return "roc_auc", (
            "Classes are close to balanced, but ROC-AUC is still preferred for selection because it evaluates "
            "ranking quality across all thresholds rather than a single arbitrary cut-off. Accuracy, precision, "
            "recall and F1 are also reported."
        )

    # Multiclass
    if ratio >= 3:
        return "f1_macro", (
            f"With {n_classes} classes at a {ratio:.1f}:1 imbalance, macro-F1 weights every class equally and "
            "therefore penalises models that ignore rare classes; accuracy would not."
        )
    return "f1_macro", (
        f"With {n_classes} roughly balanced classes, macro-F1 is used for selection because it balances "
        "precision and recall per class. Accuracy and weighted F1 are also reported."
    )


# --------------------------------------------------------------------------- #
# Data preparation
# --------------------------------------------------------------------------- #
@dataclass
class PreparedData:
    X_train: pd.DataFrame
    X_test: pd.DataFrame
    y_train: np.ndarray
    y_test: np.ndarray
    numeric_features: list[str]
    categorical_features: list[str]
    task: str
    classes: list[str] | None
    class_labels: list[str] | None
    dropped: dict[str, list[str]]
    preprocessing: dict[str, Any] = field(default_factory=dict)
    sampled_from: int | None = None


def _expand_datetime(frame: pd.DataFrame, columns: list[str]) -> tuple[pd.DataFrame, list[str]]:
    created: list[str] = []
    for col in columns:
        parsed = pd.to_datetime(frame[col], errors="coerce", format="mixed")
        if parsed.notna().sum() == 0:
            continue
        for part, values in (
            ("year", parsed.dt.year), ("month", parsed.dt.month),
            ("day", parsed.dt.day), ("dayofweek", parsed.dt.dayofweek),
        ):
            name = f"{col}__{part}"
            frame[name] = values.astype("float64")
            created.append(name)
    return frame, created


def prepare_data(
    frame: pd.DataFrame,
    profile: dict,
    *,
    target: str,
    task: str,
    seed: int | None = None,
    test_size: float = 0.2,
) -> PreparedData:
    """Split and clean data with leakage-safe conventions.

    All fitting (imputation, scaling, encoding) happens inside per-model
    pipelines fitted on training folds only; this function performs *no*
    statistical transformation of its own beyond dropping unusable columns.
    """
    seed = settings.experiment_random_seed if seed is None else seed
    if target not in frame.columns:
        raise MissingTargetError(f"Target column '{target}' is not present in the dataset.")

    from sklearn.model_selection import train_test_split

    work = frame.copy()
    work = work[work[target].notna()]
    if len(work) < 20:
        raise InsufficientSamplesError(
            f"Only {len(work)} rows have a non-missing target value; at least 20 are needed to "
            "form a train/test split.",
            details={"rows_with_target": int(len(work))},
        )

    sampled_from = None
    if len(work) > settings.experiment_max_train_rows:
        sampled_from = len(work)
        work = work.sample(n=settings.experiment_max_train_rows, random_state=seed)

    columns_meta = {c["name"]: c for c in (profile.get("_columns") or [])}
    dropped: dict[str, list[str]] = {"identifier": [], "constant": [], "text": [], "empty": [],
                                     "high_cardinality": []}

    feature_cols: list[str] = []
    datetime_cols: list[str] = []
    for name in work.columns:
        if name == target:
            continue
        meta = columns_meta.get(name, {})
        kind = meta.get("kind")
        if meta.get("is_id_like"):
            dropped["identifier"].append(name); continue
        if meta.get("is_constant") or work[name].nunique(dropna=True) <= 1:
            dropped["constant"].append(name); continue
        if kind == TEXT:
            dropped["text"].append(name); continue
        if work[name].isna().all():
            dropped["empty"].append(name); continue
        if kind == DATETIME:
            datetime_cols.append(name); continue
        if kind == CATEGORICAL and work[name].nunique(dropna=True) > 200:
            dropped["high_cardinality"].append(name); continue
        feature_cols.append(name)

    if datetime_cols:
        work, created = _expand_datetime(work, datetime_cols)
        feature_cols.extend(created)

    if not feature_cols:
        raise InsufficientSamplesError(
            "No usable feature columns remain after removing identifiers, constants and free-text fields.",
            remedy="Check the dataset profile: every non-target column was excluded as unusable.",
            details={"dropped": dropped},
        )

    X = work[feature_cols]
    y_raw = work[target]

    numeric_features: list[str] = []
    categorical_features: list[str] = []
    for name in feature_cols:
        meta = columns_meta.get(name, {})
        kind = meta.get("kind")
        if name.endswith(("__year", "__month", "__day", "__dayofweek")):
            numeric_features.append(name)
        elif kind in (NUMERIC,) or (kind is None and pd.api.types.is_numeric_dtype(X[name])):
            numeric_features.append(name)
        elif kind == BOOLEAN and pd.api.types.is_numeric_dtype(X[name]):
            numeric_features.append(name)
        else:
            categorical_features.append(name)

    classes: list[str] | None = None
    class_labels: list[str] | None = None
    stratify = None

    if task in CLASSIFICATION:
        y_str = y_raw.astype(str)
        counts = y_str.value_counts()
        if len(counts) < 2:
            raise InsufficientClassesError(
                f"The target '{target}' has only {len(counts)} class after dropping missing values.",
                details={"classes": list(counts.index)},
            )
        rare = counts[counts < 2]
        if len(rare) > 0:
            keep = counts[counts >= 2].index
            removed = {str(k): int(v) for k, v in rare.items()}
            mask = y_str.isin(keep)
            X, y_str = X[mask], y_str[mask]
            log.warning("Dropped singleton classes: %s", removed)
            counts = y_str.value_counts()
            if len(counts) < 2:
                raise InsufficientClassesError(
                    "After removing classes with a single example, fewer than two classes remain.",
                    details={"removed_classes": removed},
                )
        if counts.min() < 5:
            log.warning("Rarest class has only %d examples; CV folds are reduced accordingly.", counts.min())
        classes = sorted(counts.index.tolist())
        class_labels = classes
        y = pd.Categorical(y_str, categories=classes).codes.astype(int)
        stratify = y
    elif task == "regression":
        y_numeric = pd.to_numeric(y_raw, errors="coerce")
        if y_numeric.isna().mean() > 0.05:
            raise UnsupportedTargetTypeError(
                f"Target '{target}' was identified as a regression target but "
                f"{y_numeric.isna().mean():.1%} of its values are not numeric.",
            )
        mask = y_numeric.notna()
        X, y = X[mask], y_numeric[mask].to_numpy(dtype=float)
    else:
        raise UnsupportedTargetTypeError(
            f"Task '{task}' is not supported by the experiment engine. "
            "ALTAIR runs classification and regression experiments.",
        )

    if len(X) < 20:
        raise InsufficientSamplesError(f"Only {len(X)} usable rows remain after cleaning.")

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=test_size, random_state=seed,
        stratify=stratify if stratify is not None and len(np.unique(stratify)) > 1 else None,
    )

    return PreparedData(
        X_train=X_train, X_test=X_test, y_train=np.asarray(y_train), y_test=np.asarray(y_test),
        numeric_features=numeric_features, categorical_features=categorical_features,
        task=task, classes=classes, class_labels=class_labels, dropped=dropped,
        sampled_from=sampled_from,
        preprocessing={
            "strategy": "per-model pipeline fitted on training folds only",
            "missing_values": ("numeric: median + missing indicator, or native handling where the "
                               "model supports it; categorical: explicit '__missing__' level"),
            "numeric_features": len(numeric_features),
            "categorical_features": len(categorical_features),
            "datetime_expanded": datetime_cols,
            "dropped": {k: v for k, v in dropped.items() if v},
            "test_size": test_size,
            "random_seed": seed,
        },
    )


# --------------------------------------------------------------------------- #
# Pipeline construction
# --------------------------------------------------------------------------- #
def build_pipeline(spec: algo.AlgorithmSpec, data: PreparedData, *, seed: int, n_classes: int | None):
    """Compose preprocessing + estimator for one algorithm.

    Preprocessing is chosen from the algorithm's declared requirements, so a
    tree model is not needlessly scaled and a linear model is never fed raw
    categorical strings.
    """
    from sklearn.compose import ColumnTransformer
    from sklearn.impute import SimpleImputer
    from sklearn.pipeline import Pipeline
    from sklearn.preprocessing import FunctionTransformer, OneHotEncoder, StandardScaler

    steps: list[tuple] = []
    numeric_steps: list[tuple] = []
    if not spec.handles_missing_natively:
        # add_indicator keeps "this value was missing" as its own feature, so
        # missingness that depends on the outcome is not erased by the median.
        numeric_steps.append(("impute", SimpleImputer(strategy="median", add_indicator=True)))
    if spec.requires_scaling:
        numeric_steps.append(("scale", StandardScaler()))
    numeric_pipeline = Pipeline(numeric_steps) if numeric_steps else "passthrough"

    try:
        encoder = OneHotEncoder(handle_unknown="infrequent_if_exist", max_categories=MAX_ONEHOT_CARDINALITY,
                                sparse_output=False, min_frequency=0.01)
    except TypeError:  # older scikit-learn
        encoder = OneHotEncoder(handle_unknown="ignore", sparse_output=False)

    categorical_pipeline = Pipeline([
        ("as_strings", FunctionTransformer(_as_category_strings, feature_names_out="one-to-one")),
        # An explicit level, not the mode: filling 77% of a column with its most
        # common value invents data and hides that the value was absent.
        ("impute", SimpleImputer(strategy="constant", fill_value=MISSING_CATEGORY)),
        ("encode", encoder),
    ])

    transformers = []
    if data.numeric_features:
        transformers.append(("numeric", numeric_pipeline, data.numeric_features))
    if data.categorical_features:
        transformers.append(("categorical", categorical_pipeline, data.categorical_features))

    preprocessor = ColumnTransformer(transformers, remainder="drop", verbose_feature_names_out=False)
    steps.append(("preprocess", preprocessor))
    steps.append(("model", build_estimator(spec, seed=seed, n_classes=n_classes, data=data)))
    return Pipeline(steps)


def build_estimator(spec: algo.AlgorithmSpec, *, seed: int, n_classes: int | None, data: PreparedData):
    """Instantiate the estimator named by the catalogue entry.

    The import path comes from ALTAIR's own catalogue - never from user input or
    from model output - so this cannot be used to import arbitrary code.
    """
    module_name, _, class_name = spec.estimator_path.rpartition(".")
    if spec.estimator_path not in {s.estimator_path for s in algo.CATALOG.values()}:
        raise ModelTrainingError(f"Estimator '{spec.estimator_path}' is not in the ALTAIR catalogue.")

    import importlib

    try:
        module = importlib.import_module(module_name)
        cls = getattr(module, class_name)
    except (ImportError, AttributeError) as exc:
        raise ModelTrainingError(
            f"{spec.name} could not be loaded: the {spec.library} library is not installed in this environment.",
            details={"library": spec.library},
        ) from exc

    params = dict(spec.hyperparameters)
    import inspect

    signature = inspect.signature(cls.__init__).parameters
    if "random_state" in signature:
        params["random_state"] = seed
    if "class_weight" in signature and spec.supports_class_weight and data.task in CLASSIFICATION:
        params["class_weight"] = "balanced"

    if spec.library == "xgboost":
        params.pop("class_weight", None)
        params.setdefault("verbosity", 0)
        params["random_state"] = seed
        if data.task in CLASSIFICATION:
            params["objective"] = "binary:logistic" if (n_classes or 2) <= 2 else "multi:softprob"
            if (n_classes or 2) <= 2:
                pos = float(np.sum(data.y_train == 1))
                neg = float(np.sum(data.y_train == 0))
                if pos > 0 and neg > 0 and max(pos, neg) / min(pos, neg) >= 3:
                    params["scale_pos_weight"] = round(neg / pos, 4)

    # Guard against degenerate settings on tiny data.
    if "early_stopping" in params and len(data.y_train) < 200:
        params["early_stopping"] = False
    if "n_neighbors" in params:
        params["n_neighbors"] = int(max(1, min(params["n_neighbors"], max(1, len(data.y_train) // 3))))
    if spec.key == "svm_classifier":
        params["probability"] = True

    valid = {k: v for k, v in params.items() if k in signature or "kwargs" in str(signature)}
    return cls(**valid)


# --------------------------------------------------------------------------- #
# Metrics
# --------------------------------------------------------------------------- #
def _classification_metrics(y_true, y_pred, y_proba, n_classes: int) -> dict[str, float]:
    from sklearn.metrics import (
        accuracy_score, average_precision_score, balanced_accuracy_score, f1_score,
        log_loss, matthews_corrcoef, precision_score, recall_score, roc_auc_score,
    )

    out: dict[str, float] = {
        "accuracy": float(accuracy_score(y_true, y_pred)),
        "balanced_accuracy": float(balanced_accuracy_score(y_true, y_pred)),
        "precision_macro": float(precision_score(y_true, y_pred, average="macro", zero_division=0)),
        "recall_macro": float(recall_score(y_true, y_pred, average="macro", zero_division=0)),
        "f1_macro": float(f1_score(y_true, y_pred, average="macro", zero_division=0)),
        "f1_weighted": float(f1_score(y_true, y_pred, average="weighted", zero_division=0)),
        "matthews_corrcoef": float(matthews_corrcoef(y_true, y_pred)),
    }
    if y_proba is None:
        return out
    try:
        present = np.unique(y_true)
        if n_classes <= 2 and y_proba.ndim == 2 and y_proba.shape[1] == 2:
            out["roc_auc"] = float(roc_auc_score(y_true, y_proba[:, 1]))
            out["average_precision"] = float(average_precision_score(y_true, y_proba[:, 1]))
            out["log_loss"] = float(log_loss(y_true, y_proba, labels=list(range(n_classes))))
        elif len(present) == n_classes:
            out["roc_auc"] = float(roc_auc_score(y_true, y_proba, multi_class="ovr", average="weighted"))
            out["log_loss"] = float(log_loss(y_true, y_proba, labels=list(range(n_classes))))
    except (ValueError, IndexError) as exc:
        log.info("Probability-based metrics unavailable: %s", exc)
    return out


def _regression_metrics(y_true, y_pred) -> dict[str, float]:
    from sklearn.metrics import (
        explained_variance_score, mean_absolute_error, mean_squared_error, r2_score,
    )

    mse = float(mean_squared_error(y_true, y_pred))
    out = {
        "mae": float(mean_absolute_error(y_true, y_pred)),
        "mse": mse,
        "rmse": float(np.sqrt(mse)),
        "r2": float(r2_score(y_true, y_pred)),
        "explained_variance": float(explained_variance_score(y_true, y_pred)),
    }
    nonzero = np.abs(y_true) > 1e-9
    if nonzero.sum() > 0:
        out["mape"] = float(np.mean(np.abs((y_true[nonzero] - y_pred[nonzero]) / y_true[nonzero])) * 100)
    return out


def _cv_scorer(task: str, primary_metric: str) -> str:
    mapping = {
        "accuracy": "accuracy", "balanced_accuracy": "balanced_accuracy",
        "f1_macro": "f1_macro", "f1_weighted": "f1_weighted",
        "roc_auc": "roc_auc", "average_precision": "average_precision",
        "r2": "r2", "mae": "neg_mean_absolute_error", "mse": "neg_mean_squared_error",
        "rmse": "neg_root_mean_squared_error",
    }
    scorer = mapping.get(primary_metric, "accuracy" if task in CLASSIFICATION else "r2")
    return scorer


# --------------------------------------------------------------------------- #
# Runner
# --------------------------------------------------------------------------- #
@dataclass
class ModelResult:
    algorithm_key: str
    algorithm_name: str
    library: str
    status: str
    hyperparameters: dict
    metrics: dict[str, float] = field(default_factory=dict)
    cv_scores: list[float] = field(default_factory=list)
    cv_mean: float | None = None
    cv_std: float | None = None
    primary_score: float | None = None      # selection score (cross-validated when available)
    holdout_score: float | None = None      # single held-out test split score
    train_seconds: float | None = None
    predict_seconds: float | None = None
    error: str | None = None
    extras: dict = field(default_factory=dict)


def run_experiment(
    frame: pd.DataFrame,
    profile: dict,
    *,
    target: str,
    task: str,
    candidates: list[str],
    seed: int | None = None,
    cv_folds: int | None = None,
    progress: Callable[[float, str], None] | None = None,
) -> dict:
    """Train, cross-validate and evaluate every candidate. Returns measured results."""
    from sklearn.model_selection import KFold, StratifiedKFold, cross_val_score

    seed = settings.experiment_random_seed if seed is None else seed
    cv_folds = settings.experiment_cv_folds if cv_folds is None else cv_folds
    started = time.perf_counter()

    def emit(pct: float, stage: str) -> None:
        if progress:
            try:
                progress(round(min(max(pct, 0.0), 1.0), 4), stage)
            except Exception:  # noqa: BLE001 - progress reporting must never fail a run
                log.debug("progress callback failed", exc_info=True)

    emit(0.02, "Preparing data")
    data = prepare_data(frame, profile, target=target, task=task, seed=seed)
    primary_metric, primary_reason = select_primary_metric(task, profile)
    n_classes = len(data.classes) if data.classes else None

    # Fold count must respect the rarest class.
    effective_folds = cv_folds
    if task in CLASSIFICATION:
        _, counts = np.unique(data.y_train, return_counts=True)
        effective_folds = int(max(2, min(cv_folds, counts.min())))
        splitter = StratifiedKFold(n_splits=effective_folds, shuffle=True, random_state=seed)
    else:
        effective_folds = int(max(2, min(cv_folds, len(data.y_train) // 10 or 2)))
        splitter = KFold(n_splits=effective_folds, shuffle=True, random_state=seed)

    scorer = _cv_scorer(task, primary_metric)
    results: list[ModelResult] = []
    total = max(len(candidates), 1)

    for idx, key in enumerate(candidates):
        spec = algo.get(key)
        base = 0.05 + 0.9 * idx / total
        if spec is None:
            results.append(ModelResult(key, key, "unknown", "skipped", {},
                                       error=f"'{key}' is not in the ALTAIR algorithm catalogue."))
            continue
        if not algo.library_available(spec.library):
            results.append(ModelResult(
                spec.key, spec.name, spec.library, "skipped", dict(spec.hyperparameters),
                error=f"The {spec.library} library is not installed, so this candidate was not trained. "
                      "No score is reported for it.",
            ))
            emit(base, f"Skipped {spec.name} (library unavailable)")
            continue

        emit(base, f"Training {spec.name}")
        result = ModelResult(spec.key, spec.name, spec.library, "running", dict(spec.hyperparameters))
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                pipeline = build_pipeline(spec, data, seed=seed, n_classes=n_classes)

                t0 = time.perf_counter()
                pipeline.fit(data.X_train, data.y_train)
                result.train_seconds = round(time.perf_counter() - t0, 4)

                t1 = time.perf_counter()
                y_pred = pipeline.predict(data.X_test)
                result.predict_seconds = round(time.perf_counter() - t1, 4)

                if task in CLASSIFICATION:
                    y_proba = None
                    if hasattr(pipeline, "predict_proba"):
                        try:
                            y_proba = np.asarray(pipeline.predict_proba(data.X_test))
                        except (AttributeError, ValueError):
                            y_proba = None
                    result.metrics = _classification_metrics(data.y_test, y_pred, y_proba, n_classes or 2)
                    result.extras["confusion_matrix"] = _confusion(data.y_test, y_pred, n_classes or 2)
                    result.extras["class_labels"] = data.class_labels
                    if y_proba is not None and (n_classes or 2) == 2:
                        result.extras["roc_curve"] = _roc_points(data.y_test, y_proba[:, 1])
                else:
                    result.metrics = _regression_metrics(data.y_test, np.asarray(y_pred, dtype=float))
                    result.extras["residual_sample"] = _residual_sample(data.y_test, y_pred)

                emit(base + 0.45 / total, f"Cross-validating {spec.name}")
                cv = cross_val_score(pipeline, data.X_train, data.y_train, cv=splitter,
                                     scoring=scorer, n_jobs=1, error_score="raise")
                scores = [float(s) for s in cv]
                if scorer.startswith("neg_"):
                    scores = [-s for s in scores]
                result.cv_scores = [round(s, 6) for s in scores]
                result.cv_mean = round(float(np.mean(scores)), 6)
                result.cv_std = round(float(np.std(scores)), 6)

                importance = _feature_importance(pipeline, data)
                if importance:
                    result.extras["feature_importance"] = importance

            # Selection uses the cross-validated mean, not the single held-out
            # split: it is the lower-variance estimator, and ranking on one
            # split is how model comparisons become irreproducible. The holdout
            # score is retained and reported as independent confirmation.
            result.holdout_score = result.metrics.get(primary_metric)
            result.primary_score = (result.cv_mean if result.cv_mean is not None
                                    else result.holdout_score)
            result.status = "complete"
        except Exception as exc:  # noqa: BLE001 - isolate per-model failure
            result.status = "failed"
            result.error = f"{exc.__class__.__name__}: {exc}"
            log.warning("Model %s failed: %s", spec.key, exc, exc_info=True)
        results.append(result)

    emit(0.97, "Ranking results")
    higher_better = METRIC_DIRECTION.get(primary_metric, True)
    completed = [r for r in results if r.status == "complete" and r.primary_score is not None]
    completed.sort(key=lambda r: r.primary_score, reverse=higher_better)
    ranks = {r.algorithm_key: i + 1 for i, r in enumerate(completed)}

    # Does the held-out split agree with cross-validation about the winner?
    holdout_ranked = [r for r in completed if r.holdout_score is not None]
    holdout_ranked.sort(key=lambda r: r.holdout_score, reverse=higher_better)
    ranking_agreement = {
        "cv_winner": completed[0].algorithm_key if completed else None,
        "holdout_winner": holdout_ranked[0].algorithm_key if holdout_ranked else None,
        "agree": bool(completed and holdout_ranked
                      and completed[0].algorithm_key == holdout_ranked[0].algorithm_key),
    }

    emit(1.0, "Complete")
    duration_ms = int((time.perf_counter() - started) * 1000)

    return {
        "primary_metric": primary_metric,
        "primary_metric_reason": primary_reason,
        "higher_is_better": higher_better,
        "selection_basis": "cross_validation",
        "ranking_agreement": ranking_agreement,
        "task": task,
        "cv_folds": effective_folds,
        "requested_cv_folds": cv_folds,
        "random_seed": seed,
        "n_train_rows": int(len(data.X_train)),
        "n_test_rows": int(len(data.X_test)),
        "n_features_in": int(len(data.numeric_features) + len(data.categorical_features)),
        "class_labels": data.class_labels,
        "preprocessing": data.preprocessing,
        "sampled_from": data.sampled_from,
        "duration_ms": duration_ms,
        "ranks": ranks,
        "results": results,
        "winner": completed[0].algorithm_key if completed else None,
        "n_completed": len(completed),
        "n_failed": sum(1 for r in results if r.status == "failed"),
        "n_skipped": sum(1 for r in results if r.status == "skipped"),
    }


def _confusion(y_true, y_pred, n_classes: int) -> list[list[int]]:
    from sklearn.metrics import confusion_matrix

    return confusion_matrix(y_true, y_pred, labels=list(range(n_classes))).tolist()


def _roc_points(y_true, scores, max_points: int = 60) -> list[dict]:
    from sklearn.metrics import roc_curve

    try:
        fpr, tpr, _ = roc_curve(y_true, scores)
    except ValueError:
        return []
    step = max(1, len(fpr) // max_points)
    return [{"fpr": round(float(fpr[i]), 5), "tpr": round(float(tpr[i]), 5)} for i in range(0, len(fpr), step)]


def _residual_sample(y_true, y_pred, max_points: int = 300) -> list[dict]:
    y_true = np.asarray(y_true, dtype=float)
    y_pred = np.asarray(y_pred, dtype=float)
    idx = np.arange(len(y_true))
    if len(idx) > max_points:
        idx = np.random.default_rng(0).choice(idx, size=max_points, replace=False)
    return [{"actual": round(float(y_true[i]), 6), "predicted": round(float(y_pred[i]), 6)} for i in idx]


def _feature_importance(pipeline, data: PreparedData, top_k: int = 15) -> list[dict]:
    """Extract native importances/coefficients when the estimator exposes them."""
    try:
        model = pipeline.named_steps["model"]
        pre = pipeline.named_steps["preprocess"]
        names = list(pre.get_feature_names_out())
    except (KeyError, AttributeError, ValueError):
        return []

    values = None
    kind = ""
    if hasattr(model, "feature_importances_"):
        values = np.asarray(model.feature_importances_, dtype=float)
        kind = "impurity_importance"
    elif hasattr(model, "coef_"):
        coef = np.asarray(model.coef_, dtype=float)
        values = np.abs(coef).mean(axis=0) if coef.ndim > 1 else np.abs(coef)
        kind = "absolute_coefficient"
    if values is None or len(values) != len(names):
        return []

    order = np.argsort(values)[::-1][:top_k]
    total = float(values.sum()) or 1.0
    return [
        {"feature": str(names[i]), "value": round(float(values[i]), 6),
         "share": round(float(values[i]) / total, 6), "kind": kind}
        for i in order if values[i] > 0
    ]
