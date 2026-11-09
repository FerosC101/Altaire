"use client";

import Link from "next/link";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Button, Card, EmptyState, ErrorState, LoadingBlock, Pill, ProgressBar, SectionHeader, Stat, StatusDot, statusTone } from "@/components/ui";
import { count, percent, relativeTime, taskLabel, titleCase } from "@/lib/format";

export default function DashboardPage() {
  const { data: stats } = useApi(() => api.getStats(), [], { pollMs: 15000 });
  const projects = useApi(() => api.listProjects(8), [], { pollMs: 8000 });
  const datasets = useApi(() => api.listDatasets(6), [], { pollMs: 20000 });
  const experiments = useApi(() => api.listExperiments(undefined, 6), [], { pollMs: 8000 });

  const anyActive = projects.data?.projects.some((p) =>
    ["profiling", "analyzing", "experimenting", "reflecting"].includes(p.status));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-ink-900">Dashboard</h1>
          <p className="mt-1 text-[13px] text-ink-500">
            {anyActive ? "An analysis is running — this view updates automatically."
                       : "Projects, datasets and experiments across the workspace."}
          </p>
        </div>
        <Link href="/projects/new">
          <Button>Create New Project</Button>
        </Link>
      </div>

      <Card>
        <div className="grid grid-cols-2 gap-6 md:grid-cols-5">
          <Stat label="Projects" value={count(stats?.projects ?? 0)} />
          <Stat label="Datasets" value={count(stats?.datasets ?? 0)} />
          <Stat label="Experiments" value={count(stats?.experiments ?? 0)} />
          <Stat label="Final recommendations" value={count(stats?.recommendations ?? 0)} />
          <Stat label="Completed" value={count(stats?.completed_projects ?? 0)} tone="positive" />
        </div>
      </Card>

      <div className="grid items-start gap-6 lg:grid-cols-[1.35fr_1fr]">
        <Card>
          <SectionHeader title="Projects" description="Most recently updated first."
                         action={<Link href="/projects" className="text-xs font-medium text-accent hover:underline">View all</Link>} />
          {projects.loading && <LoadingBlock lines={4} />}
          {projects.error && <ErrorState message={projects.error.message} remedy={projects.error.remedy} onRetry={projects.refresh} />}
          {projects.data && projects.data.projects.length === 0 && (
            <EmptyState title="No projects yet"
                        description="Create a project and upload a CSV to start the multi-agent analysis."
                        action={<Link href="/projects/new"><Button size="sm">Create New Project</Button></Link>} />
          )}
          <div className="divide-y divide-line">
            {projects.data?.projects.map((project) => (
              <Link key={project.id} href={`/projects/${project.id}`}
                    className="-mx-2 flex items-center gap-4 rounded px-2 py-3 transition-colors hover:bg-ink-50">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <StatusDot tone={statusTone(project.status)}
                               pulse={["analyzing", "experimenting", "reflecting", "profiling"].includes(project.status)} />
                    <span className="truncate text-[13.5px] font-medium text-ink-900">{project.name}</span>
                    {project.is_demo && <Pill>Demo</Pill>}
                  </div>
                  <p className="mt-1 truncate text-xs text-ink-500">
                    {project.status_detail || project.dataset?.name || "No dataset yet"}
                  </p>
                </div>
                <div className="hidden shrink-0 text-right sm:block">
                  <div className="text-xs font-medium text-ink-700">{taskLabel(project.detected_task)}</div>
                  <div className="mt-0.5 text-2xs text-ink-400">{relativeTime(project.updated_at)}</div>
                </div>
                <div className="w-[130px] shrink-0 text-right">
                  {project.recommendation ? (
                    <>
                      <div className="truncate text-xs font-semibold text-ink-900">
                        {project.recommendation.algorithm_name}
                      </div>
                      <div className="mt-0.5 text-2xs tabular text-ink-500">
                        {percent(project.recommendation.confidence, 0)} confidence
                      </div>
                    </>
                  ) : (
                    <Pill tone={statusTone(project.status)}>{titleCase(project.status)}</Pill>
                  )}
                </div>
              </Link>
            ))}
          </div>
        </Card>

        <div className="space-y-6">
          <Card>
            <SectionHeader title="Recent datasets" level={3}
                           action={<Link href="/datasets" className="text-xs font-medium text-accent hover:underline">All</Link>} />
            {datasets.data?.datasets.length === 0 && (
              <p className="py-4 text-center text-xs text-ink-400">No datasets uploaded yet.</p>
            )}
            <div className="divide-y divide-line">
              {datasets.data?.datasets.map((dataset) => (
                <div key={dataset.id} className="py-2.5">
                  <div className="flex items-center gap-2">
                    <StatusDot tone={statusTone(dataset.profiling_status)}
                               pulse={dataset.profiling_status === "profiling"} />
                    <span className="truncate text-[13px] font-medium text-ink-800">{dataset.name}</span>
                  </div>
                  <p className="mt-1 text-2xs tabular text-ink-500">
                    {dataset.n_rows ? `${count(dataset.n_rows)} × ${dataset.n_columns}` : titleCase(dataset.profiling_status)}
                    {dataset.target_column && ` · target ${dataset.target_column}`}
                  </p>
                </div>
              ))}
            </div>
          </Card>

          <Card>
            <SectionHeader title="Recent experiments" level={3}
                           action={<Link href="/experiments" className="text-xs font-medium text-accent hover:underline">All</Link>} />
            {experiments.data?.experiments.length === 0 && (
              <p className="py-4 text-center text-xs text-ink-400">No experiments have been run yet.</p>
            )}
            <div className="divide-y divide-line">
              {experiments.data?.experiments.map((experiment) => {
                const winner = experiment.models.find((m) => m.rank === 1);
                return (
                  <Link key={experiment.id} href={`/experiments/${experiment.id}`} className="-mx-2 block rounded px-2 py-2.5 hover:bg-ink-50">
                    <div className="flex items-center justify-between gap-3">
                      <span className="truncate text-[13px] font-medium text-ink-800">
                        {experiment.models.slice(0, 2).map((m) => m.name).join(" vs ")}
                        {experiment.models.length > 2 && ` +${experiment.models.length - 2}`}
                      </span>
                      <Pill tone={statusTone(experiment.status)}>{experiment.status}</Pill>
                    </div>
                    {experiment.status === "running" ? (
                      <div className="mt-2"><ProgressBar value={experiment.progress} /></div>
                    ) : (
                      <p className="mt-1 truncate text-2xs tabular text-ink-500">
                        {winner ? `${winner.name} leads · ${experiment.primary_metric_label}` : experiment.stage}
                        {experiment.project_name ? ` · ${experiment.project_name}` : ""}
                      </p>
                    )}
                  </Link>
                );
              })}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
