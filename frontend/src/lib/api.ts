import type {
  AgentActivityEntry, AnalysisState, Dataset, DatasetDetail, Experiment, Project,
  ProjectHistory, RecommendationResponse, Report, SystemStatus, ToolCatalog,
} from "./types";

const BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api";

/** An error carrying the backend's structured explanation and remedy. */
export class AltairApiError extends Error {
  code: string;
  remedy: string;
  details: Record<string, unknown>;
  status: number;

  constructor(status: number, body: Partial<{ code: string; message: string; remedy: string; details: Record<string, unknown> }>) {
    super(body.message || `Request failed with status ${status}`);
    this.name = "AltairApiError";
    this.status = status;
    this.code = body.code || "request_failed";
    this.remedy = body.remedy || "";
    this.details = body.details || {};
  }
}

/** Pages that work without a session; a 401 there must not bounce to sign-in. */
const PUBLIC_PAGES = new Set(["/", "/login"]);

/** Only same-site paths are valid post-login destinations (no open redirect). */
export function safeNext(next: string | null | undefined): string {
  return next && next.startsWith("/") && !next.startsWith("//") ? next : "/dashboard";
}

export function redirectToLogin(): void {
  if (typeof window === "undefined" || PUBLIC_PAGES.has(window.location.pathname)) return;
  const next = window.location.pathname + window.location.search;
  window.location.assign(`/login?next=${encodeURIComponent(next)}`);
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE}${path}`, {
      ...init,
      // Sends the HttpOnly session cookie set by POST /auth/login.
      credentials: "include",
      headers: {
        ...(init?.body instanceof FormData ? {} : { "content-type": "application/json" }),
        ...(init?.headers || {}),
      },
      cache: "no-store",
    });
  } catch {
    throw new AltairApiError(0, {
      code: "network_unreachable",
      message: "Could not reach the ALTAIR API.",
      remedy: `Is the backend running at ${BASE}? Start it with: uvicorn app.main:app --reload`,
    });
  }

  if (response.status === 204) return undefined as T;
  if (response.status === 401 && !path.startsWith("/auth/")) redirectToLogin();

  const text = await response.text();
  let payload: unknown = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }

  if (!response.ok) {
    const body = (payload && typeof payload === "object" ? payload : {}) as Record<string, unknown>;
    // FastAPI wraps HTTPException payloads in `detail`; ALTAIR's own handlers
    // return the error object at the top level. Accept both shapes.
    const detail = (
      body.detail && typeof body.detail === "object" ? body.detail : body
    ) as Record<string, unknown>;
    throw new AltairApiError(response.status, {
      code: typeof detail.code === "string" ? detail.code : undefined,
      message: typeof detail.message === "string"
        ? detail.message
        : text.slice(0, 300) || "The request failed.",
      remedy: typeof detail.remedy === "string" ? detail.remedy : undefined,
      details: (detail.details as Record<string, unknown>) || {},
    });
  }
  return payload as T;
}

export type User = { id: string; email: string; display_name: string; is_admin: boolean };

export const api = {
  base: BASE,

  // --- auth ---
  login: (email: string, password: string) =>
    request<{ user: User }>("/auth/login", { method: "POST", body: JSON.stringify({ email, password }) }),
  logout: () => request<void>("/auth/logout", { method: "POST" }),
  me: () => request<{ user: User }>("/auth/me"),

  // --- projects ---
  listProjects: (limit = 50) => request<{ projects: Project[]; count: number }>(`/projects?limit=${limit}`),
  getProject: (id: string) => request<Project>(`/projects/${id}`),
  createProject: (body: { name: string; description?: string }) =>
    request<Project>("/projects", { method: "POST", body: JSON.stringify(body) }),
  deleteProject: (id: string) => request<void>(`/projects/${id}`, { method: "DELETE" }),
  getHistory: (id: string) => request<ProjectHistory>(`/projects/${id}/history`),

  // --- datasets ---
  listDatasets: (limit = 20) => request<{ datasets: Dataset[]; count: number }>(`/datasets?limit=${limit}`),
  getDataset: (id: string) => request<Dataset>(`/datasets/${id}`),
  getProfile: (id: string) => request<DatasetDetail>(`/datasets/${id}/profile`),
  getPreview: (id: string, rows = 20) =>
    request<{ columns: string[]; rows: (string | null)[][] }>(`/datasets/${id}/preview?rows=${rows}`),
  setTarget: (id: string, target: string | null) =>
    request<Dataset>(`/datasets/${id}/target`, {
      method: "PATCH",
      body: JSON.stringify({ target_column: target }),
    }),
  uploadDataset: (form: FormData) =>
    request<Dataset & { auto_analyze: boolean }>("/datasets/upload", { method: "POST", body: form }),

  // --- analysis & agents ---
  startAnalysis: (projectId: string, force = false) =>
    request<{ started: boolean; status: string; message: string }>(`/analysis/${projectId}/start`, {
      method: "POST",
      body: JSON.stringify({ force }),
    }),
  getAnalysis: (projectId: string) => request<AnalysisState>(`/analysis/${projectId}`),
  getActivity: (projectId: string) =>
    request<{
      project_id: string; status: string; status_detail: string; running: boolean;
      iteration: number; agents: AgentActivityEntry[];
    }>(`/agents/${projectId}/activity`),

  // --- experiments ---
  listExperiments: (projectId?: string, limit = 25) =>
    request<{ experiments: Experiment[]; count: number }>(
      `/experiments?limit=${limit}${projectId ? `&project_id=${projectId}` : ""}`),
  getExperiment: (id: string) => request<Experiment>(`/experiments/${id}`),
  getExperimentResults: (id: string) => request<Experiment>(`/experiments/${id}/results`),
  createExperiment: (body: { project_id: string; candidates: string[]; name?: string }) =>
    request<Experiment>("/experiments", { method: "POST", body: JSON.stringify(body) }),
  runExperiment: (id: string) =>
    request<{ started: boolean; status: string }>(`/experiments/${id}/run`, { method: "POST" }),

  // --- recommendation & report ---
  getRecommendation: (projectId: string) =>
    request<RecommendationResponse>(`/projects/${projectId}/recommendation`),
  getReport: (projectId: string, regenerate = false) =>
    request<Report>(`/projects/${projectId}/report${regenerate ? "?regenerate=true" : ""}`),

  // --- system ---
  getStatus: () => request<SystemStatus>("/system/status"),
  getTools: () => request<ToolCatalog>("/system/tools"),
  getAlgorithms: (task?: string) =>
    request<{ libraries: SystemStatus["libraries"]; algorithms: any[] }>(
      `/system/algorithms${task ? `?task=${task}` : ""}`),
  getStats: () =>
    request<{ projects: number; datasets: number; experiments: number; recommendations: number; completed_projects: number }>(
      "/system/stats"),

  // --- demo ---
  getDemo: () => request<{ exists: boolean } & Partial<Project>>("/demo"),
  createDemo: () => request<Project & { created: boolean; message?: string }>("/demo", { method: "POST" }),
};
