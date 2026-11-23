"""Evidence capture: every request/response and SQL result lands on disk as
raw, unedited JSON/text under lab3/evidence/<TEST_ID>/, numbered in call order.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

LAB3_ROOT = Path(__file__).resolve().parent.parent
EVIDENCE_ROOT = LAB3_ROOT / "evidence"


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


class Recorder:
    """Numbers and saves every captured artifact for one test ID."""

    def __init__(self, test_id: str):
        self.test_id = test_id
        self.dir = EVIDENCE_ROOT / test_id
        self.dir.mkdir(parents=True, exist_ok=True)
        self._seq = 0

    def _next_path(self, label: str, ext: str) -> Path:
        self._seq += 1
        return self.dir / f"{self._seq:02d}_{label}.{ext}"

    def save_json(self, label: str, data: Any) -> Path:
        path = self._next_path(label, "json")
        path.write_text(json.dumps(data, indent=2, default=str, sort_keys=False))
        return path

    def save_text(self, label: str, text: str) -> Path:
        path = self._next_path(label, "txt")
        path.write_text(text)
        return path

    def note(self, label: str, message: str) -> Path:
        return self.save_text(label, f"{now_iso()} {message}\n")
