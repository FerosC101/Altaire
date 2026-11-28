"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import type { Project } from "@/lib/types";
import { STEP_COUNT, StepTracker } from "@/components/StepTracker";
import { KIND_TAG, describe, kindOf, needsActivity, stepsFor, type Kind } from "@/components/projectState";
import { buttonClass, ErrorState, LoadingBlock, Pill } from "@/components/ui";
import { percent, relativeTime } from "@/lib/format";

type Filter = "all" | "running" | "ready" | "needs";

const inFilter = (k: Kind, f: Filter) =>
  f === "all" || k === f || (f === "needs" && k === "failed");

/** Projects that need attention first, then running, then finished. */
const ORDER: Record<Kind, number> = { failed: 0, needs: 1, running: 2, ready: 3 };

export default function DashboardPage() {
  const projects = useApi(() => api.listProjects(24), [], { pollMs: 8000 });
  const status = useApi(() => api.getStatus(), []);
  const [filter, setFilter] = useState<Filter>("all");

  const list = [...(projects.data?.projects ?? [])].sort((a, b) => ORDER[kindOf(a)] - ORDER[kindOf(b)]);
  const kinds = list.map(kindOf);
  const count = (f: Filter) => kinds.filter((k) => inFilter(k, f)).length;
  const shown = list.filter((_, i) => inFilter(kinds[i], filter));

  const FILTERS: [Filter, string][] = [["all", "All"], ["running", "Running"], ["ready", "Done"], ["needs", "Needs you"]];
  const summary = [
    `${list.length} project${list.length === 1 ? "" : "s"}`,
    count("running") ? `${count("running")} running` : null,
    count("needs") ? `${count("needs")} waiting for you` : null,
  ].filter(Boolean).join(" · ");

  return (
    <div className="flex flex-wrap items-start gap-12">
      <div className="min-w-0 flex-[999_1_560px] space-y-6">
        <header>
          <h1 className="font-serif text-[32px] font-semibold leading-tight tracking-[-0.015em] text-ink-900">Dashboard</h1>
          {projects.data && <p className="mt-1 text-[16px] text-ink-600">{summary}</p>}
        </header>

        {list.length > 0 && (
          <div role="group" aria-label="Filter projects" className="flex flex-wrap gap-1.5">
            {FILTERS.map(([key, label]) => {
              const on = filter === key;
              return (
                <button key={key} onClick={() => setFilter(key)} aria-pressed={on}
                        className={`press inline-flex min-h-10 items-center gap-2 rounded-sm px-3 text-[14px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-800 ${
                          on ? "bg-ink-800 font-medium text-white" : "text-ink-700 hover:bg-ink-100"}`}>
                  {label}
                  <span className={`font-mono text-[12px] ${on ? "text-ink-100" : "text-ink-500"}`}>{count(key)}</span>
                </button>
              );
            })}
          </div>
        )}

        {projects.loading && <LoadingBlock lines={4} />}
        {projects.error && (
          <ErrorState message={projects.error.message} remedy={projects.error.remedy} onRetry={projects.refresh} />
        )}

        {!projects.loading && !projects.error && list.length > 0 && (
          <div>
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full min-w-[680px] border-collapse text-[15px]">
                <thead>
                  <tr className="text-left text-[13px] text-ink-500">
                    <th className="border-b border-ink-800 py-2 pr-3 font-medium">Project</th>
                    <th className="border-b border-ink-800 px-3 py-2 font-medium">Progress</th>
                    <th className="border-b border-ink-800 px-3 py-2 font-medium">Result</th>
                    <th className="border-b border-ink-800 py-2 pl-3 text-right font-medium">Updated</th>
                  </tr>
                </thead>
                <tbody className="stagger">
                  {shown.map((project) => <ProjectRow key={project.id} project={project} kind={kindOf(project)} />)}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-[13px] text-ink-500">
              Each block is one of the {STEP_COUNT} stages. Red means working now; a red outline means it stopped.
            </p>
            {shown.length === 0 && <p className="mt-4 text-[14px] text-ink-600">No projects in this view.</p>}
          </div>
        )}

        {!projects.loading && !projects.error && list.length === 0 && (
          <p className="text-[15px] text-ink-600">No projects yet. Start one from a CSV, or open the example project.</p>
        )}
      </div>

      <aside className="min-w-0 flex-[1_1_300px] space-y-7">
        <section className="space-y-3.5 rounded-md border border-line bg-elevated p-[22px]">
          <h2 className="font-serif text-[19px] font-semibold text-ink-900">Start a study</h2>
          <ol className="list-decimal space-y-1.5 pl-5 text-[15px] leading-relaxed text-ink-700">
            <li>Upload a CSV.</li>
            <li>Pick the column to predict.</li>
            <li>ALTAIR runs the {STEP_COUNT} stages and shows its work.</li>
          </ol>
          <Link href="/projects/new" className={`${buttonClass("primary")} w-full`}>Upload a CSV</Link>
          <Link href="/" className="block text-[14px] text-accent-ink underline underline-offset-2 hover:text-ink-900">
            Or open the example project
          </Link>
        </section>

        {status.data && (
          <section className="space-y-2">
            <h2 className="font-mono text-[12px] uppercase tracking-[0.06em] text-ink-500">System</h2>
            <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 text-[14px]">
              <dt className="text-ink-600">Database</dt>
              <dd className={status.data.database.using_fallback ? "text-accent-ink" : "text-ink-900"}>
                {status.data.database.using_fallback ? "SQLite fallback" : "PostgreSQL"}
              </dd>
              <dt className="text-ink-600">Agents</dt>
              <dd className="font-mono text-[13px] text-ink-900">
                {status.data.llm.configured ? "llm_augmented" : "deterministic"}
              </dd>
              <dt className="text-ink-600">Libraries</dt>
              <dd className="text-ink-900">
                {status.data.libraries.filter((l) => l.available).map((l) => l.name).join(", ") || "none"}
              </dd>
            </dl>
          </section>
        )}
      </aside>
    </div>
  );
}

/* -------------------------------------------------------------- one row */

function ProjectRow({ project, kind }: { project: Project; kind: Kind }) {
  const fetchActivity = needsActivity(kind);
  const activity = useApi(
    () => (fetchActivity ? api.getActivity(project.id) : Promise.resolve(null as never)),
    [project.id, fetchActivity],
    { immediate: fetchActivity, pollMs: kind === "running" ? 4000 : 0, active: kind === "running" },
  );

  const steps = stepsFor(kind, project, activity.data?.agents);
  const { headline, cta, trackerLabel } = describe(kind, project, steps);
  const tag = KIND_TAG[kind];
  const stateText = kind === "ready" ? "Done" : headline;
  const rec = project.recommendation;

  return (
    <tr className="align-top">
      <td className="border-b border-line-soft py-4 pr-3">
        <Link href={cta.href} className="font-semibold text-ink-900 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-800">
          {project.name}
        </Link>
        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[13px] text-ink-500">
          {project.dataset ? <span className="font-mono">{project.dataset.target_column ? `predicts ${project.dataset.target_column}` : project.dataset.name}</span> : "no dataset yet"}
          {project.is_demo && <Pill>example</Pill>}
        </div>
      </td>
      <td className="w-[230px] border-b border-line-soft px-3 py-4">
        <div className="w-[160px]"><StepTracker steps={steps} label={trackerLabel} /></div>
        <div className={`mt-1.5 text-[13px] ${kind === "failed" || kind === "needs" ? "text-accent-ink" : kind === "running" ? "text-ink-900" : "text-ink-500"}`}>
          <span className="sr-only">{tag.label}: </span>{stateText}
        </div>
      </td>
      <td className="border-b border-line-soft px-3 py-4 font-mono text-[13px] text-ink-900">
        {rec ? <>{rec.algorithm_name}<div className="text-ink-500">{percent(rec.confidence, 0)} confidence</div></> : <span className="text-ink-500">—</span>}
      </td>
      <td className="whitespace-nowrap border-b border-line-soft py-4 pl-3 text-right text-[14px] text-ink-500">
        {relativeTime(project.updated_at)}
      </td>
    </tr>
  );
}
