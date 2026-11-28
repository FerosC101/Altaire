"""Algorithm & library catalogue.

This is ALTAIR's ground truth about *what can be run*. It couples three things
that must never drift apart:

  1. researcher-facing metadata (strengths, weaknesses, requirements) used by
     the Research Agent;
  2. a deterministic suitability heuristic scored from the Dataset Profile,
     which anchors the Algorithm Selection Agent to evidence; and
  3. the estimator factory used by the Experiment Agent.

Adding a library means adding entries here plus an availability probe - nothing
else in the system needs to change.
"""
from __future__ import annotations

import importlib
import importlib.util
import logging
from dataclasses import dataclass, field
from functools import lru_cache
from typing import Any, Callable

CLASSIFICATION_TASKS = ("binary_classification", "multiclass_classification")
REGRESSION_TASKS = ("regression",)


# --------------------------------------------------------------------------- #
# Library registry
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class LibrarySpec:
    key: str
    name: str
    module: str
    homepage: str
    rationale: str


LIBRARIES: dict[str, LibrarySpec] = {
    "scikit-learn": LibrarySpec(
        key="scikit-learn",
        name="Scikit-learn",
        module="sklearn",
        homepage="https://scikit-learn.org/stable/",
        rationale=(
            "Mature, uniformly-tested reference implementations with a consistent estimator API, "
            "built-in cross-validation and pipeline support for tabular supervised learning."
        ),
    ),
    "xgboost": LibrarySpec(
        key="xgboost",
        name="XGBoost",
        module="xgboost",
        homepage="https://xgboost.readthedocs.io/",
        rationale=(
            "Regularised gradient-boosted trees with native sparse/missing-value handling, "
            "histogram-based split finding and strong empirical results on tabular data."
        ),
    ),
}


@lru_cache(maxsize=None)
def library_available(key: str) -> bool:
    """True only if the library actually imports.

    `find_spec` is not enough: a wheel can be installed and still fail to load
    (XGBoost, for example, needs libomp on macOS). ALTAIR must know whether a
    library can really run, because the alternative is reporting a candidate as
    available and then failing mid-experiment.
    """
    spec = LIBRARIES.get(key)
    if spec is None:
        return False
    if importlib.util.find_spec(spec.module) is None:
        return False
    try:
        importlib.import_module(spec.module)
    except Exception as exc:  # noqa: BLE001 - a broken install is an unavailable library
        logging.getLogger("altair.algorithms").warning(
            "%s is installed but could not be imported (%s: %s); "
            "its algorithms will be reported as unavailable.",
            spec.name, exc.__class__.__name__, exc,
        )
        return False
    return True


def library_unavailable_reason(key: str) -> str:
    """Human-readable explanation for why a library cannot be used."""
    spec = LIBRARIES.get(key)
    if spec is None:
        return f"'{key}' is not a library ALTAIR knows about."
    if importlib.util.find_spec(spec.module) is None:
        return (f"The {spec.name} package is not installed. "
                f"Install it with: pip install {spec.module}")
    try:
        importlib.import_module(spec.module)
    except Exception as exc:  # noqa: BLE001
        return f"{spec.name} is installed but fails to load: {exc.__class__.__name__}: {exc}"
    return ""


def library_status() -> list[dict]:
    return [
        {
            "key": lib.key,
            "name": lib.name,
            "module": lib.module,
            "homepage": lib.homepage,
            "available": library_available(lib.key),
            "unavailable_reason": library_unavailable_reason(lib.key),
            "rationale": lib.rationale,
        }
        for lib in LIBRARIES.values()
    ]


# --------------------------------------------------------------------------- #
# Algorithm specifications
# --------------------------------------------------------------------------- #
@dataclass(frozen=True)
class AlgorithmSpec:
    key: str
    name: str
    family: str
    library: str
    estimator_path: str
    tasks: tuple[str, ...]
    # Capability profile, used by both the heuristic scorer and the Research Agent.
    handles_missing_natively: bool = False
    requires_scaling: bool = False
    requires_dense_encoding: bool = True
    captures_nonlinearity: bool = False
    captures_interactions: bool = False
    robust_to_outliers: bool = False
    interpretability: str = "medium"           # high | medium | low
    training_cost: str = "medium"              # very_low | low | medium | high
    scales_to_rows: int = 1_000_000
    scales_to_features: int = 5_000
    supports_class_weight: bool = False
    supports_probability: bool = True
    min_rows: int = 30
    strengths: tuple[str, ...] = ()
    weaknesses: tuple[str, ...] = ()
    data_requirements: tuple[str, ...] = ()
    preprocessing: tuple[str, ...] = ()
    compute_notes: str = ""
    hyperparameters: dict[str, Any] = field(default_factory=dict)


_C = CLASSIFICATION_TASKS
_R = REGRESSION_TASKS

CATALOG: dict[str, AlgorithmSpec] = {
    # ---------------- Linear / parametric ---------------- #
    "logistic_regression": AlgorithmSpec(
        key="logistic_regression", name="Logistic Regression", family="linear",
        library="scikit-learn", estimator_path="sklearn.linear_model.LogisticRegression", tasks=_C,
        requires_scaling=True, interpretability="high", training_cost="very_low",
        scales_to_rows=2_000_000, supports_class_weight=True, min_rows=30,
        strengths=("Calibrated probability estimates", "Coefficients are directly interpretable",
                   "Strong, low-variance baseline on small samples",
                   "Trains in seconds and provides a floor every other model must beat"),
        weaknesses=("Assumes a linear decision boundary in feature space",
                    "Cannot represent feature interactions unless they are engineered",
                    "Sensitive to multicollinearity and to unscaled features"),
        data_requirements=("Numeric, scaled features", "Encoded categoricals", "No missing values"),
        preprocessing=("median imputation with missing indicator", "standard scaling", "one-hot encoding"),
        compute_notes="O(n*d) per iteration; negligible cost at this scale.",
        hyperparameters={"max_iter": 2000, "C": 1.0, "solver": "lbfgs"},
    ),
    "linear_regression": AlgorithmSpec(
        key="linear_regression", name="Linear Regression", family="linear",
        library="scikit-learn", estimator_path="sklearn.linear_model.LinearRegression", tasks=_R,
        requires_scaling=True, interpretability="high", training_cost="very_low",
        scales_to_rows=2_000_000, min_rows=30,
        strengths=("Closed-form solution and fully interpretable coefficients",
                   "Unbiased under a correctly specified linear model",
                   "The reference baseline for every regression problem"),
        weaknesses=("No regularisation, so it is unstable under multicollinearity",
                    "Cannot model nonlinearity or interactions",
                    "Highly sensitive to outliers because the loss is squared error"),
        data_requirements=("Numeric features", "No perfect collinearity", "No missing values"),
        preprocessing=("median imputation with missing indicator", "standard scaling", "one-hot encoding"),
        compute_notes="O(n*d^2) via least squares; trivial below a few thousand features.",
    ),
    "ridge_regression": AlgorithmSpec(
        key="ridge_regression", name="Ridge Regression", family="linear",
        library="scikit-learn", estimator_path="sklearn.linear_model.Ridge", tasks=_R,
        requires_scaling=True, interpretability="high", training_cost="very_low",
        scales_to_rows=2_000_000, min_rows=25,
        strengths=("L2 penalty stabilises coefficients under correlated features",
                   "Well behaved when features outnumber samples",
                   "Lower variance than ordinary least squares"),
        weaknesses=("Still a linear model", "Does not perform feature selection",
                    "Penalty strength must be tuned"),
        data_requirements=("Scaled numeric features",),
        preprocessing=("median imputation with missing indicator", "standard scaling", "one-hot encoding"),
        compute_notes="Same order as OLS with a regularisation path.",
        hyperparameters={"alpha": 1.0},
    ),
    "lasso_regression": AlgorithmSpec(
        key="lasso_regression", name="Lasso Regression", family="linear",
        library="scikit-learn", estimator_path="sklearn.linear_model.Lasso", tasks=_R,
        requires_scaling=True, interpretability="high", training_cost="low",
        scales_to_rows=1_000_000, min_rows=25,
        strengths=("L1 penalty performs embedded feature selection",
                   "Produces sparse, readable models in wide feature spaces",
                   "Effective when many features are irrelevant"),
        weaknesses=("Arbitrarily selects one of a group of correlated features",
                    "Can underfit when most features carry signal",
                    "Requires scaling for the penalty to be meaningful"),
        data_requirements=("Scaled numeric features",),
        preprocessing=("median imputation with missing indicator", "standard scaling", "one-hot encoding"),
        compute_notes="Coordinate descent; fast but iterative.",
        hyperparameters={"alpha": 0.001, "max_iter": 5000},
    ),
    "gaussian_naive_bayes": AlgorithmSpec(
        key="gaussian_naive_bayes", name="Gaussian Naive Bayes", family="probabilistic",
        library="scikit-learn", estimator_path="sklearn.naive_bayes.GaussianNB", tasks=_C,
        requires_scaling=False, interpretability="medium", training_cost="very_low",
        scales_to_rows=5_000_000, min_rows=20,
        strengths=("Trains in a single pass over the data",
                   "Works surprisingly well with very few samples",
                   "Naturally multiclass"),
        weaknesses=("Assumes conditional independence of features, rarely true in tabular data",
                    "Assumes per-class Gaussian likelihoods",
                    "Probabilities are typically poorly calibrated"),
        data_requirements=("Numeric features", "No missing values"),
        preprocessing=("median imputation with missing indicator", "one-hot encoding"),
        compute_notes="O(n*d) single pass; the cheapest option in the catalogue.",
    ),

    # ---------------- Distance / kernel ---------------- #
    "svm_classifier": AlgorithmSpec(
        key="svm_classifier", name="Support Vector Machine (RBF)", family="kernel",
        library="scikit-learn", estimator_path="sklearn.svm.SVC", tasks=_C,
        requires_scaling=True, captures_nonlinearity=True, interpretability="low",
        training_cost="high", scales_to_rows=20_000, scales_to_features=1_000,
        supports_class_weight=True, min_rows=40,
        strengths=("Effective nonlinear boundaries via the RBF kernel",
                   "Strong in high-dimensional, low-sample regimes",
                   "Margin maximisation gives good generalisation on clean data"),
        weaknesses=("Training is between quadratic and cubic in sample count",
                    "Requires careful scaling and C/gamma tuning",
                    "No native probability output; Platt scaling adds cost"),
        data_requirements=("Scaled numeric features", "Moderate sample size (<= ~20k rows)"),
        preprocessing=("median imputation with missing indicator", "standard scaling", "one-hot encoding"),
        compute_notes="O(n^2)-O(n^3). Impractical beyond roughly 20,000 rows.",
        hyperparameters={"kernel": "rbf", "C": 1.0, "gamma": "scale"},
    ),
    "svr": AlgorithmSpec(
        key="svr", name="Support Vector Regressor (RBF)", family="kernel",
        library="scikit-learn", estimator_path="sklearn.svm.SVR", tasks=_R,
        requires_scaling=True, captures_nonlinearity=True, interpretability="low",
        training_cost="high", scales_to_rows=20_000, scales_to_features=1_000,
        supports_probability=False, min_rows=40,
        strengths=("Epsilon-insensitive loss ignores small errors",
                   "Models smooth nonlinear relationships",
                   "Robust in high-dimensional spaces"),
        weaknesses=("Poor scaling in sample count", "Requires scaling of both X and y",
                    "Opaque predictions"),
        data_requirements=("Scaled numeric features", "Moderate sample size"),
        preprocessing=("median imputation with missing indicator", "standard scaling", "one-hot encoding"),
        compute_notes="O(n^2)-O(n^3), same envelope as SVC.",
        hyperparameters={"kernel": "rbf", "C": 1.0},
    ),
    "knn_classifier": AlgorithmSpec(
        key="knn_classifier", name="K-Nearest Neighbours", family="instance",
        library="scikit-learn", estimator_path="sklearn.neighbors.KNeighborsClassifier", tasks=_C,
        requires_scaling=True, captures_nonlinearity=True, interpretability="medium",
        training_cost="low", scales_to_rows=50_000, scales_to_features=50, min_rows=40,
        strengths=("Non-parametric: no assumption about the decision boundary",
                   "Zero training cost", "Locally adaptive on dense, well-scaled data"),
        weaknesses=("Degrades badly with dimensionality (curse of dimensionality)",
                    "Prediction cost grows with the training set",
                    "Extremely sensitive to feature scaling and to irrelevant features"),
        data_requirements=("Scaled numeric features", "Low feature count", "Few irrelevant features"),
        preprocessing=("median imputation with missing indicator", "standard scaling", "one-hot encoding"),
        compute_notes="Training is free; inference is O(n*d) per query without an index.",
        hyperparameters={"n_neighbors": 5, "weights": "distance"},
    ),
    "knn_regressor": AlgorithmSpec(
        key="knn_regressor", name="K-Nearest Neighbours Regressor", family="instance",
        library="scikit-learn", estimator_path="sklearn.neighbors.KNeighborsRegressor", tasks=_R,
        requires_scaling=True, captures_nonlinearity=True, interpretability="medium",
        training_cost="low", scales_to_rows=50_000, scales_to_features=50, min_rows=40,
        strengths=("Non-parametric local averaging", "No training phase",
                   "Captures local structure that linear models miss"),
        weaknesses=("Curse of dimensionality", "Cannot extrapolate beyond the training range",
                    "Sensitive to scaling and outliers"),
        data_requirements=("Scaled numeric features", "Low feature count"),
        preprocessing=("median imputation with missing indicator", "standard scaling", "one-hot encoding"),
        compute_notes="Inference-heavy; memory grows with the training set.",
        hyperparameters={"n_neighbors": 5, "weights": "distance"},
    ),

    # ---------------- Trees & ensembles ---------------- #
    "decision_tree_classifier": AlgorithmSpec(
        key="decision_tree_classifier", name="Decision Tree", family="tree",
        library="scikit-learn", estimator_path="sklearn.tree.DecisionTreeClassifier", tasks=_C,
        captures_nonlinearity=True, captures_interactions=True, robust_to_outliers=True,
        interpretability="high", training_cost="low", supports_class_weight=True, min_rows=30,
        strengths=("Fully inspectable decision path", "Handles mixed feature scales without preprocessing",
                   "Captures interactions automatically"),
        weaknesses=("High variance: small data changes reshape the tree",
                    "Overfits without depth or leaf-size constraints",
                    "Piecewise-constant predictions"),
        data_requirements=("Encoded categoricals",),
        preprocessing=("median imputation with missing indicator", "one-hot encoding"),
        compute_notes="O(n*d*log n); very fast.",
        hyperparameters={"max_depth": 12, "min_samples_leaf": 2},
    ),
    "decision_tree_regressor": AlgorithmSpec(
        key="decision_tree_regressor", name="Decision Tree Regressor", family="tree",
        library="scikit-learn", estimator_path="sklearn.tree.DecisionTreeRegressor", tasks=_R,
        captures_nonlinearity=True, captures_interactions=True, robust_to_outliers=True,
        interpretability="high", training_cost="low", supports_probability=False, min_rows=30,
        strengths=("Interpretable splits", "No scaling required", "Captures nonlinear thresholds"),
        weaknesses=("High variance", "Step-function predictions", "Cannot extrapolate"),
        data_requirements=("Encoded categoricals",),
        preprocessing=("median imputation with missing indicator", "one-hot encoding"),
        compute_notes="O(n*d*log n).",
        hyperparameters={"max_depth": 12, "min_samples_leaf": 2},
    ),
    "random_forest_classifier": AlgorithmSpec(
        key="random_forest_classifier", name="Random Forest", family="bagging_ensemble",
        library="scikit-learn", estimator_path="sklearn.ensemble.RandomForestClassifier", tasks=_C,
        captures_nonlinearity=True, captures_interactions=True, robust_to_outliers=True,
        interpretability="medium", training_cost="medium", scales_to_rows=500_000,
        supports_class_weight=True, min_rows=50,
        strengths=("Strong out-of-the-box accuracy with almost no tuning",
                   "Bagging suppresses the variance of individual trees",
                   "Handles mixed feature types and outliers without scaling",
                   "Provides impurity- and permutation-based feature importance"),
        weaknesses=("Larger memory footprint than a single model",
                    "Impurity importances are biased toward high-cardinality features",
                    "Usually a step behind tuned gradient boosting on tabular benchmarks"),
        data_requirements=("Encoded categoricals", "No missing values in scikit-learn's implementation"),
        preprocessing=("median imputation with missing indicator", "one-hot encoding"),
        compute_notes="Embarrassingly parallel across trees; linear in the number of estimators.",
        hyperparameters={"n_estimators": 300, "min_samples_leaf": 1, "n_jobs": -1},
    ),
    "random_forest_regressor": AlgorithmSpec(
        key="random_forest_regressor", name="Random Forest Regressor", family="bagging_ensemble",
        library="scikit-learn", estimator_path="sklearn.ensemble.RandomForestRegressor", tasks=_R,
        captures_nonlinearity=True, captures_interactions=True, robust_to_outliers=True,
        interpretability="medium", training_cost="medium", scales_to_rows=500_000,
        supports_probability=False, min_rows=50,
        strengths=("Low-variance nonlinear regressor requiring little tuning",
                   "Robust to outliers and skewed features", "Parallel training"),
        weaknesses=("Cannot extrapolate beyond the observed target range",
                    "Memory-heavy for large forests", "Less accurate than tuned boosting on many tasks"),
        data_requirements=("Encoded categoricals",),
        preprocessing=("median imputation with missing indicator", "one-hot encoding"),
        compute_notes="Parallel across trees.",
        hyperparameters={"n_estimators": 300, "n_jobs": -1},
    ),
    "extra_trees_classifier": AlgorithmSpec(
        key="extra_trees_classifier", name="Extremely Randomised Trees", family="bagging_ensemble",
        library="scikit-learn", estimator_path="sklearn.ensemble.ExtraTreesClassifier", tasks=_C,
        captures_nonlinearity=True, captures_interactions=True, robust_to_outliers=True,
        interpretability="medium", training_cost="medium", scales_to_rows=500_000,
        supports_class_weight=True, min_rows=50,
        strengths=("Randomised split thresholds reduce variance further than bagging alone",
                   "Faster to train than Random Forest", "Strong on noisy features"),
        weaknesses=("Higher bias than Random Forest", "Less interpretable", "Still needs many trees"),
        data_requirements=("Encoded categoricals",),
        preprocessing=("median imputation with missing indicator", "one-hot encoding"),
        compute_notes="Cheaper splits than Random Forest at equal tree count.",
        hyperparameters={"n_estimators": 300, "n_jobs": -1},
    ),
    "hist_gradient_boosting_classifier": AlgorithmSpec(
        key="hist_gradient_boosting_classifier", name="Histogram Gradient Boosting",
        family="boosting_ensemble", library="scikit-learn",
        estimator_path="sklearn.ensemble.HistGradientBoostingClassifier", tasks=_C,
        handles_missing_natively=True, captures_nonlinearity=True, captures_interactions=True,
        robust_to_outliers=True, interpretability="low", training_cost="medium",
        scales_to_rows=1_000_000, min_rows=60,
        strengths=("Histogram binning gives near-linear scaling in sample count",
                   "Native missing-value handling with learned default directions",
                   "Sequential boosting corrects the residual errors of earlier trees",
                   "Competitive with XGBoost without an extra dependency"),
        weaknesses=("Opaque compared with a single tree", "More hyperparameters to tune",
                    "Can overfit small datasets without early stopping"),
        data_requirements=("Encoded categoricals",),
        preprocessing=("one-hot encoding",),
        compute_notes="O(n*d) per boosting round after binning.",
        hyperparameters={"max_iter": 300, "learning_rate": 0.1, "early_stopping": "auto"},
    ),
    "hist_gradient_boosting_regressor": AlgorithmSpec(
        key="hist_gradient_boosting_regressor", name="Histogram Gradient Boosting Regressor",
        family="boosting_ensemble", library="scikit-learn",
        estimator_path="sklearn.ensemble.HistGradientBoostingRegressor", tasks=_R,
        handles_missing_natively=True, captures_nonlinearity=True, captures_interactions=True,
        robust_to_outliers=True, interpretability="low", training_cost="medium",
        scales_to_rows=1_000_000, supports_probability=False, min_rows=60,
        strengths=("State-of-the-art accuracy on tabular regression",
                   "Native missing-value support", "Scales near-linearly with rows"),
        weaknesses=("Low interpretability", "Needs early stopping on small data",
                    "Sensitive to learning-rate / depth interaction"),
        data_requirements=("Encoded categoricals",),
        preprocessing=("one-hot encoding",),
        compute_notes="Histogram-based; the fastest boosting option in scikit-learn.",
        hyperparameters={"max_iter": 300, "learning_rate": 0.1, "early_stopping": "auto"},
    ),
    "gradient_boosting_regressor": AlgorithmSpec(
        key="gradient_boosting_regressor", name="Gradient Boosting Regressor",
        family="boosting_ensemble", library="scikit-learn",
        estimator_path="sklearn.ensemble.GradientBoostingRegressor", tasks=_R,
        captures_nonlinearity=True, captures_interactions=True, robust_to_outliers=True,
        interpretability="low", training_cost="high", scales_to_rows=100_000,
        supports_probability=False, min_rows=50,
        strengths=("Classic stage-wise boosting with well-understood behaviour",
                   "Strong accuracy on small to medium datasets",
                   "Supports robust loss functions such as Huber"),
        weaknesses=("Strictly sequential, so training is slow on large data",
                    "Sensitive to the learning-rate / n_estimators trade-off",
                    "Superseded by histogram-based implementations at scale"),
        data_requirements=("Encoded categoricals",),
        preprocessing=("median imputation with missing indicator", "one-hot encoding"),
        compute_notes="Sequential trees; noticeably slower than histogram boosting.",
        hyperparameters={"n_estimators": 200, "learning_rate": 0.1},
    ),

    # ---------------- XGBoost ---------------- #
    "xgboost_classifier": AlgorithmSpec(
        key="xgboost_classifier", name="XGBoost", family="boosting_ensemble",
        library="xgboost", estimator_path="xgboost.XGBClassifier", tasks=_C,
        handles_missing_natively=True, captures_nonlinearity=True, captures_interactions=True,
        robust_to_outliers=True, interpretability="low", training_cost="medium",
        scales_to_rows=5_000_000, supports_class_weight=True, min_rows=60,
        strengths=("Consistently top-tier on tabular benchmarks",
                   "L1/L2 regularisation on leaf weights controls overfitting directly",
                   "Native sparsity-aware handling of missing values",
                   "scale_pos_weight addresses class imbalance without resampling"),
        weaknesses=("Many interacting hyperparameters", "Opaque without SHAP-style attribution",
                    "Can overfit small datasets if left unregularised",
                    "Adds a compiled third-party dependency"),
        data_requirements=("Numeric feature matrix", "Encoded categoricals"),
        preprocessing=("one-hot encoding",),
        compute_notes="Histogram tree method with multithreaded split finding.",
        hyperparameters={"n_estimators": 400, "learning_rate": 0.1, "max_depth": 6,
                         "subsample": 0.9, "colsample_bytree": 0.9, "tree_method": "hist"},
    ),
    "xgboost_regressor": AlgorithmSpec(
        key="xgboost_regressor", name="XGBoost Regressor", family="boosting_ensemble",
        library="xgboost", estimator_path="xgboost.XGBRegressor", tasks=_R,
        handles_missing_natively=True, captures_nonlinearity=True, captures_interactions=True,
        robust_to_outliers=True, interpretability="low", training_cost="medium",
        scales_to_rows=5_000_000, supports_probability=False, min_rows=60,
        strengths=("Leading accuracy on tabular regression",
                   "Explicit regularisation terms", "Native missing-value routing",
                   "Efficient multithreaded training"),
        weaknesses=("Hyperparameter-sensitive", "Low interpretability",
                    "Cannot extrapolate beyond the training target range"),
        data_requirements=("Numeric feature matrix",),
        preprocessing=("one-hot encoding",),
        compute_notes="Histogram tree method; scales to millions of rows.",
        hyperparameters={"n_estimators": 400, "learning_rate": 0.1, "max_depth": 6,
                         "subsample": 0.9, "colsample_bytree": 0.9, "tree_method": "hist"},
    ),
}


def for_task(task: str, *, only_available: bool = True) -> list[AlgorithmSpec]:
    specs = [s for s in CATALOG.values() if task in s.tasks]
    if only_available:
        specs = [s for s in specs if library_available(s.library)]
    return specs


def get(key: str) -> AlgorithmSpec | None:
    return CATALOG.get(key)


# --------------------------------------------------------------------------- #
# Deterministic suitability scoring
# --------------------------------------------------------------------------- #
def score_algorithm(spec: AlgorithmSpec, profile: dict) -> dict:
    """Score an algorithm against the Dataset Profile using explicit rules.

    Returns a suitability score in [0, 1] with the signed reasons that produced
    it. This is what keeps candidate generation evidence-based: the LLM may
    argue about the ordering, but it starts from these numbers.
    """
    rows = int(profile.get("rows") or 0)
    n_features = int(profile.get("usable_feature_count") or profile.get("features") or 1)
    missing_ratio = float(profile.get("missing_ratio") or 0.0)
    imbalance = profile.get("imbalance") or {}
    imbalance_ratio = float(imbalance.get("ratio") or 1.0)
    high_card = profile.get("high_cardinality_features") or []
    n_categorical = int(profile.get("categorical_features") or 0)
    samples_per_feature = float(profile.get("samples_per_feature") or (rows / max(n_features, 1)))
    strong_pairs = profile.get("strong_feature_pairs") or []
    relationships = profile.get("target_relationships") or []

    score = 0.55
    pros: list[str] = []
    cons: list[str] = []

    def bump(delta: float, message: str) -> None:
        nonlocal score
        score += delta
        (pros if delta > 0 else cons).append(message)

    # --- Sample size vs. model capacity ---
    if rows < spec.min_rows:
        bump(-0.30, f"Only {rows:,} rows, below the {spec.min_rows} this algorithm needs to be stable.")
    if rows < 1_000:
        if spec.family in ("linear", "probabilistic"):
            bump(0.12, f"Low-variance {spec.family} models are well matched to a {rows:,}-row sample.")
        elif spec.family == "boosting_ensemble":
            bump(-0.08, f"Boosting can overfit a {rows:,}-row sample without early stopping.")
    elif rows > 100_000:
        if spec.family in ("kernel", "instance"):
            bump(-0.25, f"{spec.name} scales poorly to {rows:,} rows "
                        f"(practical ceiling ~{spec.scales_to_rows:,}).")
        elif spec.family == "boosting_ensemble":
            bump(0.10, f"Histogram/boosting implementations handle {rows:,} rows efficiently.")
    if rows > spec.scales_to_rows:
        bump(-0.22, f"Dataset size ({rows:,} rows) exceeds this algorithm's practical ceiling "
                    f"({spec.scales_to_rows:,}).")

    # --- Dimensionality ---
    if n_features > spec.scales_to_features:
        bump(-0.15, f"{n_features} features exceed the {spec.scales_to_features} this algorithm handles well.")
    if samples_per_feature < 10:
        if spec.family == "linear" and spec.key in ("ridge_regression", "lasso_regression", "logistic_regression"):
            bump(0.14, f"Regularised linear models are the right response to only "
                       f"{samples_per_feature:.1f} rows per feature.")
        elif spec.family in ("tree", "boosting_ensemble"):
            bump(-0.10, f"High-capacity model with only {samples_per_feature:.1f} rows per feature "
                        "risks overfitting.")
    if n_features > 40 and spec.family == "instance":
        bump(-0.20, f"Distance-based methods degrade in {n_features}-dimensional space "
                    "(curse of dimensionality).")

    # --- Missing values ---
    if missing_ratio > 0.05:
        if spec.handles_missing_natively:
            bump(0.12, f"Handles the {missing_ratio:.1%} missing cells natively, avoiding imputation bias.")
        else:
            bump(-0.06, f"Requires imputation for {missing_ratio:.1%} missing cells, which injects "
                        "assumptions into the feature distribution.")

    # --- Nonlinearity evidence ---
    linear_signal = [r for r in relationships if r.get("statistic") == "pearson_r"]
    if linear_signal:
        best_linear = max(abs(r["value"]) for r in linear_signal)
        if best_linear < 0.3 and spec.captures_nonlinearity:
            bump(0.12, f"Strongest linear feature-target correlation is only {best_linear:.2f}; "
                       "a nonlinear model is more likely to find structure.")
        elif best_linear > 0.7 and spec.family == "linear":
            bump(0.12, f"A linear relationship of r={best_linear:.2f} is already present, "
                       "so a linear model may suffice.")

    # --- Categorical structure ---
    if high_card and spec.requires_dense_encoding and spec.family in ("linear", "instance", "kernel"):
        bump(-0.12, f"{len(high_card)} high-cardinality categorical feature(s) would explode the "
                    "one-hot feature space this algorithm depends on.")
    elif high_card and spec.family in ("tree", "bagging_ensemble", "boosting_ensemble"):
        bump(0.06, "Tree-based splitting copes with encoded high-cardinality categoricals better than "
                   "distance- or coefficient-based models.")
    if n_categorical > 0 and spec.captures_interactions:
        bump(0.04, f"Captures interactions among the {n_categorical} categorical feature(s) automatically.")

    # --- Imbalance ---
    if imbalance_ratio >= 3:
        if spec.supports_class_weight:
            bump(0.10, f"Supports class weighting, which directly addresses the {imbalance_ratio:.1f}:1 "
                       "class imbalance.")
        else:
            bump(-0.10, f"No class-weighting mechanism for a {imbalance_ratio:.1f}:1 imbalance; the "
                        "majority class will dominate the loss.")

    # --- Collinearity & outliers ---
    if strong_pairs and spec.family == "linear" and spec.key in ("linear_regression",):
        bump(-0.12, f"{len(strong_pairs)} strongly collinear feature pair(s) destabilise unregularised "
                    "least-squares coefficients.")
    elif strong_pairs and spec.key in ("ridge_regression",):
        bump(0.08, "L2 regularisation is the standard remedy for the collinearity detected in this dataset.")

    outlier_heavy = sum(
        1 for c in (profile.get("_column_outliers") or [])
        if (c or {}).get("ratio", 0) > 0.05
    )
    if outlier_heavy >= 3 and spec.robust_to_outliers:
        bump(0.06, f"Tree-based splits are insensitive to the outliers found in {outlier_heavy} feature(s).")
    elif outlier_heavy >= 3 and not spec.robust_to_outliers:
        bump(-0.08, f"Squared-error / distance objectives are distorted by outliers in {outlier_heavy} feature(s).")

    # --- Interpretability preference for tiny data ---
    if rows < 300 and spec.interpretability == "high":
        bump(0.06, "With very few rows, an interpretable model is easier to validate than a black box.")

    score = max(0.02, min(0.99, score))
    return {
        "algorithm": spec.key,
        "name": spec.name,
        "library": spec.library,
        "family": spec.family,
        "suitability": round(score, 4),
        "supporting_reasons": pros,
        "limiting_reasons": cons,
    }


def rank_candidates(profile: dict, task: str, *, top_k: int = 6) -> list[dict]:
    """Deterministic candidate ranking for a task, best first."""
    specs = for_task(task)
    scored = [score_algorithm(s, profile) for s in specs]
    scored.sort(key=lambda s: s["suitability"], reverse=True)

    # Keep the shortlist diverse: at most two members of the same family, and
    # always retain one interpretable baseline so the Skeptic can invoke it.
    selected: list[dict] = []
    family_counts: dict[str, int] = {}
    for cand in scored:
        if family_counts.get(cand["family"], 0) >= 2:
            continue
        selected.append(cand)
        family_counts[cand["family"]] = family_counts.get(cand["family"], 0) + 1
        if len(selected) >= top_k:
            break

    baseline_keys = {"logistic_regression", "linear_regression", "ridge_regression"}
    if not any(c["algorithm"] in baseline_keys for c in selected):
        baseline = next((c for c in scored if c["algorithm"] in baseline_keys), None)
        if baseline:
            selected = selected[: max(top_k - 1, 1)] + [baseline]
    return selected
