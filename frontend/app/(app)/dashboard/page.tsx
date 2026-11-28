"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import type { Project } from "@/lib/types";
import { BrandStar } from "@/components/Shell";
import { StepLegend, StepTracker } from "@/components/StepTracker";
import { KIND_TAG, describe, kindOf, needsActivity, stepsFor, type Kind } from "@/components/projectState";
import { ErrorState, LoadingBlock, Pill } from "@/components/ui";
import { percent } from "@/lib/format";

type Filter = "all" | "running" | "ready" | "needs";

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
  const fetchActivity = needsActivity(kind);
  const activity = useApi(
    () => (fetchActivity ? api.getActivity(project.id) : Promise.resolve(null as never)),
    [project.id, fetchActivity],
    { immediate: fetchActivity, pollMs: kind === "running" ? 4000 : 0, active: kind === "running" },
  );

  const steps = stepsFor(kind, project, activity.data?.agents);
  const { headline, sub, cta, trackerLabel } = describe(kind, project, steps);
  const tag = KIND_TAG[kind];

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
        {cta.label} →
      </div>
    </Link>
  );
}
