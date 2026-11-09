"""Safe ingestion of untrusted user CSV files.

Uploaded datasets are treated as hostile input:
  * extension and MIME allow-list, no executable formats;
  * size capped before anything is parsed;
  * parsed with the C parser only - never `eval`, `pickle`, or `exec`;
  * formula-injection prefixes are neutralised when values are echoed back;
  * stored under a content-addressed name, never the client-supplied filename.
"""
from __future__ import annotations

import csv
import hashlib
import io
import re
from dataclasses import dataclass
from pathlib import Path

import pandas as pd

from ..config import settings
from ..errors import (
    DatasetTooLargeError,
    EmptyDatasetError,
    FileTooLargeError,
    InvalidFileError,
    UnsupportedFileTypeError,
)

ALLOWED_EXTENSIONS = {".csv", ".tsv"}
ALLOWED_CONTENT_TYPES = {
    "text/csv",
    "text/tab-separated-values",
    "text/plain",
    "application/csv",
    "application/vnd.ms-excel",  # what many browsers send for .csv
    "application/octet-stream",
    "",
}
# Anything that could be executed or that indicates a non-tabular payload.
BLOCKED_EXTENSIONS = {
    ".exe", ".sh", ".bat", ".cmd", ".com", ".dll", ".so", ".dylib", ".py", ".rb",
    ".js", ".mjs", ".php", ".pl", ".jar", ".msi", ".app", ".bin", ".pkl", ".pickle",
    ".joblib", ".npy", ".npz", ".html", ".htm", ".svg", ".xml", ".zip", ".gz",
}
_FORMULA_PREFIX = re.compile(r"^[=+\-@\t\r]")
_SAFE_NAME = re.compile(r"[^A-Za-z0-9._-]")


@dataclass
class LoadedDataset:
    frame: pd.DataFrame
    delimiter: str
    encoding: str
    truncated: bool
    total_rows_scanned: int


def sanitize_filename(name: str) -> str:
    """Strip path components and unsafe characters from a client filename."""
    base = Path(name or "dataset.csv").name
    base = _SAFE_NAME.sub("_", base).strip("._") or "dataset.csv"
    return base[:200]


def neutralize_cell(value):
    """Prevent CSV/spreadsheet formula injection when echoing values to clients."""
    if isinstance(value, str) and _FORMULA_PREFIX.match(value):
        return "'" + value
    return value


def validate_upload(filename: str, content_type: str, size_bytes: int) -> str:
    suffix = Path(sanitize_filename(filename)).suffix.lower()
    if suffix in BLOCKED_EXTENSIONS:
        raise UnsupportedFileTypeError(
            f"'{suffix}' files are not accepted. ALTAIR never executes uploaded content.",
            details={"extension": suffix},
        )
    if suffix not in ALLOWED_EXTENSIONS:
        raise UnsupportedFileTypeError(
            f"ALTAIR accepts {', '.join(sorted(ALLOWED_EXTENSIONS))} files; received '{suffix or 'no extension'}'.",
            details={"extension": suffix},
        )
    if content_type and content_type.split(";")[0].strip().lower() not in ALLOWED_CONTENT_TYPES:
        raise UnsupportedFileTypeError(
            f"Content type '{content_type}' is not a recognised tabular type.",
            details={"content_type": content_type},
        )
    max_bytes = settings.max_upload_mb * 1024 * 1024
    if size_bytes > max_bytes:
        raise FileTooLargeError(
            f"The file is {size_bytes / 1_048_576:.1f} MB; the limit is {settings.max_upload_mb} MB.",
            details={"size_bytes": size_bytes, "limit_bytes": max_bytes},
        )
    if size_bytes == 0:
        raise EmptyDatasetError("The uploaded file is empty (0 bytes).")
    return suffix


def hash_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def sniff_delimiter(sample: str, suffix: str) -> str:
    if suffix == ".tsv":
        return "\t"
    try:
        return csv.Sniffer().sniff(sample, delimiters=",;\t|").delimiter
    except csv.Error:
        # Fall back to whichever candidate appears most consistently in the header.
        first_line = sample.splitlines()[0] if sample.splitlines() else ""
        counts = {d: first_line.count(d) for d in [",", ";", "\t", "|"]}
        best = max(counts, key=counts.get)
        return best if counts[best] > 0 else ","


def decode_sample(raw: bytes) -> tuple[str, str]:
    for encoding in ("utf-8", "utf-8-sig", "latin-1"):
        try:
            return raw.decode(encoding), encoding
        except UnicodeDecodeError:
            continue
    raise InvalidFileError(
        "The file could not be decoded as UTF-8 or Latin-1, so it is not a text CSV.",
    )


def load_csv(path: str | Path, *, max_rows: int | None = None) -> LoadedDataset:
    """Load a stored CSV into a DataFrame with defensive limits."""
    path = Path(path)
    suffix = path.suffix.lower()
    with path.open("rb") as fh:
        head = fh.read(64_000)
    if not head.strip():
        raise EmptyDatasetError("The dataset file contains no data.")

    sample, encoding = decode_sample(head)
    delimiter = sniff_delimiter(sample, suffix)
    limit = max_rows or settings.profiling_sample_rows

    try:
        frame = pd.read_csv(
            path,
            sep=delimiter,
            encoding=encoding,
            engine="c",
            nrows=limit + 1,
            low_memory=False,
            skip_blank_lines=True,
            on_bad_lines="warn",
        )
    except pd.errors.EmptyDataError as exc:
        raise EmptyDatasetError("The CSV has no parsable rows or header.") from exc
    except pd.errors.ParserError as exc:
        raise InvalidFileError(
            f"The CSV could not be parsed: {exc}. Rows probably have inconsistent column counts.",
            details={"delimiter": delimiter},
        ) from exc
    except UnicodeDecodeError as exc:
        raise InvalidFileError("The file contains bytes that are not valid text.") from exc

    truncated = len(frame) > limit
    if truncated:
        frame = frame.iloc[:limit]

    if frame.empty:
        raise EmptyDatasetError(
            "The CSV has a header but no data rows.",
            details={"columns": [str(c) for c in frame.columns]},
        )
    if frame.shape[1] < 2:
        raise InvalidFileError(
            f"Only {frame.shape[1]} column was detected using delimiter '{delimiter}'. "
            "ALTAIR needs at least one feature and one target column.",
            details={"delimiter": delimiter, "columns": [str(c) for c in frame.columns]},
        )
    if len(frame) > settings.max_rows_hard_limit:
        raise DatasetTooLargeError(
            f"The dataset has more than {settings.max_rows_hard_limit:,} rows.",
        )

    frame.columns = [str(c).strip() for c in frame.columns]
    frame = _dedupe_columns(frame)
    return LoadedDataset(
        frame=frame,
        delimiter=delimiter,
        encoding=encoding,
        truncated=truncated,
        total_rows_scanned=len(frame),
    )


def _dedupe_columns(frame: pd.DataFrame) -> pd.DataFrame:
    seen: dict[str, int] = {}
    cols: list[str] = []
    for col in frame.columns:
        if col in seen:
            seen[col] += 1
            cols.append(f"{col}.{seen[col]}")
        else:
            seen[col] = 0
            cols.append(col)
    frame.columns = cols
    return frame


def peek_head(frame: pd.DataFrame, n: int = 20) -> dict:
    """A client-safe preview: values stringified, formulas neutralised."""
    head = frame.head(n)
    rows = []
    for _, row in head.iterrows():
        rows.append([None if pd.isna(v) else neutralize_cell(str(v)) for v in row.tolist()])
    return {"columns": [str(c) for c in head.columns], "rows": rows}


def stream_to_path(chunks: io.BufferedReader, dest: Path) -> int:
    dest.parent.mkdir(parents=True, exist_ok=True)
    total = 0
    with dest.open("wb") as out:
        for chunk in chunks:
            total += len(chunk)
            out.write(chunk)
    return total
