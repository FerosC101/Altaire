"use client";

import Link from "next/link";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Card, EmptyState, LoadingBlock, PageTitle, Pill, Table, Td, Th, buttonClass } from "@/components/ui";
import { relativeTime, taskLabel } from "@/lib/format";

export default function ReportsPage() {
  const { data, loading } = useApi(() => api.listProjects(100), [], { pollMs: 15000 });
  const withReports = (data?.projects ?? []).filter(
    (p) => p.status === "complete" || p.recommendation?.stage === "final");

  return (
    <div className="space-y-8">
      <PageTitle title="Reports"
                 description="A research report is generated automatically whenever a multi-agent analysis completes." />

      {loading && <Card><LoadingBlock lines={4} /></Card>}
      {!loading && withReports.length === 0 && (
        <EmptyState title="No completed analyses yet"
                    description="Reports appear here once a project finishes its multi-agent analysis."
                    action={<Link href="/projects/new" className={buttonClass("primary", "sm")}>Create a project</Link>} />
      )}

      {withReports.length > 0 && (
        <Table>
            <thead>
              <tr>
                <Th>Project</Th><Th>Task</Th><Th>Final recommendation</Th>
                <Th align="right">Iterations</Th><Th align="right">Experiments</Th><Th align="right">Updated</Th><Th />
              </tr>
            </thead>
            <tbody>
              {withReports.map((project) => (
                <tr key={project.id}>
                  <Td>
                    <span className="font-serif text-[16px] font-semibold text-ink-900">{project.name}</span>
                    {project.is_demo && <Pill className="ml-2">Demo</Pill>}
                  </Td>
                  <Td>{taskLabel(project.detected_task)}</Td>
                  <Td>
                    <span className="font-semibold text-ink-900">
                      {project.recommendation?.algorithm_name ?? "—"}
                    </span>
                  </Td>
                  <Td align="right" mono>{project.current_iteration}</Td>
                  <Td align="right" mono>{project.experiment_count}</Td>
                  <Td align="right" mono className="whitespace-nowrap text-xs text-ink-600">{relativeTime(project.updated_at)}</Td>
                  <Td align="right">
                    <Link href={`/projects/${project.id}/report`}
                          className={buttonClass("secondary", "sm")}>Open report</Link>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
      )}
    </div>
  );
}
