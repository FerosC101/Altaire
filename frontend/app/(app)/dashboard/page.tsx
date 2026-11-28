"use client";

import Link from "next/link";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import {
  Card, EmptyState, ErrorState, LoadingBlock, PageTitle, Pill, ProgressBar, SectionHeader, Stat, StatGroup,
  Table, Td, Th, buttonClass, statusTone,
} from "@/components/ui";
import { count, percent, relativeTime, taskLabel, titleCase } from "@/lib/format";

const linkClass = "text-[13px] font-medium text-ink-800 underline underline-offset-2 hover:text-accent-ink";

export default function DashboardPage() {
  const { data: stats } = useApi(() => api.getStats(), [], { pollMs: 15000 });
  const projects = useApi(() => api.listProjects(8), [], { pollMs: 8000 });
  const datasets = useApi(() => api.listDatasets(6), [], { pollMs: 20000 });
  const experiments = useApi(() => api.listExperiments(undefined, 6), [], { pollMs: 8000 });

  const anyActive = projects.data?.projects.some((p) =>
    ["profiling", "analyzing", "experimenting", "reflecting"].includes(p.status));

  return (
    <div className="space-y-8">
      <PageTitle
        title="Dashboard"
        description={anyActive ? "An analysis is running — this view updates automatically."
                               : "Projects, datasets and experiments across the workspace."}
        action={<Link href="/projects/new" className={buttonClass("primary")}>Create New Project</Link>}
      />

      <Card>
        <StatGroup className="grid-cols-2 md:grid-cols-5">
          <Stat label="Projects" value={count(stats?.projects ?? 0)} />
          <Stat label="Datasets" value={count(stats?.datasets ?? 0)} />
          <Stat label="Experiments" value={count(stats?.experiments ?? 0)} />
          <Stat label="Final recommendations" value={count(stats?.recommendations ?? 0)} />
          <Stat label="Completed" value={count(stats?.completed_projects ?? 0)} />
        </StatGroup>
      </Card>

      <section>
        <SectionHeader title="Projects" description="Most recently updated first."
                       action={<Link href="/projects" className={linkClass}>View all →</Link>} />
        {projects.loading && <LoadingBlock lines={4} />}
        {projects.error && <ErrorState message={projects.error.message} remedy={projects.error.remedy} onRetry={projects.refresh} />}
        {projects.data && projects.data.projects.length === 0 && (
          <EmptyState title="No projects yet"
                      description="Create a project and upload a CSV to start the multi-agent analysis."
                      action={<Link href="/projects/new" className={buttonClass("primary", "sm")}>Create New Project</Link>} />
        )}
        {projects.data && projects.data.projects.length > 0 && (
          <Table>
            <thead>
              <tr><Th>Name</Th><Th>Task</Th><Th>Recommendation</Th><Th>Status</Th><Th align="right">Updated</Th></tr>
            </thead>
            <tbody>
              {projects.data.projects.map((project) => (
                <tr key={project.id}>
                  <Td className="max-w-[340px]">
                    <Link href={`/projects/${project.id}`}
                          className="font-serif text-[16px] font-semibold text-ink-900 hover:text-accent-ink hover:underline">
                      {project.name}
                    </Link>
                    {project.is_demo && <Pill className="ml-2">Demo</Pill>}
                    <p className="mt-0.5 truncate text-xs text-ink-600">
                      {project.status_detail || project.dataset?.name || "No dataset yet"}
                    </p>
                  </Td>
                  <Td>{taskLabel(project.detected_task)}</Td>
                  <Td>
                    {project.recommendation ? (
                      <>
                        <span className="font-semibold text-ink-900">{project.recommendation.algorithm_name}</span>
                        <span className="ml-1.5 font-mono text-xs text-ink-600">{percent(project.recommendation.confidence, 0)}</span>
                      </>
                    ) : <span className="text-ink-500">—</span>}
                  </Td>
                  <Td><Pill tone={statusTone(project.status)}>{titleCase(project.status)}</Pill></Td>
                  <Td align="right" mono className="text-xs text-ink-600">{relativeTime(project.updated_at)}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>

      <div className="grid items-start gap-8 lg:grid-cols-2">
        <section>
          <SectionHeader title="Recent datasets" level={3}
                         action={<Link href="/datasets" className={linkClass}>All →</Link>} />
          {datasets.data?.datasets.length === 0 && (
            <p className="py-4 text-[13px] text-ink-500">No datasets uploaded yet.</p>
          )}
          {datasets.data && datasets.data.datasets.length > 0 && (
            <Table className="[&_table]:min-w-0">
              <thead><tr><Th>Dataset</Th><Th align="right">Shape</Th><Th>Target</Th></tr></thead>
              <tbody>
                {datasets.data.datasets.map((dataset) => (
                  <tr key={dataset.id}>
                    <Td className="max-w-[220px] truncate font-medium text-ink-900">{dataset.name}</Td>
                    <Td align="right" mono className="text-xs">
                      {dataset.n_rows ? `${count(dataset.n_rows)} × ${dataset.n_columns}`
                        : <Pill tone={statusTone(dataset.profiling_status)}>{titleCase(dataset.profiling_status)}</Pill>}
                    </Td>
                    <Td><span className="font-mono text-xs">{dataset.target_column ?? "—"}</span></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </section>

        <section>
          <SectionHeader title="Recent experiments" level={3}
                         action={<Link href="/experiments" className={linkClass}>All →</Link>} />
          {experiments.data?.experiments.length === 0 && (
            <p className="py-4 text-[13px] text-ink-500">No experiments have been run yet.</p>
          )}
          {experiments.data && experiments.data.experiments.length > 0 && (
            <Table className="[&_table]:min-w-0">
              <thead><tr><Th>Models</Th><Th>Result</Th><Th align="right">Status</Th></tr></thead>
              <tbody>
                {experiments.data.experiments.map((experiment) => {
                  const winner = experiment.models.find((m) => m.rank === 1);
                  return (
                    <tr key={experiment.id}>
                      <Td className="max-w-[220px]">
                        <Link href={`/experiments/${experiment.id}`} className="font-medium text-ink-900 hover:text-accent-ink hover:underline">
                          {experiment.models.slice(0, 2).map((m) => m.name).join(" vs ")}
                          {experiment.models.length > 2 && ` +${experiment.models.length - 2}`}
                        </Link>
                        {experiment.project_name && <p className="truncate text-xs text-ink-600">{experiment.project_name}</p>}
                      </Td>
                      <Td className="text-xs text-ink-700">
                        {experiment.status === "running"
                          ? <ProgressBar value={experiment.progress} />
                          : winner ? `${winner.name} leads · ${experiment.primary_metric_label}` : experiment.stage}
                      </Td>
                      <Td align="right"><Pill tone={statusTone(experiment.status)}>{experiment.status}</Pill></Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </section>
      </div>
    </div>
  );
}
