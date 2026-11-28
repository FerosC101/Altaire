"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { isProjectActive, useApi } from "@/lib/hooks";
import type { AgentActivityEntry, Project } from "@/lib/types";
import { BrandStar } from "@/components/Shell";
import { STEP_NAMES, StepLegend, StepTracker, type StepState } from "@/components/StepTracker";
import { ErrorState, LoadingBlock, Pill, type Tone } from "@/components/ui";
import { percent, taskLabel } from "@/lib/format";

type Kind = "ready" | "running" | "needs" | "failed";
type Filter = "all" | "running" | "ready" | "needs";

const KIND_TAG: Record<Kind, { label: string; tone: Tone }> = {
  ready: { label: "Ready", tone: "positive" },
  running: { label: "Running", tone: "accent" },
  needs: { label: "Needs you", tone: "caution" },
  failed: { label: "Failed", tone: "critical" },
};

/** Which lane a project belongs in, from the fields the list already returns. */
function kindOf(p: Project): Kind {
  if (p.status === "complete") return "ready";
  if (p.status === "failed") return "failed";
  if (!p.dataset || p.status === "created") return "needs";
  if (p.status === "profiled" && p.agent_run_count === 0) return "needs";
  return isProjectActive(p.status) ? "running" : "needs";
}

const inFilter = (k: Kind, f: Filter) =>
  f === "all" || k === f || (f === "needs" && k === "failed");

export default function DashboardPage() {
  const projects = useApi(() => api.listProjects(24), [], { pollMs: 8000 });
  const [filter, setFilter] = useState<Filter>("all");

  const list = projects.data?.projects ?? [];
  const kinds = list.map(kindOf);
  const count = (f: Filter) => kinds.filter((k) => inFilter(k, f)).length;
  const shown = list.filter((_, i) => inFilter(kinds[i], filter));

  const FILTERS: [Filter, string][] = [["all", "All"], ["running", "Running"], ["ready", "Ready"], ["needs", "Needs you"]];

  return (
    <div className="space-y-7">
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div className="stagger">
          <div className="kicker">Dashboard</div>
          <h1 className="mt-2.5 font-serif text-[36px] font-semibold leading-tight tracking-[-0.01em] text-ink-900 md:text-[42px]">
            Your projects
          </h1>
        </div>
        {list.length > 0 && (
          <div role="group" aria-label="Filter projects" className="flex flex-wrap gap-2">
            {FILTERS.map(([key, label]) => {
              const on = filter === key;
              return (
                <button key={key} onClick={() => setFilter(key)} aria-pressed={on}
                        className={`press inline-flex min-h-11 items-center gap-2 rounded-sm border border-ink-800 px-3.5 text-[14px] font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-800 ${
                          on ? "bg-ink-800 text-white" : "bg-elevated text-ink-900 hover:bg-ink-50"}`}>
                  {label}
                  <span className="font-mono text-[12px]">{count(key)}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {list.length > 0 && <StepLegend />}

      {projects.loading && <LoadingBlock lines={4} />}
      {projects.error && (
        <ErrorState message={projects.error.message} remedy={projects.error.remedy} onRetry={projects.refresh} />
      )}

      {!projects.loading && !projects.error && (
        <div className="stagger grid gap-5 md:grid-cols-2">
          {shown.map((project) => (
            <ProjectCard key={project.id} project={project} kind={kindOf(project)} />
          ))}
          {/* Always last: start something new. */}
          <Link href="/projects/new"
                className="press group flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-sm border-2 border-dashed border-line p-6 text-center transition-colors hover:border-ink-800 hover:bg-elevated focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-800">
            <span className="transition-transform duration-500 group-hover:rotate-12 group-hover:scale-110">
              <BrandStar size={36} />
            </span>
            <span className="font-serif text-[22px] font-semibold text-ink-900">Start a new project</span>
          </Link>
        </div>
      )}

      {!projects.loading && list.length > 0 && shown.length === 0 && (
        <p className="text-[14px] text-ink-600">No projects in this view.</p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------- one card */

function ProjectCard({ project, kind }: { project: Project; kind: Kind }) {
  // Per-agent progress only matters while a project is in flight (or stopped
  // part-way); finished and not-started projects are drawn from their status.
  const needsActivity = kind === "running" || kind === "failed";
  const activity = useApi(
    () => (needsActivity ? api.getActivity(project.id) : Promise.resolve(null as never)),
    [project.id, needsActivity],
    { immediate: needsActivity, pollMs: kind === "running" ? 4000 : 0, active: kind === "running" },
  );

  const steps = stepsFor(kind, project, activity.data?.agents);
  const reachedIndex = steps.findIndex((s) => s === "current" || s === "failed");
  const doneCount = steps.filter((s) => s === "done").length;
  const tag = KIND_TAG[kind];
  const base = `/projects/${project.id}`;

  let headline: string;
  let sub: string;
  let cta: { label: string; href: string };
  switch (kind) {
    case "ready":
      headline = project.recommendation ? `Recommends ${project.recommendation.algorithm_name}` : "Analysis complete";
      sub = [taskLabel(project.detected_task), project.current_iteration > 1 ? `${project.current_iteration} iterations` : null]
        .filter(Boolean).join(" · ");
      cta = { label: "Read the recommendation →", href: `${base}/recommendation` };
      break;
    case "running": {
      const i = reachedIndex >= 0 ? reachedIndex : Math.min(doneCount, 6);
      headline = `Step ${i + 1} of 7 · ${STEP_NAMES[i]}`;
      sub = project.status_detail || "The agents are working.";
      cta = { label: "Watch it live →", href: `${base}/agents` };
      break;
    }
    case "failed":
      headline = reachedIndex >= 0 ? `Stopped at step ${reachedIndex + 1} · ${STEP_NAMES[reachedIndex]}` : "The analysis stopped";
      sub = project.status_detail || "No reason was recorded.";
      cta = { label: "See what went wrong →", href: `${base}/agents` };
      break;
    default:
      if (!project.dataset) {
        headline = "Waiting for a dataset";
        sub = "Upload a CSV and the agents start on their own.";
        cta = { label: "Upload a CSV →", href: `${base}/dataset` };
      } else {
        headline = "Ready to analyse";
        sub = "The dataset is profiled. Start the agents when you’re ready.";
        cta = { label: "Open the project →", href: base };
      }
  }

  const trackerLabel = kind === "ready"
    ? "All seven steps done"
    : `${doneCount} of 7 steps done${reachedIndex >= 0 ? `, step ${reachedIndex + 1} ${kind === "failed" ? "failed" : "in progress"}` : ""}`;

  return (
    <Link href={cta.href}
          className="press group block rounded-sm border border-line bg-elevated p-6 transition-[transform,border-color] duration-200 hover:-translate-y-0.5 hover:border-ink-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-800">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="font-serif text-[21px] font-semibold leading-snug text-ink-900">{project.name}</div>
          <div className="mt-1 truncate font-mono text-[12px] text-ink-600">
            {project.dataset
              ? <>{project.dataset.name}{project.dataset.target_column && <> · predicts {project.dataset.target_column}</>}</>
              : "No dataset yet"}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {project.is_demo && <Pill>Demo</Pill>}
          <Pill tone={tag.tone}>{tag.label}</Pill>
        </div>
      </div>

      <div className="mt-5">
        <StepTracker steps={steps} label={trackerLabel} />
      </div>

      <div className="mt-5 flex items-end justify-between gap-4 border-t border-line-soft pt-3.5">
        <div className="min-w-0">
          <div className="text-[16px] font-semibold text-ink-900">{headline}</div>
          {sub && <div className={`mt-0.5 line-clamp-2 text-[14px] ${kind === "failed" ? "text-accent-ink" : "text-ink-600"}`}>{sub}</div>}
        </div>
        {kind === "ready" && project.recommendation && (
          <div className="shrink-0 text-right">
            <div className="font-mono text-[32px] font-bold leading-none text-accent">
              {percent(project.recommendation.confidence, 0)}
            </div>
            <div className="mt-1 font-mono text-[11px] text-ink-600">confidence</div>
          </div>
        )}
      </div>
      <div className="mt-3.5 text-[14px] font-semibold text-ink-900 underline underline-offset-[3px] group-hover:text-accent-ink">
        {cta.label}
      </div>
    </Link>
  );
}

/** Map a project (and, when loaded, its agents) onto the seven tracker marks. */
function stepsFor(kind: Kind, project: Project, agents?: AgentActivityEntry[]): StepState[] {
  if (kind === "ready") return Array(7).fill("done");
  if (!agents) {
    if (kind === "running" && project.status === "profiling") return ["current", ...Array(6).fill("todo")];
    if (kind === "needs" && project.dataset?.profiling_status === "profiled") return ["done", ...Array(6).fill("todo")];
    return Array(7).fill("todo");
  }
  const ordered = [...agents].sort((a, b) => a.order - b.order).slice(0, 7);
  return ordered.map((a): StepState =>
    a.status === "complete" || a.status === "skipped" ? "done"
      : a.status === "running" ? "current"
      : a.status === "failed" ? "failed"
      : "todo");
}
