"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import type { Project, Report } from "@/lib/types";
import { Button, EmptyState, ErrorState, LoadingBlock, buttonClass, inputClass } from "@/components/ui";
import { percent, relativeTime } from "@/lib/format";

/* The preview leads with the answer, then how it was reached, then the data. */
const PREVIEW_KEYS = ["final_recommendation", "self_reflection", "dataset_overview"];

export default function ReportsPage() {
  const { data, loading, error, refresh } = useApi(() => api.listProjects(100), [], { pollMs: 15000 });
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<string | null>(null);

  // Same rule as before: a report exists once the analysis has finished.
  const withReports = useMemo(() => (data?.projects ?? []).filter(
    (p) => p.status === "complete" || p.recommendation?.stage === "final"), [data]);

  useEffect(() => {
    if (!picked && withReports.length) setPicked(withReports[0].id);
  }, [withReports, picked]);

  const q = query.trim().toLowerCase();
  const shown = withReports.filter((p) =>
    !q || `${p.name} ${p.recommendation?.algorithm_name ?? ""}`.toLowerCase().includes(q));
  const selected = withReports.find((p) => p.id === picked) ?? null;

  return (
    <div className="space-y-6">
      <h1 className="font-serif text-[36px] font-semibold leading-tight tracking-[-0.01em] text-ink-900 md:text-[42px]">
        Reports
      </h1>

      {loading && <LoadingBlock lines={4} />}
      {error && <ErrorState message={error.message} remedy={error.remedy} onRetry={refresh} />}
      {data && withReports.length === 0 && (
        <EmptyState title="No completed analyses yet"
                    description="Reports appear here once a project finishes its multi-agent analysis."
                    action={<Link href="/projects/new" className={buttonClass("primary", "sm")}>Start a new project</Link>} />
      )}

      {withReports.length > 0 && (
        <div className="flex flex-wrap items-start gap-7">
          {/* Search + list */}
          <div className="min-w-0 flex-[1_1_300px]">
            <label htmlFor="report-search" className="block font-mono text-[11px] uppercase tracking-[0.1em] text-ink-500">
              Find a report
            </label>
            <input id="report-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)}
                   placeholder="Search by project or model" className={`${inputClass} mt-1.5`} />
            <ul className="stagger mt-3.5 border-y-2 border-ink-800">
              {shown.map((p) => <ReportListItem key={p.id} project={p} on={p.id === picked} onPick={() => setPicked(p.id)} />)}
            </ul>
            {shown.length === 0 && <p className="mt-3 text-[14px] text-ink-600">No reports match “{query}”.</p>}
          </div>

          {/* The paper */}
          <div className="min-w-0 flex-[2.6_1_640px]">
            {selected && <ReportPreview key={selected.id} project={selected} />}
          </div>
        </div>
      )}
    </div>
  );
}

function ReportListItem({ project, on, onPick }: { project: Project; on: boolean; onPick: () => void }) {
  const rec = project.recommendation;
  return (
    <li className="border-b border-line-soft last:border-b-0">
      <button onClick={onPick} aria-pressed={on}
              className={`w-full border-l-[3px] px-3 py-3.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-800 ${
                on ? "border-accent bg-elevated" : "border-transparent hover:bg-elevated"}`}>
        <span className="block font-serif text-[17px] font-semibold text-ink-900">{project.name}</span>
        <span className="mt-0.5 block text-[13px] text-ink-600">
          {rec ? `${rec.algorithm_name} · ${percent(rec.confidence, 0)}` : "Analysis complete"} · {relativeTime(project.updated_at)}
        </span>
      </button>
    </li>
  );
}

/* ------------------------------------------------------------ the preview */

function ReportPreview({ project }: { project: Project }) {
  const report = useApi(() => api.getReport(project.id), [project.id]);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const base = `/projects/${project.id}/report`;

  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(t);
  }, [copied]);

  if (report.loading) {
    return <div className="rounded-sm border border-line bg-elevated p-10"><LoadingBlock lines={6} /></div>;
  }
  if (report.error || !report.data) {
    return (
      <EmptyState title="This report hasn’t been generated yet"
                  description={report.error?.message ?? "Generate it from the persisted results of the analysis."}
                  action={<Button size="sm" disabled={busy} onClick={async () => {
                    setBusy(true);
                    try { await api.getReport(project.id, true); await report.refresh(); } finally { setBusy(false); }
                  }}>{busy ? "Generating…" : "Generate now"}</Button>} />
    );
  }

  const r: Report = report.data;
  const numbered = r.sections.map((s, i) => ({ ...s, num: String(i + 1).padStart(2, "0") }));
  const preview = PREVIEW_KEYS.map((k) => numbered.find((s) => s.key === k)).filter(Boolean) as typeof numbered;
  const shownSections = preview.length ? preview : numbered.slice(0, 3);
  const confidence = project.recommendation ? percent(project.recommendation.confidence, 0) : "—";

  function download() {
    const blob = new Blob([r.markdown], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `altair-report-${project.id.slice(0, 8)}-v${r.version}.md`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="page-enter flex flex-wrap items-start gap-5">
      <article aria-label="Report preview"
               className="min-w-0 flex-[999_1_460px] rounded-sm border border-line bg-elevated px-6 py-8 md:px-11 md:py-10">
        <div className="kicker text-[12px]">ALTAIR research report · version {r.version}</div>
        <h2 className="mt-3 font-serif text-[28px] font-semibold leading-tight text-ink-900 md:text-[32px]">{project.name}</h2>

        <dl className="rule-top rule-bottom mt-4 grid grid-cols-3 gap-3 py-3.5">
          <div>
            <dt className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-500">Initial</dt>
            <dd className="mt-0.5 font-serif text-[17px] font-semibold text-ink-500">{r.initial_recommendation ?? "—"}</dd>
          </div>
          <div>
            <dt className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-500">Final</dt>
            <dd className="mt-0.5 font-serif text-[17px] font-semibold text-ink-900">{r.final_recommendation ?? "—"}</dd>
          </div>
          <div>
            <dt className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-500">Confidence</dt>
            <dd className="mt-0.5 font-mono text-[22px] font-bold text-accent">{confidence}</dd>
          </div>
        </dl>

        <div className="prose-report">
          {shownSections.map((s) => (
            <section key={s.key} className="mt-7">
              <h2><span className="text-ink-500">{s.num}</span> · {s.title}</h2>
              <p>{s.body}</p>
            </section>
          ))}
        </div>

        <div className="mt-7 border-t border-line-soft pt-4">
          <Link href={base} className="text-[15px] font-semibold text-ink-900 underline underline-offset-[3px] hover:text-accent-ink">
            Continue reading the full report ({r.sections.length} sections) →
          </Link>
        </div>
      </article>

      <aside className="grid min-w-0 flex-[1_1_220px] gap-4">
        <nav aria-label="Report contents" className="border-t-2 border-ink-800 pt-2.5">
          <div className="font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-ink-900">Contents</div>
          <ol className="mt-2">
            {numbered.map((s) => (
              <li key={s.key} className="flex gap-2 py-[3px] text-[13px]">
                <span className="font-mono text-ink-600">{s.num}</span>
                <Link href={`${base}#${s.key}`} className="text-ink-800 hover:text-accent-ink hover:underline">{s.title}</Link>
              </li>
            ))}
          </ol>
        </nav>

        <div className="rounded-sm border border-line border-t-4 border-t-highlight bg-elevated p-4">
          <div className="font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-ink-900">Export</div>
          <div className="mt-2.5 grid gap-2">
            <Button variant="dark" size="sm" onClick={download}>Download .md</Button>
            <Button variant="secondary" size="sm" aria-live="polite" onClick={async () => {
              try { await navigator.clipboard.writeText(r.markdown); setCopied(true); } catch { /* clipboard unavailable */ }
            }}>{copied ? "Copied" : "Copy Markdown"}</Button>
          </div>
          <div className="mt-2.5 font-mono text-[11px] text-ink-600">Generated {relativeTime(r.created_at)}</div>
        </div>
      </aside>
    </div>
  );
}
