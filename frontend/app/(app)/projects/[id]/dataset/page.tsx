"use client";

import { useParams } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { api, AltairApiError } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import {
  Button, Card, ErrorState, Figure, Label, LoadingBlock, NoteMarker, Pill, SectionHeader,
  Stat, StatGroup, Table, TableCaption, Td, Th, buttonClass, inputClass, severityTone,
} from "@/components/ui";
import { sectionKicker } from "@/components/projectSections";
import { ClassDistributionChart, FeatureAssociationChart, HistogramChart } from "@/components/charts";
import { bytes, count, metric, percent, taskLabel, titleCase } from "@/lib/format";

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
  const highFindings = profile.warnings.filter((w) => w.severity === "high");

  return (
    <div className="space-y-6">
      <div className="kicker">{sectionKicker("dataset")}</div>
      <Card>
        <SectionHeader
          title="Dataset Uploaded"
          description={`${dataset.original_filename} · ${bytes(dataset.size_bytes)}${profile.sampled ? ` · profiled on a ${count(profile.rows)}-row sample of ${count(profile.source_rows)}` : ""}`}
        />
        <StatGroup className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-6">
          <Stat label="Rows" value={count(profile.rows)} />
          <Stat label="Columns" value={count(profile.features)} />
          <Stat label="Numerical" value={count(profile.numerical_features)} />
          <Stat label="Categorical" value={count(profile.categorical_features)} />
          <Stat label="Missing values" value={percent(profile.missing_ratio)}
                sub={profile.missing_ratio > 0.15 ? <span className="bg-highlight px-1 text-ink-900">above 15%</span> : undefined} />
          <Stat label="Duplicate rows" value={count(profile.duplicate_rows)}
                sub={profile.duplicate_rows > 0 ? <span className="bg-highlight px-1 text-ink-900">duplicates present</span> : undefined} />
        </StatGroup>
      </Card>

      <div className="grid gap-6 lg:grid-cols-[1fr_1.2fr]">
        <TargetPanel datasetId={dataset.id} profile={profile} columns={columns.map((c) => c.name)}
                     targetSource={dataset.target_source} onChanged={() => { project.refresh(); detail.refresh(); }} />

        <Card>
          <SectionHeader title="Detected Task"
                         description="Determined from the target's type, cardinality and value distribution." />
          <div className="flex flex-wrap items-end gap-8">
            <div>
              <div className="font-serif text-[28px] font-semibold leading-tight text-ink-900">
                {taskLabel(profile.task)}
              </div>
              {!profile.task_supported && (
                <Pill tone="critical" className="mt-2">Not supported by the experiment engine</Pill>
              )}
            </div>
            <div>
              <Label>Confidence</Label>
              <div className="mt-1.5 text-[22px] font-bold leading-tight">
                <span className="mark">{percent(profile.task_confidence, 0)}</span>
              </div>
            </div>
          </div>
          <p className="mt-4 border-t border-line-soft pt-3 font-serif text-[15px] leading-relaxed text-ink-700">
            <span className="font-sans text-[13px] font-semibold text-ink-900">Reason: </span>{profile.task_reason}
          </p>
        </Card>
      </div>

      {profile.warnings.length > 0 && (
        <Card>
          <SectionHeader title="Data-quality findings"
                         description="Detected deterministically from the data. These drive what the agents argue about." />
          <ul className="border-y-2 border-ink-800">
            {profile.warnings.map((warning, index) => (
              <li key={`${warning.code}-${index}`}
                  className="grid gap-x-4 gap-y-1.5 border-b border-line-soft py-3 last:border-b-0 sm:grid-cols-[120px_1fr]">
                <div className="flex items-start gap-2">
                  {warning.severity === "high" && <NoteMarker n={highFindings.indexOf(warning) + 1} tone="red" />}
                  <Pill tone={severityTone(warning.severity)} className="mt-0.5">{warning.severity}</Pill>
                </div>
                <div className="min-w-0">
                  <p className="text-[14px] font-semibold text-ink-900">
                    {titleCase(warning.code)}
                    {warning.feature && <span className="ml-2 font-mono text-[12.5px] font-normal text-ink-600">{warning.feature}</span>}
                  </p>
                  <p className="mt-0.5 font-serif text-[15px] leading-relaxed text-ink-700">{warning.message}</p>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {profile.class_distribution.length > 0 && (
          <Figure number={++figure} title="Class distribution"
                  caption={<>Rows per class of <span className="font-mono">{profile.target}</span>, labelled with each class&apos;s share.
                    {profile.imbalance && <> {profile.imbalance.ratio.toFixed(1)}:1 imbalance — minority class &ldquo;{profile.imbalance.minority_class}&rdquo; has {count(profile.imbalance.min_class_count)} examples.</>}</>}>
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
          <Figure number={++figure} title="Feature association with target"
                  caption="Pearson r, correlation ratio (η) or Cramér's V, chosen by variable type. Top ten features.">
            <FeatureAssociationChart relationships={profile.target_relationships} />
          </Figure>
        )}
      </div>

      <Card>
        <SectionHeader title="Columns" />
        <TableCaption number={1}>Column profile: {columns.length} columns profiled individually. The target row is highlighted.</TableCaption>
        <Table>
          <thead>
            <tr>
              <Th>Column</Th><Th>Type</Th><Th align="right">Missing</Th><Th align="right">Unique</Th>
              <Th align="right">Cardinality</Th><Th align="right">Outliers</Th><Th>Notes</Th>
            </tr>
          </thead>
          <tbody>
            {columns.map((column) => (
              <tr key={column.name} className={column.name === profile.target ? "bg-accent-soft" : undefined}>
                <Td>
                  <span className="font-mono text-[12.5px] font-bold text-ink-900">{column.name}</span>
                  {column.name === profile.target && <Pill tone="accent" className="ml-2">target</Pill>}
                </Td>
                <Td><span className="text-ink-700">{titleCase(column.kind)}</span></Td>
                <Td align="right" mono>{percent(column.missing_ratio, 1)}</Td>
                <Td align="right" mono>{count(column.unique)}</Td>
                <Td align="right" mono>{column.cardinality_ratio.toFixed(3)}</Td>
                <Td align="right" mono>{column.outliers ? count(column.outliers.count) : "—"}</Td>
                <Td>
                  <div className="flex flex-wrap gap-1">
                    {column.is_id_like && <Pill tone="caution">identifier</Pill>}
                    {column.is_constant && <Pill tone="caution">constant</Pill>}
                    {column.is_near_constant && <Pill tone="caution">near-constant</Pill>}
                    {column.notes.length > 0 && !column.is_id_like && !column.is_near_constant && (
                      <span className="text-xs text-ink-600">{column.notes[0]}</span>
                    )}
                  </div>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------- target panel */

function TargetPanel({
  datasetId, profile, columns, targetSource, onChanged,
}: {
  datasetId: string; profile: NonNullable<ReturnType<typeof Object>> & any;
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

  const detection = profile.target_detection;

  return (
    <Card>
      <SectionHeader title="Target"
                     description={targetSource === "user"
                       ? "Set explicitly by you."
                       : "Inferred by ALTAIR. Override it if this is not the column you want to predict."} />
      <div className="font-mono text-[24px] font-bold text-ink-900">{profile.target ?? "none"}</div>
      {detection?.reasons?.length > 0 && targetSource !== "user" && (
        <ul className="mt-3 space-y-1">
          {detection.reasons.slice(0, 3).map((reason: string) => (
            <li key={reason} className="text-[13px] leading-relaxed text-ink-600">— {reason}</li>
          ))}
          <li className="text-xs tabular text-ink-500">
            Detection confidence {percent(detection.confidence, 0)}
          </li>
        </ul>
      )}

      <div className="mt-4 border-t border-line-soft pt-3">
        <label htmlFor="target-select"><Label>Change target column</Label></label>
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
        <p className="mt-2 text-xs leading-relaxed text-ink-500">
          Changing the target re-profiles the dataset; re-run the analysis afterwards.
        </p>
        {error && <p role="alert" className="mt-2 text-xs text-accent-ink">{error}</p>}
      </div>
    </Card>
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
