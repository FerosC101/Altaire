"""httpx-based ALTAIR API client that records every call as raw evidence."""
from __future__ import annotations

import time
from pathlib import Path
from typing import Any

import httpx

from .compose import API_BASE
from .evidence import Recorder, now_iso


class ApiClient:
    """A client identity (its own httpx.Client / cookie jar) against the API.

    Used both for the normal flows and, for TC-06, to model a second,
    unauthenticated browser that sends no cookies or headers from client A.
    """

    def __init__(self, recorder: Recorder, label: str = "client"):
        self.recorder = recorder
        self.label = label
        self._client = httpx.Client(timeout=60)

    def close(self) -> None:
        self._client.close()

    def _record(self, method: str, url: str, *, json_body: Any = None,
                form: dict | None = None, file_field: tuple[str, str] | None = None,
                response: httpx.Response | None = None, error: str | None = None,
                started: str = "", finished: str = "") -> dict:
        entry = {
            "client": self.label,
            "method": method,
            "url": url,
            "request_json": json_body,
            "request_form_fields": form,
            "request_file_field": {"field": file_field[0], "filename": file_field[1]} if file_field else None,
            "started_at": started,
            "finished_at": finished,
        }
        if response is not None:
            entry["status_code"] = response.status_code
            try:
                entry["response_json"] = response.json()
            except ValueError:
                entry["response_text"] = response.text[:4000]
        if error:
            entry["error"] = error
        label = f"{method.lower()}_{url.rstrip('/').rsplit('/', 1)[-1] or 'root'}"
        self.recorder.save_json(label, entry)
        return entry

    def request(self, method: str, path: str, *, json: Any = None,
                data: dict | None = None, files: dict | None = None,
                headers: dict | None = None) -> httpx.Response:
        url = f"{API_BASE}{path}"
        started = now_iso()
        file_field = None
        if files:
            fname = next(iter(files.values()))
            fname = fname[0] if isinstance(fname, tuple) else getattr(fname, "name", str(fname))
            file_field = (next(iter(files.keys())), str(fname))
        try:
            response = self._client.request(method, url, json=json, data=data, files=files, headers=headers)
        except httpx.HTTPError as exc:
            self._record(method, url, json_body=json, form=data, file_field=file_field,
                         error=str(exc), started=started, finished=now_iso())
            raise
        self._record(method, url, json_body=json, form=data, file_field=file_field,
                     response=response, started=started, finished=now_iso())
        return response

    def get(self, path: str, **kw) -> httpx.Response:
        return self.request("GET", path, **kw)

    def post(self, path: str, **kw) -> httpx.Response:
        return self.request("POST", path, **kw)

    def patch(self, path: str, **kw) -> httpx.Response:
        return self.request("PATCH", path, **kw)

    def delete(self, path: str, **kw) -> httpx.Response:
        return self.request("DELETE", path, **kw)

    # ------------------------------------------------------------------ #
    # ALTAIR-specific convenience wrappers
    # ------------------------------------------------------------------ #
    def create_project(self, name: str, description: str = "") -> dict:
        resp = self.post("/projects", json={"name": name, "description": description})
        resp.raise_for_status()
        return resp.json()

    def upload_dataset(self, project_id: str, file_path: Path, *, target_column: str = "",
                       auto_analyze: bool = False, content_type: str = "text/csv") -> httpx.Response:
        with open(file_path, "rb") as fh:
            files = {"file": (file_path.name, fh, content_type)}
            data = {"project_id": project_id, "target_column": target_column,
                    "auto_analyze": "true" if auto_analyze else "false"}
            return self.post("/datasets/upload", data=data, files=files)

    def start_analysis(self, project_id: str, force: bool = False) -> httpx.Response:
        return self.post(f"/analysis/{project_id}/start", json={"force": force})

    def get_analysis(self, project_id: str) -> httpx.Response:
        return self.get(f"/analysis/{project_id}")

    def get_activity(self, project_id: str) -> httpx.Response:
        return self.get(f"/agents/{project_id}/activity")

    def get_recommendation(self, project_id: str) -> httpx.Response:
        return self.get(f"/projects/{project_id}/recommendation")

    def get_project(self, project_id: str) -> httpx.Response:
        return self.get(f"/projects/{project_id}")

    def list_projects(self) -> httpx.Response:
        return self.get("/projects")

    def delete_project(self, project_id: str) -> httpx.Response:
        return self.delete(f"/projects/{project_id}")

    def get_dataset_preview(self, dataset_id: str) -> httpx.Response:
        return self.get(f"/datasets/{dataset_id}/preview")

    def get_dataset_profile(self, dataset_id: str) -> httpx.Response:
        return self.get(f"/datasets/{dataset_id}/profile")

    def patch_target(self, dataset_id: str, target_column: str) -> httpx.Response:
        return self.patch(f"/datasets/{dataset_id}/target", json={"target_column": target_column})

    def get_system_status(self) -> httpx.Response:
        return self.get("/system/status")


def poll_until_terminal(client: ApiClient, project_id: str, recorder: Recorder, *,
                        timeout_s: int = 1200, interval_s: int = 3) -> dict:
    """Poll GET /api/analysis/{id} until status is complete/failed.

    Records every *distinct* (status, status_detail) pair with the time it was
    first observed, plus the final raw response. Returns the final response
    JSON (or the last one seen if the timeout is hit).
    """
    terminal = {"complete", "failed"}
    seen: list[dict] = []
    last_status_detail = None
    deadline = time.monotonic() + timeout_s
    final: dict = {}
    while time.monotonic() < deadline:
        resp = client.get_analysis(project_id)
        final = resp.json() if resp.status_code == 200 else {"error": resp.text, "status_code": resp.status_code}
        key = (final.get("status"), final.get("status_detail"))
        if key != last_status_detail:
            seen.append({"observed_at": now_iso(), "status": final.get("status"),
                         "status_detail": final.get("status_detail"), "progress": final.get("progress")})
            last_status_detail = key
        if final.get("status") in terminal:
            break
        time.sleep(interval_s)
    recorder.save_json("status_timeline", seen)
    recorder.save_json("analysis_final", final)
    return final
