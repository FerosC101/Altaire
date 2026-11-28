"use client";

import { useRouter } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { api, AltairApiError } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Button, Card, ErrorState, Label, PageTitle, buttonClass, inputClass } from "@/components/ui";
import { bytes } from "@/lib/format";

type Stage = "form" | "creating" | "uploading";

export default function NewProjectPage() {
  const router = useRouter();
  const { data: status } = useApi(() => api.getStatus(), []);
  const inputRef = useRef<HTMLInputElement>(null);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [datasetName, setDatasetName] = useState("");
  const [target, setTarget] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [stage, setStage] = useState<Stage>("form");
  const [error, setError] = useState<AltairApiError | null>(null);

  const maxMb = status?.limits.max_upload_mb ?? 200;

  const pick = useCallback((selected: File | null) => {
    setError(null);
    if (!selected) return;
    const lower = selected.name.toLowerCase();
    if (!lower.endsWith(".csv") && !lower.endsWith(".tsv")) {
      setError(new AltairApiError(400, {
        code: "unsupported_file_type",
        message: `"${selected.name}" is not a CSV or TSV file.`,
        remedy: "ALTAIR accepts .csv and .tsv files. Export your data as CSV and try again.",
      }));
      return;
    }
    if (selected.size > maxMb * 1024 * 1024) {
      setError(new AltairApiError(413, {
        code: "file_too_large",
        message: `The file is ${bytes(selected.size)}; the limit is ${maxMb} MB.`,
        remedy: "Sample the dataset before uploading, or raise ALTAIR_MAX_UPLOAD_MB on the server.",
      }));
      return;
    }
    setFile(selected);
    if (!datasetName) setDatasetName(selected.name.replace(/\.(csv|tsv)$/i, ""));
    if (!name) setName(selected.name.replace(/\.(csv|tsv)$/i, "").replace(/[-_]+/g, " "));
  }, [datasetName, maxMb, name]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError(new AltairApiError(400, { code: "invalid_request", message: "A project name is required." }));
      return;
    }

    let projectId: string;
    try {
      setStage("creating");
      const project = await api.createProject({ name: name.trim(), description: description.trim() });
      projectId = project.id;
    } catch (err) {
      setStage("form");
      setError(err instanceof AltairApiError ? err : new AltairApiError(0, { message: String(err) }));
      return;
    }

    if (!file) {
      router.push(`/projects/${projectId}/dataset`);
      return;
    }

    try {
      setStage("uploading");
      const form = new FormData();
      form.append("file", file);
      form.append("project_id", projectId);
      form.append("name", datasetName.trim() || file.name);
      form.append("target_column", target.trim());
      form.append("auto_analyze", "true");
      await api.uploadDataset(form);
      router.push(`/projects/${projectId}/agents`);
    } catch (err) {
      setStage("form");
      setError(err instanceof AltairApiError ? err : new AltairApiError(0, { message: String(err) }));
    }
  }

  const busy = stage !== "form";

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageTitle title="Create a project"
                 description="Upload a CSV and ALTAIR profiles it immediately, then runs the full multi-agent analysis." />

      {error && <ErrorState title="Cannot continue" message={error.message} remedy={error.remedy} />}

      <form onSubmit={submit} className="space-y-6">
        <Card>
          <StepHeader n={1} title="Project" description="A name you will recognise in the dashboard." />
          <div className="space-y-4">
            <div>
              <label htmlFor="project-name"><Label>Project name</Label></label>
              <input id="project-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={200}
                     placeholder="House Price Prediction"
                     className={`${inputClass} mt-1.5`} />
            </div>
            <div>
              <label htmlFor="project-description">
                <Label>Description <span className="normal-case tracking-normal">(optional)</span></Label>
              </label>
              <textarea id="project-description" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={4000}
                        placeholder="What question is this dataset meant to answer?"
                        className={`${inputClass} mt-1.5 resize-y`} />
            </div>
          </div>
        </Card>

        <Card>
          <StepHeader n={2} title="Dataset"
                      description={`CSV or TSV, up to ${maxMb} MB. Uploads are treated as untrusted input: validated, stored content-addressed, and never executed.`} />

          <div
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); pick(e.dataTransfer.files?.[0] ?? null); }}
            onClick={() => inputRef.current?.click()}
            role="button" tabIndex={0}
            onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); inputRef.current?.click(); } }}
            aria-label="Choose a CSV or TSV file to upload"
            className={`flex cursor-pointer flex-col items-center justify-center rounded-sm border-2 border-dashed px-6 py-10 text-center transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-800 ${
              dragging ? "border-ink-800 bg-ink-50" : "border-line bg-surface hover:border-ink-800"
            }`}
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

          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="dataset-name"><Label>Dataset name</Label></label>
              <input id="dataset-name" value={datasetName} onChange={(e) => setDatasetName(e.target.value)} maxLength={200}
                     placeholder="Taken from the filename"
                     className={`${inputClass} mt-1.5`} />
            </div>
            <div>
              <label htmlFor="target-column">
                <Label>Target column <span className="normal-case tracking-normal">(optional)</span></Label>
              </label>
              <input id="target-column" value={target} onChange={(e) => setTarget(e.target.value)} maxLength={300}
                     placeholder="Detected automatically"
                     className={`${inputClass} mt-1.5 font-mono`} />
              <p className="mt-1.5 text-xs leading-relaxed text-ink-500">
                Leave blank and ALTAIR will identify the target itself, reporting a confidence and the
                reasons — you can override it afterwards.
              </p>
            </div>
          </div>
        </Card>

        <div className="flex items-center justify-between gap-4">
          <p className="text-[13px] text-ink-600">
            {file ? "Profiling and the agent pipeline start as soon as the upload completes."
                  : "You can create the project now and upload a dataset next."}
          </p>
          <Button type="submit" disabled={busy}>
            {stage === "creating" ? "Creating…" : stage === "uploading" ? "Uploading…" : file ? "Create and analyze" : "Create project"}
          </Button>
        </div>
      </form>
    </div>
  );
}

function StepHeader({ n, title, description }: { n: number; title: string; description: string }) {
  return (
    <div className="mb-4 flex items-start gap-3 border-b border-line-soft pb-3">
      <span className="flex h-[26px] w-[26px] shrink-0 items-center justify-center bg-ink-800 font-mono text-[13px] font-bold text-white">
        {n}
      </span>
      <div className="min-w-0">
        <h2 className="text-[16px] font-semibold text-ink-900">{title}</h2>
        <p className="mt-0.5 text-[13px] leading-relaxed text-ink-500">{description}</p>
      </div>
    </div>
  );
}
