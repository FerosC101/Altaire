"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import {
  Button, Card, EmptyState, ErrorState, LoadingBlock, PageTitle, Pill, Table, Td, Th, buttonClass, statusTone,
} from "@/components/ui";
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
    <div className="space-y-8">
      <PageTitle
        title="Projects"
        description="Each project pairs one dataset with its full decision history."
        action={<Link href="/projects/new" className={buttonClass("primary")}>New project</Link>}
      />

      {loading && <Card><LoadingBlock lines={5} /></Card>}
      {error && <ErrorState message={error.message} remedy={error.remedy} onRetry={refresh} />}
      {data?.projects.length === 0 && (
        <EmptyState title="No projects yet"
                    description="A project holds a dataset, the agents' reasoning, the experiments and the final recommendation."
                    action={<Link href="/projects/new" className={buttonClass("primary", "sm")}>Create New Project</Link>} />
      )}

      {data && data.projects.length > 0 && (
        <Table>
          <thead>
            <tr>
              <Th>Name</Th><Th>Dataset</Th><Th>Task</Th><Th>Recommendation</Th>
              <Th align="right">Iter.</Th><Th align="right">Exp.</Th><Th>Status</Th><Th align="right">Updated</Th><Th />
            </tr>
          </thead>
          <tbody>
            {data.projects.map((project) => (
              <tr key={project.id}>
                <Td className="max-w-[320px]">
                  <Link href={`/projects/${project.id}`}
                        className="font-serif text-[16px] font-semibold text-ink-900 hover:text-accent-ink hover:underline">
                    {project.name}
                  </Link>
                  {project.is_demo && <Pill className="ml-2">Demo</Pill>}
                  <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-ink-600">
                    {project.status_detail || project.description || "No dataset uploaded yet."}
                  </p>
                </Td>
                <Td mono className="whitespace-nowrap text-xs">
                  {project.dataset ? `${count(project.dataset.n_rows)} rows` : "—"}
                </Td>
                <Td className="whitespace-nowrap">{taskLabel(project.detected_task)}</Td>
                <Td>
                  {project.recommendation ? (
                    <>
                      <div className="font-semibold text-ink-900">{project.recommendation.algorithm_name}</div>
                      <div className="font-mono text-[11px] text-ink-600">
                        {project.recommendation.stage === "final" ? "final" : "provisional"} · {percent(project.recommendation.confidence, 0)}
                      </div>
                    </>
                  ) : <span className="text-ink-500">—</span>}
                </Td>
                <Td align="right" mono>{project.current_iteration}</Td>
                <Td align="right" mono>{project.experiment_count}</Td>
                <Td><Pill tone={statusTone(project.status)}>{titleCase(project.status)}</Pill></Td>
                <Td align="right" mono className="whitespace-nowrap text-xs text-ink-600">{relativeTime(project.updated_at)}</Td>
                <Td align="right">
                  <Button variant="danger" size="sm" disabled={busy === project.id}
                          aria-label={`Delete ${project.name}`}
                          onClick={() => remove(project.id, project.name)}>
                    {busy === project.id ? "…" : "Delete"}
                  </Button>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </div>
  );
}
