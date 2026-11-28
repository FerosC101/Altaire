"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import type { Dataset } from "@/lib/types";
import { EmptyState, ErrorState, LoadingBlock, Pill, buttonClass, inputClass, type Tone } from "@/components/ui";
import { bytes, count, percent, relativeTime, taskLabel } from "@/lib/format";

/* Column-mix colours: ink, grey, yellow, outline (they differ in lightness, not only hue). */
const MIX = [
  { key: "numerical_features", label: "Numerical", bar: "bg-ink-800", swatch: "bg-ink-800" },
  { key: "categorical_features", label: "Categorical", bar: "bg-[#A9ADB8]", swatch: "bg-[#A9ADB8]" },
  { key: "datetime_features", label: "Date", bar: "bg-highlight", swatch: "bg-highlight" },
  { key: "text_features", label: "Text", bar: "border-2 border-ink-800 bg-elevated", swatch: "border-2 border-ink-800" },
] as const;

const STATUS: Record<Dataset["profiling_status"], { label: string; tone: Tone }> = {
  profiled: { label: "Profiled", tone: "positive" },
  profiling: { label: "Profiling", tone: "accent" },
  pending: { label: "Waiting", tone: "neutral" },
  failed: { label: "Failed", tone: "critical" },
};

type Chip = { text: string; level: "ok" | "warn" | "issue" };

/**
 * Quality chips. The thresholds mirror the backend's own data-quality warnings
 * (core/profiling.py) so this page never disagrees with the dataset profile.
 */
function chipsFor(d: Dataset): Chip[] {
  const s = d.summary;
  if (!s) return [];
  const chips: Chip[] = [];

  chips.push(s.missing_ratio === 0
    ? { text: "no missing values", level: "ok" }
    : { text: `${percent(s.missing_ratio, 1)} missing`, level: s.missing_ratio > 0.4 ? "issue" : s.missing_ratio > 0.15 ? "warn" : "ok" });

  if (s.duplicate_rows === 0) chips.push({ text: "no duplicates", level: "ok" });
  else {
    const ratio = s.duplicate_rows / Math.max(s.rows, 1);
    chips.push({ text: `${count(s.duplicate_rows)} duplicate rows`, level: ratio > 0.05 ? "issue" : "ok" });
  }

  if (s.rows < 100) chips.push({ text: `only ${count(s.rows)} rows`, level: "issue" });
  else if (s.rows < 500) chips.push({ text: `small: ${count(s.rows)} rows`, level: "warn" });

  if (s.imbalance_ratio != null && s.imbalance_ratio > 1) {
    chips.push({
      text: `${s.imbalance_ratio.toFixed(1)} : 1 class imbalance`,
      level: s.imbalance_ratio >= 10 ? "issue" : s.imbalance_ratio >= 3 ? "warn" : "ok",
    });
  }
  return chips;
}

const CHIP_CLASS: Record<Chip["level"], string> = {
  ok: "border border-line bg-elevated text-ink-700",
  warn: "border border-highlight bg-highlight text-ink-900",
  issue: "border border-accent bg-accent text-white",
};

export default function DatasetsPage() {
  const { data, error, loading, refresh } = useApi(() => api.listDatasets(100), [], { pollMs: 10000 });
  const [query, setQuery] = useState("");

  const datasets = data?.datasets ?? [];
  const q = query.trim().toLowerCase();
  const shown = useMemo(() => datasets.filter((d) =>
    !q || `${d.name} ${d.original_filename} ${d.target_column ?? ""} ${d.project_name ?? ""}`.toLowerCase().includes(q)),
  [datasets, q]);

  return (
    <div className="space-y-6">
      <h1 className="font-serif text-[36px] font-semibold leading-tight tracking-[-0.01em] text-ink-900 md:text-[42px]">
        Datasets
      </h1>

      {loading && <LoadingBlock lines={5} />}
      {error && <ErrorState message={error.message} remedy={error.remedy} onRetry={refresh} />}
      {data && datasets.length === 0 && (
        <EmptyState title="No datasets yet"
                    description="Create a project and upload a CSV to get started."
                    action={<Link href="/projects/new" className={buttonClass("primary", "sm")}>Start a new project</Link>} />
      )}

      {datasets.length > 0 && (
        <>
          <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
            <div className="min-w-0 max-w-[560px] flex-[1_1_360px]">
              <label htmlFor="dataset-search" className="block font-mono text-[11px] uppercase tracking-[0.1em] text-ink-500">
                Find a dataset
              </label>
              <input id="dataset-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)}
                     placeholder="Search by file, target or project" className={`${inputClass} mt-1.5`} />
            </div>
            {/* Legend for the column-mix bar */}
            <div className="flex flex-wrap gap-x-5 gap-y-2 pb-3 text-[13px] text-ink-600">
              {MIX.map((m) => (
                <span key={m.key} className="flex items-center gap-2">
                  <span className={`h-3 w-3 ${m.swatch}`} />{m.label}
                </span>
              ))}
            </div>
          </div>

          <div className="stagger grid gap-5 md:grid-cols-2">
            {shown.map((d) => <DatasetCard key={d.id} dataset={d} />)}
          </div>
          {shown.length === 0 && <p className="text-[15px] text-ink-600">No datasets match “{query}”.</p>}
        </>
      )}
    </div>
  );
}

function DatasetCard({ dataset: d }: { dataset: Dataset }) {
  const status = STATUS[d.profiling_status];
  const s = d.summary;
  const profiled = d.profiling_status === "profiled" && !!s;
  const working = d.profiling_status === "profiling" || d.profiling_status === "pending";
  const failed = d.profiling_status === "failed";
  const href = `/projects/${d.project_id}/dataset`;

  const parts = s ? MIX.map((m) => ({ ...m, n: s[m.key] })).filter((m) => m.n > 0) : [];
  const mixWords = parts.map((m) => `${m.n} ${m.label.toLowerCase()}`).join(" · ");

  return (
    <Link href={href}
          className="press group block rounded-sm border border-line bg-elevated p-6 transition-[transform,border-color] duration-200 hover:-translate-y-0.5 hover:border-ink-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-800">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="truncate font-mono text-[16px] font-bold text-ink-900">{d.name}</div>
          <div className="mt-1 text-[14px] text-ink-600">
            in <span className="underline underline-offset-2">{d.project_name ?? "an unnamed project"}</span>
            {" · "}{relativeTime(d.created_at)}
          </div>
        </div>
        <Pill tone={status.tone}>{status.label}</Pill>
      </div>

      {profiled && s && (
        <>
          <div className="mt-5 flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
            <span className="font-mono text-[34px] font-bold leading-none text-ink-900">{count(s.rows)}</span>
            <span className="text-[15px] text-ink-600">rows ×</span>
            <span className="font-mono text-[34px] font-bold leading-none text-ink-900">{count(s.columns)}</span>
            <span className="text-[15px] text-ink-600">columns</span>
            <span className="ml-auto font-mono text-[12px] text-ink-600">{bytes(d.size_bytes)}</span>
          </div>

          {parts.length > 0 && (
            <>
              <div role="img" aria-label={`Column types: ${mixWords}`} className="bar-grow mt-3.5 flex h-3 gap-0.5">
                {parts.map((m) => <span key={m.key} className={m.bar} style={{ flex: `${m.n} 1 0` }} />)}
              </div>
              <div className="mt-1.5 text-[13px] text-ink-600">{mixWords}</div>
            </>
          )}

          <div className="mt-4 border-t border-line-soft pt-3.5">
            <div className="text-[15px] text-ink-800">
              {d.target_column
                ? <>Predicts <span className="font-mono font-bold text-ink-900">{d.target_column}</span></>
                : "No target column yet"}
              {s.detected_task && (
                <> · {taskLabel(s.detected_task)}
                  {s.task_confidence != null && <span className="font-mono text-[13px] text-ink-600"> ({percent(s.task_confidence, 0)})</span>}
                </>
              )}
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {chipsFor(d).map((c) => (
                <span key={c.text} className={`rounded-sm px-2.5 py-0.5 text-[13px] ${CHIP_CLASS[c.level]}`}>{c.text}</span>
              ))}
            </div>
          </div>
        </>
      )}

      {working && (
        <div className="mt-5">
          <div className="text-[15px] font-semibold text-ink-900">Profiling the data…</div>
          <div className="mt-0.5 text-[14px] text-ink-600">Types, missing values and leakage risks are being measured.</div>
          <div className="relative mt-3.5 h-1.5 overflow-hidden bg-ink-100">
            <span className="absolute inset-y-0 w-1/3 animate-sweep bg-ink-800" />
          </div>
        </div>
      )}

      {failed && (
        <div className="mt-5">
          <div className="text-[15px] font-semibold text-ink-900">This file couldn’t be read</div>
          <div className="mt-0.5 line-clamp-2 text-[14px] text-accent-ink">{d.profiling_error ?? "No reason was recorded."}</div>
          <div className="mt-3.5 text-[14px] font-semibold text-ink-900 underline underline-offset-[3px] group-hover:text-accent-ink">
            Upload a replacement →
          </div>
        </div>
      )}
    </Link>
  );
}
