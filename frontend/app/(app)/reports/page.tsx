"use client";

import Link from "next/link";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Card, EmptyState, LoadingBlock, Pill, Table, Td, Th } from "@/components/ui";
import { relativeTime, taskLabel } from "@/lib/format";

export default function ReportsPage() {
  const { data, loading } = useApi(() => api.listProjects(100), [], { pollMs: 15000 });
  const withReports = (data?.projects ?? []).filter(
    (p) => p.status === "complete" || p.recommendation?.stage === "final");

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink-900">Reports</h1>
        <p className="mt-1 text-[13px] text-ink-500">
          A research report is generated automatically whenever a multi-agent analysis completes.
        </p>
      </div>w

      {loading && <Card><LoadingBlock lines={4} /></Card>}
      {!loading && withReports.length === 0 && (
        <EmptyState title="No completed analyses yet"
                    description="Reports appear here once a project finishes its multi-agent analysis."
                    action={<Link href="/projects/new" className="text-xs font-medium text-accent hover:underline">Create a project →</Link>} />
      )}

      {withReports.length > 0 && (
        <Card>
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
                    <span className="font-medium text-ink-900">{project.name}</span>
                    {project.is_demo && <Pill className="ml-2">Demo</Pill>}
                  </Td>
                  <Td><span className="text-xs">{taskLabel(project.detected_task)}</span></Td>
                  <Td>
                    <span className="text-[13px] font-medium text-ink-800">
                      {project.recommendation?.algorithm_name ?? "—"}
                    </span>
                  </Td>
                  <Td align="right" mono>{project.current_iteration}</Td>
                  <Td align="right" mono>{project.experiment_count}</Td>
                  <Td align="right"><span className="text-2xs text-ink-400">{relativeTime(project.updated_at)}</span></Td>
                  <Td align="right">
                    <Link href={`/projects/${project.id}/report`}
                          className="text-xs font-medium text-accent hover:underline">Open report</Link>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </div>
  );
}
