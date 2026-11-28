"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { api, AltairApiError } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import type { Project } from "@/lib/types";
import { StepTracker } from "@/components/StepTracker";
import { KIND_TAG, describe, kindOf, needsActivity, stepsFor, type Kind } from "@/components/projectState";
import {
  Button, EmptyState, ErrorState, LoadingBlock, Pill, buttonClass, inputClass,
} from "@/components/ui";
import { count, percent, relativeTime, taskLabel } from "@/lib/format";

/* Timeline groups, newest first. */
const GROUPS = [
  { label: "Today", maxDays: 1 },
  { label: "This week", maxDays: 7 },
  { label: "This month", maxDays: 31 },
  { label: "Earlier", maxDays: Infinity },
];

const NODE: Record<Kind, string> = {
  ready: "bg-ink-800", running: "bg-accent", needs: "bg-highlight", failed: "bg-accent",
};

function ageInDays(iso: string | null | undefined): number {
  const t = iso ? new Date(iso).getTime() : NaN;
  return Number.isNaN(t) ? Infinity : (Date.now() - t) / 86_400_000;
}

export default function ProjectsPage() {
  const { data, error, loading, refresh } = useApi(() => api.listProjects(100), [], { pollMs: 8000 });
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [opened, setOpened] = useState(false);

  const projects = data?.projects ?? [];

  // Open the most recent project the first time the list arrives.
  useEffect(() => {
    if (!opened && projects.length) { setOpen(projects[0].id); setOpened(true); }
  }, [projects, opened]);

  const q = query.trim().toLowerCase();
  const matches = useMemo(
    () => projects.filter((p) => !q || `${p.name} ${p.dataset?.name ?? ""}`.toLowerCase().includes(q)),
    [projects, q],
  );
  const groups = GROUPS.map((g, i) => ({
    label: g.label,
    items: matches.filter((p) => {
      const age = ageInDays(p.updated_at);
      return age < g.maxDays && (i === 0 || age >= GROUPS[i - 1].maxDays);
    }),
  })).filter((g) => g.items.length > 0);

  return (
    <div className="space-y-7">
      <h1 className="font-serif text-[36px] font-semibold leading-tight tracking-[-0.01em] text-ink-900 md:text-[42px]">
        Projects
      </h1>

      {loading && <LoadingBlock lines={5} />}
      {error && <ErrorState message={error.message} remedy={error.remedy} onRetry={refresh} />}
      {data && projects.length === 0 && (
        <EmptyState title="No projects yet"
                    description="A project holds a dataset, the agents' reasoning, the experiments and the final recommendation."
                    action={<Link href="/projects/new" className={buttonClass("primary", "sm")}>Start a new project</Link>} />
      )}

      {projects.length > 0 && (
        <>
          {/* Search */}
          <div className="flex max-w-[1000px] flex-wrap items-end gap-3">
            <div className="min-w-0 flex-[1_1_360px]">
              <label htmlFor="project-search"
                     className="block font-mono text-[11px] uppercase tracking-[0.1em] text-ink-500">
                Find a project
              </label>
              <input id="project-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)}
                     placeholder="Search by name or dataset" className={`${inputClass} mt-1.5`} />
            </div>
            <span aria-live="polite" className="pb-3.5 font-mono text-[12px] text-ink-600">
              {matches.length === projects.length
                ? `${count(projects.length)} project${projects.length === 1 ? "" : "s"}`
                : `${matches.length} of ${projects.length} projects`}
            </span>
          </div>

          {/* Timeline */}
          <div className="max-w-[1000px] space-y-9">
            {groups.map((group) => (
              <section key={group.label} aria-labelledby={`group-${group.label}`}>
                <h2 id={`group-${group.label}`} className="kicker mb-3.5 font-bold">{group.label}</h2>
                <ol className="stagger ml-[7px] space-y-3.5 border-l border-ink-800 pl-7">
                  {group.items.map((project) => (
                    <TimelineEntry key={project.id} project={project}
                                   expanded={open === project.id}
                                   onToggle={() => setOpen(open === project.id ? null : project.id)}
                                   onDeleted={async () => { setOpen(null); await refresh(); }} />
                  ))}
                </ol>
              </section>
            ))}
            {matches.length === 0 && (
              <p className="text-[15px] text-ink-600">No projects match “{query}”.</p>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------- one timeline entry */

function TimelineEntry({
  project, expanded, onToggle, onDeleted,
}: { project: Project; expanded: boolean; onToggle: () => void; onDeleted: () => Promise<void> }) {
  const kind = kindOf(project);
  const fetchActivity = needsActivity(kind);
  const activity = useApi(
    () => (fetchActivity ? api.getActivity(project.id) : Promise.resolve(null as never)),
    [project.id, fetchActivity],
    { immediate: fetchActivity, pollMs: kind === "running" ? 4000 : 0, active: kind === "running" },
  );
  const steps = stepsFor(kind, project, activity.data?.agents);
  const info = describe(kind, project, steps);
  const tag = KIND_TAG[kind];
  const panelId = `project-panel-${project.id}`;

  return (
    <li className="relative">
      <span aria-hidden className={`absolute -left-[35px] top-[22px] h-3 w-3 rotate-45 border-2 border-surface ${NODE[kind]}`} />
      <div className="rounded-sm border border-line bg-elevated">
        <button onClick={onToggle} aria-expanded={expanded} aria-controls={panelId}
                className="grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-5 py-4 text-left transition-colors hover:bg-ink-50 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-800 md:px-6">
          <span className="min-w-0">
            <span className="flex flex-wrap items-center gap-2.5">
              <span className="font-serif text-[19px] font-semibold text-ink-900">{project.name}</span>
              <Pill tone={tag.tone}>{tag.label}</Pill>
              {project.is_demo && <Pill>Demo</Pill>}
            </span>
            <span className="mt-1 block truncate text-[15px] text-ink-800">{info.headline}</span>
          </span>
          <span className="flex items-center gap-4">
            <span className="hidden font-mono text-[12px] text-ink-600 sm:inline">{relativeTime(project.updated_at)}</span>
            <span aria-hidden className={`font-mono text-[18px] text-ink-700 transition-transform duration-300 ${expanded ? "rotate-45" : ""}`}>+</span>
          </span>
        </button>

        {expanded && (
          <div id={panelId} className="page-enter border-t border-line-soft px-5 pb-6 pt-5 md:px-7">
            <ExpandedView project={project} kind={kind} steps={steps} info={info} onDeleted={onDeleted} />
          </div>
        )}
      </div>
    </li>
  );
}

/* ---------------------------------------------- expanded view (the preview) */

function ExpandedView({
  project, kind, steps, info, onDeleted,
}: {
  project: Project; kind: Kind; steps: ReturnType<typeof stepsFor>;
  info: ReturnType<typeof describe>; onDeleted: () => Promise<void>;
}) {
  // A finished project gets one plain sentence about whether the decision changed.
  const rec = useApi(
    () => (kind === "ready" ? api.getRecommendation(project.id) : Promise.resolve(null as never)),
    [project.id, kind], { immediate: kind === "ready" },
  );
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  let story = info.sub;
  if (kind === "ready" && rec.data) {
    story = rec.data.decision_changed && rec.data.initial
      ? `Self-reflection revised the first pick, ${rec.data.initial.algorithm_name}, after the experiments measured the candidates.`
      : "Self-reflection checked the first pick against the experiments and kept it.";
  }

  async function remove() {
    setDeleting(true);
    setDeleteError("");
    try {
      await api.deleteProject(project.id);
      await onDeleted();
    } catch (err) {
      setDeleteError(err instanceof AltairApiError ? `${err.message} ${err.remedy ?? ""}` : String(err));
      setDeleting(false);
    }
  }

  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 font-mono text-[13px] text-ink-600">
          {project.dataset
            ? <>{project.dataset.name}{project.dataset.target_column && <> · predicts {project.dataset.target_column}</>}</>
            : "No dataset yet"}
        </div>
        {kind === "ready" && project.recommendation && (
          <div className="shrink-0 text-right">
            <div className="font-mono text-[44px] font-bold leading-none text-accent">
              {percent(project.recommendation.confidence, 0)}
            </div>
            <div className="mt-1 font-mono text-[11px] text-ink-600">confidence</div>
          </div>
        )}
      </div>

      <div className="mt-5">
        <StepTracker steps={steps} label={info.trackerLabel} showNames />
      </div>

      <p className={`mt-5 border-t border-line-soft pt-4 font-serif text-[17px] leading-relaxed ${
        kind === "failed" ? "text-accent-ink" : "text-ink-700"}`}>
        {story}
      </p>

      <dl className="mt-4 grid grid-cols-2 border-y border-line-soft sm:grid-cols-4">
        {[
          ["Task", taskLabel(project.detected_task), false],
          ["Iterations", String(project.current_iteration), true],
          ["Experiments", String(project.experiment_count), true],
          ["Last updated", relativeTime(project.updated_at), true],
        ].map(([label, value, mono], i) => (
          <div key={label as string} className={`py-3 ${i > 0 ? "sm:border-l sm:border-line-soft sm:pl-3" : ""} ${i % 2 ? "pl-3" : ""}`}>
            <dt className="font-mono text-[11px] uppercase tracking-[0.1em] text-ink-500">{label}</dt>
            <dd className={`mt-1 text-[15px] text-ink-900 ${mono ? "font-mono" : ""}`}>{value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Link href={info.cta.href} className={buttonClass("primary")}>{info.cta.label}</Link>
        <Link href={`/projects/${project.id}`} className={buttonClass("secondary")}>Open project</Link>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          {confirming ? (
            <>
              <span className="text-[14px] text-accent-ink">Delete for good? Its datasets, runs and reports go too.</span>
              <Button onClick={remove} disabled={deleting}>{deleting ? "Deleting…" : "Delete"}</Button>
              <Button variant="secondary" onClick={() => setConfirming(false)} disabled={deleting}>Keep</Button>
            </>
          ) : (
            <Button variant="danger" onClick={() => setConfirming(true)}>Delete project</Button>
          )}
        </span>
      </div>
      {deleteError && <p role="alert" className="mt-2 text-[13px] text-accent-ink">{deleteError}</p>}
    </div>
  );
}
