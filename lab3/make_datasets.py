"""Deterministic dataset generation for CS 413 Lab 3 verification.

Run from the repo root: python lab3/make_datasets.py [--large-rows N] [--large-cols N]

All generators use fixed seeds so the files are reproducible. Output goes to
lab3/data/.
"""
from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import pandas as pd

OUT_DIR = Path(__file__).resolve().parent / "data"


def make_breast_cancer() -> pd.DataFrame:
    from sklearn.datasets import load_breast_cancer

    data = load_breast_cancer(as_frame=True)
    frame = data.frame.copy()
    frame = frame.rename(columns={"target": "diagnosis"})
    # sklearn's target: 0 = malignant, 1 = benign (see data.target_names order).
    frame["diagnosis"] = frame["diagnosis"].map({0: "malignant", 1: "benign"})
    return frame


def make_breast_cancer_leak(breast_cancer: pd.DataFrame) -> pd.DataFrame:
    frame = breast_cancer.copy()
    frame["diagnosis_code"] = (frame["diagnosis"] == "malignant").astype(int)
    return frame


def make_regression_leak(n: int = 1000) -> pd.DataFrame:
    # Mirrors backend/tests/test_profiling.py::
    # test_leakage_is_detected_when_a_feature_copies_the_target, scaled to
    # n=1000 with three noise features instead of one.
    rng = np.random.default_rng(9)
    outcome = rng.normal(size=n)
    frame = pd.DataFrame({
        "noise_1": rng.normal(size=n),
        "noise_2": rng.normal(size=n),
        "noise_3": rng.normal(size=n),
        "leaky_copy": outcome * 1.0001,
        "outcome": outcome,
    })
    return frame


def make_large_synthetic(n_rows: int, n_cols: int) -> pd.DataFrame:
    """A binary classification dataset sized to make the full pipeline take a
    while (profiling + 5-fold CV across several candidate algorithms), so
    TC-08 can restart the backend mid-run. Row/col counts are recorded in
    RESULTS.md alongside the TC-01 duration used to calibrate them."""
    rng = np.random.default_rng(42)
    n_informative = max(4, n_cols // 4)
    weights = rng.normal(size=n_informative)
    informative = rng.normal(size=(n_rows, n_informative))
    logits = informative @ weights
    prob = 1 / (1 + np.exp(-logits))
    label = (rng.random(n_rows) < prob).astype(int)

    data = {f"informative_{i}": informative[:, i] for i in range(n_informative)}
    n_noise = n_cols - n_informative
    for i in range(n_noise):
        data[f"noise_{i}"] = rng.normal(size=n_rows)
    frame = pd.DataFrame(data)
    frame["target"] = label
    return frame


def write_large_synthetic(frame: pd.DataFrame, path: Path) -> None:
    # Rounded to 4 decimal places: this dataset only needs to be large and
    # slow to analyze, not numerically exact, and GitHub rejects files over
    # 100 MB - full float64 precision would blow well past that.
    frame.to_csv(path, index=False, float_format="%.4f")


def make_header_only() -> str:
    return "a,b,c\n"


def make_script() -> str:
    return 'print("hello")\n'


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--large-rows", type=int, default=60_000)
    parser.add_argument("--large-cols", type=int, default=30)
    args = parser.parse_args()

    OUT_DIR.mkdir(parents=True, exist_ok=True)

    bc = make_breast_cancer()
    bc.to_csv(OUT_DIR / "breast_cancer.csv", index=False)

    bc_leak = make_breast_cancer_leak(bc)
    bc_leak.to_csv(OUT_DIR / "breast_cancer_leak.csv", index=False)

    reg_leak = make_regression_leak(n=1000)
    reg_leak.to_csv(OUT_DIR / "regression_leak.csv", index=False)

    large = make_large_synthetic(args.large_rows, args.large_cols)
    write_large_synthetic(large, OUT_DIR / "large_synthetic.csv")

    (OUT_DIR / "header_only.csv").write_text(make_header_only())
    (OUT_DIR / "script.py").write_text(make_script())

    print("Wrote datasets to", OUT_DIR)
    for name in ("breast_cancer.csv", "breast_cancer_leak.csv", "regression_leak.csv",
                 "large_synthetic.csv", "header_only.csv", "script.py"):
        path = OUT_DIR / name
        print(f"  {name}: {path.stat().st_size:,} bytes")
    print(f"large_synthetic.csv: {args.large_rows:,} rows x {args.large_cols} columns "
          "(see RESULTS.md for the TC-01 duration this was calibrated against)")


if __name__ == "__main__":
    main()
