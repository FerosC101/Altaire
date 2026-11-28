"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import type { Experiment, ExperimentModel } from "@/lib/types";
import { EmptyState, ErrorState, LoadingBlock, Pill, buttonClass, inputClass, type Tone } from "@/components/ui";
import { count, formatMetricValue, percent, relativeTime } from "@/lib/format";

const RUN_TAG: Record<Experiment["status"], { label: string; tone: Tone }> = {
  complete: { label: "Complete", tone: "positive" },
  running: { label: "Running", tone: "accent" },
  queued: { label: "Queued", tone: "accent" },
  partial: { label: "Partial", tone: "caution" },
  failed: { label: "Failed", tone: "critical" },
};

type ProjectGroup = { projectId: string; projectName: string; runs: Experiment[] };

/** Completed models, best first (rank 1 = best by the experiment's own rule). */
function ranked(e: Experiment): ExperimentModel[] {
  return e.models
    .filter((m) => m.status === "complete" && m.primary_score != null)
    .sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99));
}

export default function ExperimentsPage() {
  const { data, error, loading, refresh } = useApi(() => api.listExperiments(undefined, 100), [], { pollMs: 5000 });
  const [query, setQuery] = useState("");

  // One card per project; its runs in order.
  const groups = useMemo<ProjectGroup[]>(() => {
    const byProject = new Map<string, ProjectGroup>();
    for (const e of data?.experiments ?? []) {
      const g = byProject.get(e.project_id) ?? { projectId: e.project_id, projectName: e.project_name ?? "Untitled project", runs: [] };
      g.runs.push(e);
      byProject.set(e.project_id, g);
    }
    const list = [...byProject.values()];
    list.forEach((g) => g.runs.sort((a, b) => a.sequence - b.sequence));
    // Most recently active project first.
    const latest = (g: ProjectGroup) => new Date(g.runs[g.runs.length - 1].created_at ?? 0).getTime();
    return list.sort((a, b) => latest(b) - latest(a));
  }, [data]);

  const q = query.trim().toLowerCase();
  const shown = groups.filter((g) =>
    !q || `${g.projectName} ${g.runs.flatMap((r) => r.models.map((m) => m.name)).join(" ")}`.toLowerCase().includes(q));

  return (
    <div className="space-y-6">
      <h1 className="font-serif text-[36px] font-semibold leading-tight tracking-[-0.01em] text-ink-900 md:text-[42px]">
        Experiments
      </h1>

      {loading && <LoadingBlock lines={5} />}
      {error && <ErrorState message={error.message} remedy={error.remedy} onRetry={refresh} />}
      {data && groups.length === 0 && (
        <EmptyState title="No experiments yet"
                    description="Experiments are created automatically by the Experiment Agent once a candidate shortlist survives adversarial verification." />
      )}

      {groups.length > 0 && (
        <>
          <div className="max-w-[560px]">
            <label htmlFor="experiment-search" className="block font-mono text-[11px] uppercase tracking-[0.1em] text-ink-500">
              Find a project
            </label>
            <input id="experiment-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)}
                   placeholder="Search by project or model" className={`${inputClass} mt-1.5`} />
          </div>

          <div className="stagger grid items-start gap-5 md:grid-cols-2">
            {shown.map((g) => <ProjectCard key={g.projectId} group={g} />)}
          </div>
          {shown.length === 0 && <p className="text-[15px] text-ink-600">No projects match “{query}”.</p>}
        </>
      )}
    </div>
  );
}

/* ----------------------------------------------------- one card per project */

function ProjectCard({ group }: { group: ProjectGroup }) {
  const { runs } = group;
  const latest = runs[runs.length - 1];
  const done = runs.filter((r) => r.status === "complete" || r.status === "partial");
  const canCompare = done.length >= 2;

  const [view, setView] = useState<number | "compare">(latest.sequence);
  const [pair, setPair] = useState<[number, number] | null>(null);

  const run = runs.find((r) => r.sequence === view) ?? latest;
  const cmpPair: [number, number] = pair ?? (canCompare
    ? [done[done.length - 2].sequence, done[done.length - 1].sequence]
    : [latest.sequence, latest.sequence]);
  const tag = RUN_TAG[latest.status];
  const openRun = view === "compare" ? runs.find((r) => r.sequence === cmpPair[1]) ?? latest : run;

  return (
    <article className="rounded-sm border border-line bg-elevated p-6">
      <div className="flex items-start justify-between gap-3">
        <h2 className="font-serif text-[21px] font-semibold leading-snug text-ink-900">{group.projectName}</h2>
        <Pill tone={tag.tone}>{tag.label}</Pill>
      </div>

      {/* Run picker + compare */}
      <div role="group" aria-label={`Choose a run of ${group.projectName}`} className="mt-3 flex flex-wrap gap-1.5">
        {runs.map((r) => (
          <TabButton key={r.id} on={view === r.sequence} onClick={() => setView(r.sequence)}>Run {r.sequence}</TabButton>
        ))}
        {canCompare && (
          <TabButton on={view === "compare"} dashed onClick={() => setView("compare")}>Compare runs</TabButton>
        )}
      </div>

      <div key={String(view)} className="page-enter">
        {view === "compare"
          ? <CompareView runs={done} pair={cmpPair} onPair={setPair} cardId={group.projectId} />
          : <RunView run={run} />}
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        <Link href={`/experiments/${openRun.id}`} className={buttonClass("primary", "sm")}>Open run {openRun.sequence}</Link>
        <Link href={`/projects/${group.projectId}`} className={buttonClass("secondary", "sm")}>Open the project</Link>
      </div>
    </article>
  );
}

function TabButton({ on, dashed = false, onClick, children }: { on: boolean; dashed?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button onClick={onClick} aria-pressed={on}
            className={`press min-h-9 rounded-sm border border-ink-800 px-3 text-[13px] font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-800 ${
              dashed ? "border-dashed" : ""} ${on ? "bg-ink-800 text-white" : "bg-elevated text-ink-900 hover:bg-ink-50"}`}>
      {children}
    </button>
  );
}

/* ---------------------------------------------------------------- one run */

function RunView({ run }: { run: Experiment }) {
  const models = ranked(run);
  const failedModels = run.models.filter((m) => m.status === "failed" || m.status === "skipped").length;
  const meta = [
    `Iteration ${run.iteration}`,
    relativeTime(run.created_at),
    `${run.cv_folds}-fold`,
    run.n_train_rows != null ? `${count(run.n_train_rows)} / ${count(run.n_test_rows)} rows` : null,
    run.duration_ms ? `${(run.duration_ms / 1000).toFixed(1)} s` : null,
  ].filter(Boolean).join(" · ");

  if (run.status === "running" || run.status === "queued") {
    return (
      <div className="mt-4">
        <div className="font-mono text-[12px] text-ink-600">{meta}</div>
        <div className="mt-4 text-[15px] font-semibold text-ink-900">Training {run.models.length} candidate models…</div>
        <div className="mt-0.5 text-[14px] text-ink-600">{run.stage}</div>
        <div className="relative mt-3 h-1.5 overflow-hidden bg-ink-100">
          {run.status === "queued"
            ? <span className="absolute inset-y-0 w-1/3 animate-sweep bg-ink-800" />
            : <span className="absolute inset-y-0 left-0 bg-ink-800 transition-[width] duration-700" style={{ width: `${run.progress * 100}%` }} />}
        </div>
        <div className="mt-1 text-right font-mono text-[11px] text-ink-600">{percent(run.progress, 0)}</div>
      </div>
    );
  }

  if (models.length === 0) {
    return (
      <div className="mt-4">
        <div className="font-mono text-[12px] text-ink-600">{meta}</div>
        <p className="mt-4 text-[14px] text-accent-ink">{run.error ?? "No model produced a score in this run."}</p>
      </div>
    );
  }

  // Bars show how good each model is, whichever direction the metric runs.
  const good = (v: number) => (run.higher_is_better ? v : -v);
  const scores = models.map((m) => good(m.primary_score!));
  const top = Math.max(...scores), low = Math.min(...scores);
  const floor = low - (top - low || Math.abs(top) || 1) * 0.6;
  const width = (m: ExperimentModel) => ((good(m.primary_score!) - floor) / (top - floor || 1)) * 100;
  const best = models[0];

  const chips: { text: string; level: "ok" | "warn" | "issue" }[] = [];
  if (run.ranking_agreement) {
    chips.push(run.ranking_agreement.agree
      ? { text: "CV and held-out agree", level: "ok" }
      : { text: "CV and held-out disagree", level: "warn" });
  }
  if (failedModels > 0) chips.push({ text: `${failedModels} model${failedModels === 1 ? "" : "s"} without a score`, level: "issue" });
  const chipClass = { ok: "border border-line bg-elevated text-ink-700", warn: "border border-highlight bg-highlight text-ink-900", issue: "border border-accent bg-accent text-white" };

  return (
    <div className="mt-4">
      <div className="font-mono text-[12px] text-ink-600">{meta}</div>
      <div className="mt-3.5 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="font-mono text-[11px] uppercase tracking-[0.1em] text-ink-500">Best model</div>
          <div className="mt-0.5 font-serif text-[22px] font-semibold text-ink-900">{best.name}</div>
        </div>
        <div className="shrink-0 text-right">
          <div className="font-mono text-[30px] font-bold leading-none text-accent">
            {formatMetricValue(run.primary_metric, best.primary_score)}
          </div>
          <div className="mt-1 font-mono text-[11px] text-ink-600">{run.primary_metric_label} (CV)</div>
        </div>
      </div>

      <ol aria-label={`Ranking by cross-validated ${run.primary_metric_label}`}
          className="mt-3.5 grid gap-[7px] border-t border-line-soft pt-3">
        {models.map((m, i) => (
          <li key={m.id} className="grid grid-cols-[20px_minmax(0,170px)_minmax(0,1fr)_56px] items-center gap-2.5 text-[13px]">
            <span className="font-mono text-ink-600">{i + 1}</span>
            <span className={`truncate ${i === 0 ? "font-semibold text-ink-900" : "text-ink-700"}`}>{m.name}</span>
            <span className="relative h-2.5 bg-ink-50">
              <span className={`bar-grow absolute inset-y-0 left-0 ${i === 0 ? "bg-accent" : "bg-ink-800"}`}
                    style={{ width: `${width(m)}%`, animationDelay: `${0.1 + i * 0.05}s` }} />
            </span>
            <span className={`text-right font-mono ${i === 0 ? "font-bold text-ink-900" : "text-ink-800"}`}>
              {formatMetricValue(run.primary_metric, m.primary_score)}
            </span>
          </li>
        ))}
      </ol>

      {chips.length > 0 && (
        <div className="mt-3.5 flex flex-wrap gap-1.5">
          {chips.map((c) => <span key={c.text} className={`rounded-sm px-2.5 py-0.5 text-[13px] ${chipClass[c.level]}`}>{c.text}</span>)}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------ compare runs */

function CompareView({
  runs, pair, onPair, cardId,
}: { runs: Experiment[]; pair: [number, number]; onPair: (p: [number, number]) => void; cardId: string }) {
  const A = runs.find((r) => r.sequence === pair[0]) ?? runs[0];
  const B = runs.find((r) => r.sequence === pair[1]) ?? runs[runs.length - 1];
  const a = ranked(A), b = ranked(B);
  const same = A.sequence === B.sequence;

  let moved = 0;
  const rows = b.map((m, ib) => {
    const ia = a.findIndex((x) => x.algorithm === m.algorithm);
    const d = ia < 0 ? null : ia - ib;
    if (d !== 0) moved += 1;
    return { m, ia, ib, d };
  });
  const headline = same
    ? "Pick two different runs"
    : a[0] && b[0] && a[0].algorithm === b[0].algorithm
      ? `${b[0].name} stayed on top`
      : b[0] && a[0] ? `${b[0].name} overtook ${a[0].name}` : "Not enough results to compare";
  const sub = same ? "" : moved === 0
    ? `Every model kept its place between run ${A.sequence} and run ${B.sequence}.`
    : `${moved} model${moved === 1 ? "" : "s"} changed position between run ${A.sequence} and run ${B.sequence}.`;

  const select = (k: 0 | 1, id: string) => (
    <select id={id} value={pair[k]}
            onChange={(e) => { const next: [number, number] = [...pair]; next[k] = Number(e.target.value); onPair(next); }}
            className="min-h-9 rounded-sm border border-line bg-elevated px-2 text-[14px] text-ink-900 focus:outline focus:outline-2 focus:outline-ink-800">
      {runs.map((r) => <option key={r.id} value={r.sequence}>Run {r.sequence}</option>)}
    </select>
  );

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-2 text-[14px] text-ink-800">
        <label htmlFor={`cmp-a-${cardId}`}>Compare</label>{select(0, `cmp-a-${cardId}`)}
        <label htmlFor={`cmp-b-${cardId}`}>with</label>{select(1, `cmp-b-${cardId}`)}
      </div>
      <div className="mt-4 font-serif text-[21px] font-semibold leading-snug text-ink-900">{headline}</div>
      {sub && <div className="mt-1 text-[14px] text-ink-600">{sub}</div>}
      {!same && (
        <ol aria-label={`Rank in run ${A.sequence} and run ${B.sequence}`} className="mt-3.5 border-y border-ink-800">
          {rows.map(({ m, ia, ib, d }) => (
            <li key={m.id} className={`grid grid-cols-[minmax(0,1fr)_90px_100px] items-center gap-2.5 border-b border-line-soft py-2 text-[14px] last:border-b-0 ${ib === 0 ? "font-semibold text-ink-900" : "text-ink-800"}`}>
              <span className="truncate">{m.name}</span>
              <span className="text-right font-mono text-[12px]">{ia < 0 ? "new" : `#${ia + 1}`} → #{ib + 1}</span>
              <span className={`font-mono text-[12px] ${d === 0 ? "text-ink-600" : d == null ? "text-ink-600" : d > 0 ? "font-bold text-ink-900" : "text-accent-ink"}`}>
                {d == null ? "new in this run" : d === 0 ? "no change" : d > 0 ? `▲ up ${d}` : `▼ down ${-d}`}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
