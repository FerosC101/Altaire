/**
 * Plain-language project state, shared by the Dashboard and Projects pages so
 * both always describe a project the same way.
 */
import type { AgentActivityEntry, Project } from "@/lib/types";
import { isProjectActive } from "@/lib/hooks";
import { taskLabel } from "@/lib/format";
import type { Tone } from "./ui";
import { STEP_NAMES, type StepState } from "./StepTracker";

export type Kind = "ready" | "running" | "needs" | "failed";

export const KIND_TAG: Record<Kind, { label: string; tone: Tone }> = {
  ready: { label: "Ready", tone: "positive" },
  running: { label: "Running", tone: "accent" },
  needs: { label: "Needs you", tone: "caution" },
  failed: { label: "Failed", tone: "critical" },
};

/** Which state a project is in, from the fields the project list returns. */
export function kindOf(p: Project): Kind {
  if (p.status === "complete") return "ready";
  if (p.status === "failed") return "failed";
  if (!p.dataset || p.status === "created") return "needs";
  if (p.status === "profiled" && p.agent_run_count === 0) return "needs";
  return isProjectActive(p.status) ? "running" : "needs";
}

/** Per-agent progress is only fetched while a project is in flight or stopped part-way. */
export const needsActivity = (k: Kind) => k === "running" || k === "failed";

/** Map a project (and, when loaded, its agents) onto the seven tracker marks. */
export function stepsFor(kind: Kind, project: Project, agents?: AgentActivityEntry[]): StepState[] {
  if (kind === "ready") return Array(7).fill("done");
  if (!agents) {
    if (kind === "running" && project.status === "profiling") return ["current", ...Array(6).fill("todo")];
    if (kind === "needs" && project.dataset?.profiling_status === "profiled") return ["done", ...Array(6).fill("todo")];
    return Array(7).fill("todo");
  }
  return [...agents].sort((a, b) => a.order - b.order).slice(0, 7).map((a): StepState =>
    a.status === "complete" || a.status === "skipped" ? "done"
      : a.status === "running" ? "current"
      : a.status === "failed" ? "failed"
      : "todo");
}

export interface Description {
  headline: string;
  sub: string;
  cta: { label: string; href: string };
  trackerLabel: string;
}

/** One headline, one supporting line and one next action for a project. */
export function describe(kind: Kind, project: Project, steps: StepState[]): Description {
  const reached = steps.findIndex((s) => s === "current" || s === "failed");
  const done = steps.filter((s) => s === "done").length;
  const base = `/projects/${project.id}`;
  const trackerLabel = kind === "ready"
    ? "All seven steps done"
    : `${done} of 7 steps done${reached >= 0 ? `, step ${reached + 1} ${kind === "failed" ? "failed" : "in progress"}` : ""}`;

  switch (kind) {
    case "ready":
      return {
        headline: project.recommendation ? `Recommends ${project.recommendation.algorithm_name}` : "Analysis complete",
        sub: [taskLabel(project.detected_task), project.current_iteration > 1 ? `${project.current_iteration} iterations` : null]
          .filter(Boolean).join(" · "),
        cta: { label: "Read the recommendation", href: `${base}/recommendation` },
        trackerLabel,
      };
    case "running": {
      const i = reached >= 0 ? reached : Math.min(done, 6);
      return {
        headline: `Step ${i + 1} of 7 · ${STEP_NAMES[i]}`,
        sub: project.status_detail || "The agents are working.",
        cta: { label: "Watch it live", href: `${base}/agents` },
        trackerLabel,
      };
    }
    case "failed":
      return {
        headline: reached >= 0 ? `Stopped at step ${reached + 1} · ${STEP_NAMES[reached]}` : "The analysis stopped",
        sub: project.status_detail || "No reason was recorded.",
        cta: { label: "See what went wrong", href: `${base}/agents` },
        trackerLabel,
      };
    default:
      return project.dataset
        ? { headline: "Ready to analyse", sub: "The dataset is profiled. Start the agents when you’re ready.",
            cta: { label: "Open the project", href: base }, trackerLabel }
        : { headline: "Waiting for a dataset", sub: "Upload a CSV and the agents start on their own.",
            cta: { label: "Upload a CSV", href: `${base}/dataset` }, trackerLabel };
  }
}
