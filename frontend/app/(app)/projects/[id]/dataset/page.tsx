"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { api, AltairApiError } from "@/lib/api";
import type { ColumnProfile, DatasetProfile } from "@/lib/types";
import { useApi } from "@/lib/hooks";
import {
  Button, Card, ErrorState, Figure, Label, LoadingBlock, SectionHeader, buttonClass, inputClass,
} from "@/components/ui";
import { sectionKicker } from "@/components/projectSections";
import { ClassDistributionChart, FeatureAssociationChart, HistogramChart } from "@/components/charts";
import { bytes, count, metric, percent, taskLabel } from "@/lib/format";

export default function DatasetPage() {
  const { id } = useParams<{ id: string }>();
  const project = useApi(() => api.getProject(id), [id], { pollMs: 6000 });
  const datasetId = project.data?.dataset?.id;
  const profiling = project.data?.dataset?.profiling_status;

  const detail = useApi(
    () => (datasetId ? api.getProfile(datasetId) : Promise.resolve(null as never)),
    [datasetId],
    { pollMs: profiling === "profiling" || profiling === "pending" ? 2500 : 0, immediate: !!datasetId },
  );

  if (!project.data) return <Card><LoadingBlock lines={4} /></Card>;
  if (!project.data.dataset) {
    return (
      <div className="space-y-6">
        <div className="kicker">{sectionKicker("dataset")}</div>
        <UploadPanel projectId={id} onDone={() => project.refresh()} />
      </div>
    );
  }

  const dataset = project.data.dataset;

  if (dataset.profiling_status === "failed") {
    return (
      <div className="space-y-6">
        <div className="kicker">{sectionKicker("dataset")}</div>
        <ErrorState title="Profiling failed"
                    message={dataset.profiling_error ?? "The dataset could not be profiled."}
                    remedy="Correct the file and upload it again." />
        <UploadPanel projectId={id} onDone={() => project.refresh()} title="Upload a replacement dataset" />
      </div>
    );
  }

  const profile = detail.data?.profile;
  if (!profile) {
    return (
      <Card>
        <SectionHeader title="Profiling in progress"
                       description={`${dataset.name} — ALTAIR is computing types, missingness, cardinality, correlations, outliers and leakage risks.`} />
        <LoadingBlock lines={5} />
      </Card>
    );
  }

  const columns = detail.data?.columns ?? [];
  let figure = 0;
  const story = describeData(profile, columns);
  const notes = profile.warnings.filter((w) => w.severity !== "info");

  return (
    <div className="flex flex-wrap items-start gap-12">
      <div className="min-w-0 flex-[999_1_560px] space-y-9">
        <section className="space-y-3.5">
          <div className="kicker">{sectionKicker("dataset")}</div>
          <h2 className="font-serif text-[30px] font-semibold leading-tight tracking-[-0.015em] text-ink-900">{story.headline}</h2>
          <p className="max-w-[640px] text-[16px] leading-relaxed text-ink-700">{story.body}</p>
          <dl className="mt-2 flex flex-wrap border-y border-line-soft">
            {story.stats.map((stat, i) => (
              <div key={stat.label} className={`flex flex-[1_1_130px] flex-col gap-0.5 py-3.5 ${i === 0 ? "pr-5" : "border-l border-line-soft px-5"}`}>
                <dt className="text-[13px] text-ink-500">{stat.label}</dt>
                <dd className="font-mono text-[24px] text-ink-900">
                  {stat.value}{stat.of && <span className="text-[14px] text-ink-500"> {stat.of}</span>}
                </dd>
              </div>
            ))}
          </dl>
          <p className="font-mono text-[12px] text-ink-500">
            {dataset.original_filename} · {bytes(dataset.size_bytes)}
            {profile.sampled && ` · profiled on a ${count(profile.rows)}-row sample of ${count(profile.source_rows)}`}
          </p>
        </section>

        <section className="space-y-3">
          <ColumnsTable columns={columns} target={profile.target} />
        </section>

        {(profile.class_distribution.length > 0 || profile.target_stats?.histogram?.length || profile.target_relationships.length > 0) && (
          <section className="space-y-4">
            <h3 className="font-serif text-[19px] font-semibold text-ink-900">Charts</h3>
            <div className="grid gap-6 lg:grid-cols-2">
              {profile.class_distribution.length > 0 && (
                <Figure number={++figure} title="Class distribution"
                        caption={<>Rows per class of <span className="font-mono">{profile.target}</span>.
                          {profile.imbalance && <> {profile.imbalance.ratio.toFixed(1)}:1 imbalance; the smallest class, &ldquo;{profile.imbalance.minority_class}&rdquo;, has {count(profile.imbalance.min_class_count)} rows.</>}</>}>
                  <ClassDistributionChart classes={profile.class_distribution} />
                </Figure>
              )}
              {profile.target_stats?.histogram?.length ? (
                <Figure number={++figure} title="Target distribution"
                        caption={`Histogram of the target. Skew ${metric(profile.target_stats.stats.skew as number, 2)} · ${count(profile.target_stats.outliers?.count)} outliers by the 1.5×IQR rule.`}>
                  <HistogramChart bins={profile.target_stats.histogram} />
                </Figure>
              ) : null}
              {profile.target_relationships.length > 0 && (
                <Figure number={++figure} title="Which columns move with the target"
                        caption="Pearson r, correlation ratio (η) or Cramér's V, chosen by variable type. Top ten columns.">
                  <FeatureAssociationChart relationships={profile.target_relationships} />
                </Figure>
              )}
            </div>
          </section>
        )}
      </div>

      <aside aria-label="Notes on the data" className="min-w-0 flex-[1_1_300px] space-y-7">
        <TargetPanel datasetId={dataset.id} profile={profile} columns={columns.map((c) => c.name)}
                     targetSource={dataset.target_source} onChanged={() => { project.refresh(); detail.refresh(); }} />

        {notes.length > 0 && (
          <section className="space-y-5 border-t border-line-soft pt-5">
            {notes.map((warning, index) => (
              <div key={`${warning.code}-${index}`} className="space-y-1.5">
                <div className="flex items-center gap-2 font-mono text-[12px] uppercase tracking-[0.04em] text-ink-500">
                  <span aria-hidden className={`h-[7px] w-[7px] ${warning.severity === "high" ? "bg-accent" : warning.severity === "medium" ? "bg-highlight" : "bg-ink-300"}`} />
                  {warning.severity === "high" ? "Needs attention" : warning.severity === "medium" ? "Worth a look" : "Note"}
                  <span className="sr-only">({warning.severity} severity)</span>
                </div>
                <p className="text-[15px] leading-relaxed text-ink-800">
                  {warning.feature && <code className="mr-1 font-mono text-[13px] text-ink-900">{warning.feature}</code>}
                  {warning.message}
                </p>
              </div>
            ))}
          </section>
        )}

        <Link href={`/projects/${id}/analysis`} className="block border-t border-line-soft pt-5 text-[15px] text-accent-ink underline underline-offset-2 hover:text-ink-900">
          Next: 2 · Task
        </Link>
      </aside>
    </div>
  );
}

/* --------------------------------------------------------- plain summary */

type Profile = DatasetProfile;
type Column = ColumnProfile;

/** A headline, a plain-language paragraph and the key numbers, all from the profile. */
function describeData(profile: Profile, columns: Column[]) {
  const high = profile.warnings.filter((w) => w.severity === "high").length;
  const medium = profile.warnings.filter((w) => w.severity === "medium").length;
  const ids = columns.filter((c) => c.is_id_like || c.is_constant);
  const numeric = profile.numerical_features;
  const categorical = profile.categorical_features;
  const mix = numeric >= categorical * 2 ? "mostly numeric" : categorical >= numeric * 2 ? "mostly categorical" : "a mix of numbers and categories";

  const quality = high > 0 ? `${high} problem${high === 1 ? "" : "s"} to fix first`
    : medium > 0 ? `${medium} thing${medium === 1 ? "" : "s"} worth a look` : "nothing that blocks training";
  const headline = `${high === 0 ? "Usable data" : "Data that needs attention"}: ${mix}, ${quality}`;

  const sentences: string[] = [];
  if (profile.target) sentences.push(`ALTAIR will predict ${profile.target} (${taskLabel(profile.task).toLowerCase()}).`);
  const minority = profile.class_distribution.length > 1
    ? [...profile.class_distribution].sort((a, b) => a.ratio - b.ratio)[0] : null;
  if (minority && profile.imbalance) {
    sentences.push(`The classes are uneven: “${minority.label}” is only ${percent(minority.ratio, 0)} of rows, so models are judged by a measure that isn’t fooled by that.`);
  }
  if (profile.missing_ratio > 0) {
    sentences.push(`${percent(profile.missing_ratio)} of cells are empty; they are filled in during training, inside each fold.`);
  }
  if (ids.length > 0) {
    sentences.push(`${ids.length === 1 ? "One column" : `${ids.length} columns`} only identif${ids.length === 1 ? "ies" : "y"} rows or never change${ids.length === 1 ? "s" : ""}, so ${ids.length === 1 ? "it is" : "they are"} left out.`);
  }

  const used = Math.max(0, profile.features - ids.length);
  const stats: { label: string; value: string; of?: string }[] = [
    { label: "Rows", value: count(profile.rows) },
    { label: "Columns used", value: count(used), of: `of ${count(profile.features)}` },
    { label: "Missing cells", value: percent(profile.missing_ratio) },
  ];
  if (minority) stats.push({ label: `“${minority.label}” share`, value: percent(minority.ratio, 1) });
  else stats.push({ label: "Duplicate rows", value: count(profile.duplicate_rows) });

  return { headline, body: sentences.join(" "), stats };
}

/* ------------------------------------------------------------ columns table */

function Shape({ column, target }: { column: Column; target: boolean }) {
  const values = column.histogram.length
    ? column.histogram.map((b) => b.count)
    : column.top_values.slice(0, 8).map((v) => v.count);
  if (!values.length || column.is_id_like) return <span className="text-ink-300">—</span>;
  const max = Math.max(...values) || 1;
  return (
    <span aria-hidden className="flex h-[22px] items-end gap-[2px]">
      {values.slice(0, 12).map((v, i) => (
        <span key={i} className={`w-[7px] ${target ? "bg-accent" : "bg-ink-800"}`}
              style={{ height: `${Math.max(2, Math.round((v / max) * 22))}px` }} />
      ))}
    </span>
  );
}

function ColumnsTable({ columns, target }: { columns: Column[]; target: string | null }) {
  const [query, setQuery] = useState("");
  const shown = columns.filter((c) => c.name.toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="font-serif text-[19px] font-semibold text-ink-900">Columns</h3>
        <label className="flex items-center gap-2 text-[14px] text-ink-600">
          Find
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="column name"
                 className="min-h-[38px] w-[200px] rounded-sm border border-input-line bg-elevated px-2.5 font-mono text-[13px] text-ink-900 focus:outline focus:outline-2 focus:outline-ink-800" />
        </label>
      </div>
      <div className="scroll-thin overflow-x-auto">
        <table className="w-full min-w-[620px] border-collapse text-[14px]">
          <thead>
            <tr className="text-left text-[13px] text-ink-500">
              <th className="border-b border-ink-800 py-2 pr-3 font-medium">Column</th>
              <th className="border-b border-ink-800 px-3 py-2 font-medium">Kind</th>
              <th className="border-b border-ink-800 px-3 py-2 text-right font-medium">Missing</th>
              <th className="border-b border-ink-800 px-3 py-2 text-right font-medium">Distinct</th>
              <th className="border-b border-ink-800 py-2 pl-3 font-medium">Shape</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((column) => {
              const isTarget = column.name === target;
              const note = isTarget ? "what we predict"
                : column.is_id_like ? "left out: identifies rows"
                : column.is_constant ? "left out: never changes"
                : column.is_near_constant ? "almost always the same value"
                : column.notes[0] ?? "";
              return (
                <tr key={column.name}>
                  <td className="border-b border-line-soft py-2.5 pr-3">
                    <code className={`font-mono text-[13px] font-medium ${column.is_id_like || column.is_constant ? "text-ink-500" : "text-ink-900"}`}>{column.name}</code>
                    {note && <div className={`text-[12px] ${isTarget ? "text-accent-ink" : "text-ink-500"}`}>{note}</div>}
                  </td>
                  <td className="border-b border-line-soft px-3 py-2.5 text-ink-700">{isTarget ? `target · ${column.kind}` : column.kind}</td>
                  <td className="border-b border-line-soft px-3 py-2.5 text-right font-mono text-[13px]">{percent(column.missing_ratio, 1)}</td>
                  <td className="border-b border-line-soft px-3 py-2.5 text-right font-mono text-[13px]">{count(column.unique)}</td>
                  <td className="border-b border-line-soft py-2.5 pl-3"><Shape column={column} target={isTarget} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {shown.length === 0 && <p className="text-[14px] text-ink-500">No column matches &ldquo;{query}&rdquo;.</p>}
    </>
  );
}

/* ------------------------------------------------------------- target panel */

function TargetPanel({
  datasetId, profile, columns, targetSource, onChanged,
}: {
  datasetId: string; profile: Profile;
  columns: string[]; targetSource: string; onChanged: () => void;
}) {
  const [value, setValue] = useState<string>(profile.target ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>("");

  async function save() {
    setSaving(true);
    setError("");
    try {
      await api.setTarget(datasetId, value || null);
      onChanged();
    } catch (err) {
      setError(err instanceof AltairApiError ? `${err.message} ${err.remedy}` : String(err));
    } finally {
      setSaving(false);
    }
  }

  const classes = [...profile.class_distribution].sort((a, b) => b.ratio - a.ratio);

  return (
    <section className="space-y-3">
      <h3 className="font-serif text-[17px] font-semibold text-ink-900">
        Target: <span className="font-mono text-[16px]">{profile.target ?? "none"}</span>
      </h3>
      <p className="text-[13px] text-ink-500">
        {targetSource === "user" ? "Chosen by you." : `Picked by ALTAIR${profile.target_detection ? ` (${percent(profile.target_detection.confidence, 0)} sure)` : ""}.`}
      </p>
      {classes.length > 1 && classes.length <= 6 && (
        <div>
          <div aria-hidden className="flex h-2.5">
            {classes.map((c, i) => (
              <span key={c.label} style={{ width: `${c.ratio * 100}%` }}
                    className={i === classes.length - 1 ? "bg-accent" : i % 2 === 0 ? "bg-ink-800" : "bg-ink-400"} />
            ))}
          </div>
          <div className="mt-1.5 flex flex-wrap justify-between gap-x-3 font-mono text-[13px]">
            {classes.map((c, i) => (
              <span key={c.label} className={i === classes.length - 1 ? "text-accent-ink" : "text-ink-800"}>
                {c.label} · {count(c.count)}
              </span>
            ))}
          </div>
        </div>
      )}
      {!profile.task_supported && (
        <p className="rounded-sm bg-accent-soft px-2.5 py-1.5 text-[13px] text-accent-ink">The experiment engine can&rsquo;t train on this kind of target yet.</p>
      )}

      <div className="pt-1">
        <label htmlFor="target-select" className="text-[13px] text-ink-600">Predict a different column</label>
        <div className="mt-1.5 flex items-center gap-2">
          <select id="target-select" value={value} onChange={(e) => setValue(e.target.value)}
                  className={`${inputClass} flex-1 font-mono text-[13px]`}>
            <option value="">(let ALTAIR decide)</option>
            {columns.map((column) => <option key={column} value={column}>{column}</option>)}
          </select>
          <Button variant="secondary" disabled={saving || value === (profile.target ?? "")} onClick={save}>
            {saving ? "Saving…" : "Apply"}
          </Button>
        </div>
        <p className="mt-1.5 text-[12px] leading-relaxed text-ink-500">This re-profiles the data; run the analysis again afterwards.</p>
        {error && <p role="alert" className="mt-2 text-xs text-accent-ink">{error}</p>}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------ upload panel */

function UploadPanel({
  projectId, onDone, title = "Upload a dataset",
}: { projectId: string; onDone: () => void; title?: string }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [target, setTarget] = useState("");
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<AltairApiError | null>(null);

  const pick = useCallback((selected: File | null) => {
    if (!selected) return;
    if (!/\.(csv|tsv)$/i.test(selected.name)) {
      setError(new AltairApiError(400, {
        message: `"${selected.name}" is not a CSV or TSV file.`,
        remedy: "ALTAIR accepts .csv and .tsv files.",
      }));
      return;
    }
    setError(null);
    setFile(selected);
  }, []);

  async function upload() {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      form.append("project_id", projectId);
      form.append("name", file.name);
      form.append("target_column", target.trim());
      form.append("auto_analyze", "true");
      await api.uploadDataset(form);
      onDone();
    } catch (err) {
      setError(err instanceof AltairApiError ? err : new AltairApiError(0, { message: String(err) }));
    } finally {
      setUploading(false);
    }
  }

  return (
    <Card>
      <SectionHeader title={title}
                     description="CSV or TSV. Profiling and the agent pipeline start automatically once it lands." />
      {error && <div className="mb-4"><ErrorState message={error.message} remedy={error.remedy} /></div>}
      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files?.[0] ?? null); }}
        onClick={() => inputRef.current?.click()}
        role="button" tabIndex={0}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); inputRef.current?.click(); } }}
        aria-label="Choose a CSV or TSV file to upload"
        className={`flex cursor-pointer flex-col items-center justify-center rounded-sm border-2 border-dashed px-6 py-12 text-center transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-800 ${
          dragging ? "border-ink-800 bg-ink-50" : "border-line bg-surface hover:border-ink-800"}`}
      >
        <input ref={inputRef} type="file" accept=".csv,.tsv,text/csv" className="hidden"
               onChange={(e) => pick(e.target.files?.[0] ?? null)} />
        {file ? (
          <>
            <p className="font-mono text-[14px] font-bold text-ink-900">{file.name}</p>
            <p className="mt-1 text-xs tabular text-ink-500">{bytes(file.size)}</p>
            <span className={`${buttonClass("secondary", "sm")} mt-4`}>Choose a different file</span>
          </>
        ) : (
          <>
            <p className="font-serif text-[18px] font-semibold text-ink-900">Drag and drop a CSV here</p>
            <p className="mt-1 text-[13px] text-ink-500">or</p>
            <span className={`${buttonClass("secondary", "sm")} mt-2`}>Select a file</span>
          </>
        )}
      </div>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-[240px] flex-1">
          <label htmlFor="upload-target"><Label>Target column (optional)</Label></label>
          <input id="upload-target" value={target} onChange={(e) => setTarget(e.target.value)}
                 placeholder="Detected automatically"
                 className={`${inputClass} mt-1.5`} />
        </div>
        <Button disabled={!file || uploading} onClick={upload}>
          {uploading ? "Uploading…" : "Upload and analyze"}
        </Button>
      </div>
    </Card>
  );
}
