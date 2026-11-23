"""Playwright screenshot helpers for CS 413 Lab 3 evidence.

    from lab3.screenshots import ui, evidence_card, new_browser

    ui("A-01_start_analysis_api", "/projects/<id>/agents")
    evidence_card("C-04_compose_ps", "C-04", "docker compose ps", ["lab3/evidence/C/..."])
"""
from __future__ import annotations

import html
import json
from datetime import datetime, timezone
from pathlib import Path

from playwright.sync_api import sync_playwright

FRONTEND_BASE = "http://localhost:3000"
OUT_DIR = Path(__file__).resolve().parent / "screenshots"
LAB3_ROOT = Path(__file__).resolve().parent
_MAX_LINES = 150

_BASELINE_COMMIT = "21ab184"  # lab3 verification baseline; see RESULTS.md


def _browser():
    pw = sync_playwright().start()
    browser = pw.chromium.launch()
    return pw, browser


def new_context(browser):
    return browser.new_context(viewport={"width": 1440, "height": 900}, device_scale_factor=2)


def ui(name: str, path: str, wait_text: str | None = None, *, click_selectors: list[str] | None = None,
       context=None) -> Path:
    """Screenshot a frontend route. If `context` is given, reuse it (e.g. a
    fresh, cookie-less context for TC-06); otherwise a new browser is launched
    and closed for this single screenshot."""
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    owns_browser = context is None
    pw = browser = None
    if owns_browser:
        pw, browser = _browser()
        context = new_context(browser)
    page = context.new_page()
    try:
        target = path if path.startswith("http") else f"{FRONTEND_BASE}{path}"
        page.goto(target, wait_until="networkidle", timeout=60000)
        page.wait_for_timeout(2000)
        if wait_text:
            page.get_by_text(wait_text).first.wait_for(timeout=30000)
        for selector in (click_selectors or []):
            page.locator(selector).first.click()
            page.wait_for_timeout(500)
        out_path = OUT_DIR / f"{name}.png"
        page.screenshot(path=str(out_path), full_page=True)
        return out_path
    finally:
        page.close()
        if owns_browser:
            context.close()
            browser.close()
            pw.stop()


def evidence_card(name: str, test_id: str, title: str, files: list[str]) -> Path:
    """Render a plain HTML page with verbatim file contents and screenshot it."""
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    captured_at = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")

    sections = []
    for rel in files:
        full = LAB3_ROOT.parent / rel if not Path(rel).is_absolute() else Path(rel)
        try:
            text = full.read_text(errors="replace")
        except OSError as exc:
            text = f"<could not read {rel}: {exc}>"
        lines = text.splitlines()
        truncated = len(lines) > _MAX_LINES
        shown = "\n".join(lines[:_MAX_LINES])
        note = f"\n\n[... truncated: showing first {_MAX_LINES} of {len(lines)} lines ...]" if truncated else ""
        sections.append(
            f"<h3>{html.escape(rel)}</h3><pre>{html.escape(shown)}{html.escape(note)}</pre>"
        )

    page_html = f"""<!doctype html>
<html><head><meta charset="utf-8"><title>{html.escape(test_id)}</title>
<style>
body {{ font-family: -apple-system, Segoe UI, sans-serif; margin: 24px; background: #fff; color: #111; }}
h1 {{ font-size: 18px; margin-bottom: 4px; }}
h2 {{ font-size: 13px; color: #555; font-weight: normal; margin-top: 0; }}
h3 {{ font-size: 13px; color: #333; margin: 20px 0 4px; }}
pre {{ background: #f6f6f6; border: 1px solid #ddd; padding: 10px; font-size: 12px;
       white-space: pre-wrap; word-break: break-word; }}
.meta {{ font-size: 12px; color: #666; margin-bottom: 16px; }}
</style></head>
<body>
<h1>Captured raw output - not edited</h1>
<h2>Test {html.escape(test_id)}: {html.escape(title)}</h2>
<div class="meta">Captured: {html.escape(captured_at)} | Baseline commit: {html.escape(_BASELINE_COMMIT)}</div>
{''.join(sections)}
</body></html>"""

    tmp_html = OUT_DIR / f"{name}.html"
    tmp_html.write_text(page_html)

    pw, browser = _browser()
    context = new_context(browser)
    page = context.new_page()
    try:
        page.goto(f"file://{tmp_html}", wait_until="load")
        out_path = OUT_DIR / f"{name}.png"
        page.screenshot(path=str(out_path), full_page=True)
        return out_path
    finally:
        page.close()
        context.close()
        browser.close()
        pw.stop()


if __name__ == "__main__":
    import sys

    if len(sys.argv) < 3:
        print("usage: screenshots.py ui <name> <path> [wait_text]\n"
              "       screenshots.py card <name> <test_id> <title> <file1> [file2 ...]")
        sys.exit(1)
    kind = sys.argv[1]
    if kind == "ui":
        name, path = sys.argv[2], sys.argv[3]
        wait_text = sys.argv[4] if len(sys.argv) > 4 else None
        print(ui(name, path, wait_text))
    elif kind == "card":
        name, test_id, title = sys.argv[2], sys.argv[3], sys.argv[4]
        files = sys.argv[5:]
        print(evidence_card(name, test_id, title, files))
    else:
        print(f"unknown kind: {kind}")
        sys.exit(1)
