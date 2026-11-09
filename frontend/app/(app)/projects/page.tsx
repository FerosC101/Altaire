"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Button, Card, EmptyState, ErrorState, LoadingBlock, Pill, StatusDot, statusTone } from "@/components/ui";
import { count, percent, relativeTime, taskLabel, titleCase } from "@/lib/format";

export default function ProjectsPage() {
  const { data, error, loading, refresh } = useApi(() => api.listProjects(100), [], { pollMs: 8000 });
  const [busy, setBusy] = useState<string | null>(null);

  async function remove(id: string, name: string) {
    if (!window.confirm(`Delete "${name}"? Its datasets, agent runs, experiments and reports are removed permanently.`)) return;
    setBusy(id);
    try {
      await api.deleteProject(id);
      await refresh();
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink-900">Projects</h1>
          <p className="mt-1 text-[13px] text-ink-500">Each project pairs one dataset with its full decision history.</p>
        </div>
        <Link href="/projects/new"><Button>Create New Project</Button></Link>
      </div>

      {loading && <Card><LoadingBlock lines={5} /></Card>}
      {error && <ErrorState message={error.message} remedy={error.remedy} onRetry={refresh} />}
      {data?.projects.length === 0 && (
        <EmptyState title="No projects yet"
                    description="A project holds a dataset, the agents' reasoning, the experiments and the final recommendation."
                    action={<Link href="/projects/new"><Button size="sm">Create New Project</Button></Link>} />
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {data?.projects.map((project) => (
          <Card key={project.id} className="flex flex-col">
            <div className="flex items-start justify-between gap-3">
              <Link href={`/projects/${project.id}`} className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <StatusDot tone={statusTone(project.status)}
                             pulse={["analyzing", "experimenting", "reflecting", "profiling"].includes(project.status)} />
                  <h2 className="truncate text-[14px] font-semibold text-ink-900 hover:text-accent">{project.name}</h2>
                </div>
              </Link>
              {project.is_demo && <Pill>Demo</Pill>}
            </div>

            <p className="mt-2 line-clamp-2 min-h-[2.4em] text-xs leading-relaxed text-ink-500">
              {project.status_detail || project.description || "No dataset uploaded yet."}
            </p>

            <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-line pt-3 text-xs">
              <div>
                <dt className="text-2xs uppercase tracking-[0.07em] text-ink-400">Task</dt>
                <dd className="mt-0.5 font-medium text-ink-800">{taskLabel(project.detected_task)}</dd>
              </div>
              <div>
                <dt className="text-2xs uppercase tracking-[0.07em] text-ink-400">Dataset</dt>
                <dd className="mt-0.5 truncate font-medium text-ink-800">
                  {project.dataset ? `${count(project.dataset.n_rows)} rows` : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-2xs uppercase tracking-[0.07em] text-ink-400">Iterations</dt>
                <dd className="mt-0.5 tabular font-medium text-ink-800">{project.current_iteration}</dd>
              </div>
              <div>
                <dt className="text-2xs uppercase tracking-[0.07em] text-ink-400">Experiments</dt>
                <dd className="mt-0.5 tabular font-medium text-ink-800">{project.experiment_count}</dd>
              </div>
            </dl>

            <div className="mt-4 flex items-end justify-between gap-3 border-t border-line pt-3">
              <div className="min-w-0">
                {project.recommendation ? (
                  <>
                    <div className="text-2xs uppercase tracking-[0.07em] text-ink-400">
                      {project.recommendation.stage === "final" ? "Final recommendation" : "Provisional"}
                    </div>
                    <div className="mt-0.5 truncate text-[13px] font-semibold text-ink-900">
                      {project.recommendation.algorithm_name}
                      <span className="ml-1.5 tabular text-xs font-normal text-ink-500">
                        {percent(project.recommendation.confidence, 0)}
                      </span>
                    </div>
                  </>
                ) : (
                  <Pill tone={statusTone(project.status)}>{titleCase(project.status)}</Pill>
                )}
                <div className="mt-1 text-2xs text-ink-400">{relativeTime(project.updated_at)}</div>
              </div>
              <Button variant="danger" size="sm" disabled={busy === project.id}
                      onClick={() => remove(project.id, project.name)}>
                {busy === project.id ? "…" : "Delete"}
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
