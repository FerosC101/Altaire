"use client";

import Link from "next/link";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Card, EmptyState, ErrorState, LoadingBlock, Pill, SectionHeader, Table, Td, Th, statusTone } from "@/components/ui";
import { bytes, count, percent, relativeTime, taskLabel } from "@/lib/format";

export default function DatasetsPage() {
  const { data, error, loading, refresh } = useApi(() => api.listDatasets(100), [], { pollMs: 10000 });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink-900">Datasets</h1>
        <p className="mt-1 text-[13px] text-ink-500">
          Every uploaded file, with the profile ALTAIR derived from it.
        </p>
      </div>

      {loading && <Card><LoadingBlock lines={5} /></Card>}
      {error && <ErrorState message={error.message} remedy={error.remedy} onRetry={refresh} />}
      {data?.datasets.length === 0 && (
        <EmptyState title="No datasets yet"
                    description="Create a project and upload a CSV to get started."
                    action={<Link href="/projects/new" className="text-xs font-medium text-accent hover:underline">Create a project →</Link>} />
      )}

      {data && data.datasets.length > 0 && (
        <Card>
          <Table>
            <thead>
              <tr>
                <Th>Dataset</Th><Th>Project</Th><Th align="right">Rows</Th><Th align="right">Cols</Th>
                <Th align="right">Missing</Th><Th>Target</Th><Th>Task</Th><Th align="right">Size</Th>
                <Th>Status</Th><Th align="right">Uploaded</Th>
              </tr>
            </thead>
            <tbody>
              {data.datasets.map((dataset) => (
                <tr key={dataset.id}>
                  <Td>
                    <Link href={`/projects/${dataset.project_id}/dataset`}
                          className="font-medium text-ink-900 hover:text-accent">{dataset.name}</Link>
                    <div className="text-2xs text-ink-400">{dataset.original_filename}</div>
                  </Td>
                  <Td><span className="text-xs text-ink-500">{dataset.project_name ?? "—"}</span></Td>
                  <Td align="right" mono>{count(dataset.n_rows)}</Td>
                  <Td align="right" mono>{count(dataset.n_columns)}</Td>
                  <Td align="right" mono>{dataset.summary ? percent(dataset.summary.missing_ratio, 1) : "—"}</Td>
                  <Td><span className="font-mono text-[12px]">{dataset.target_column ?? "—"}</span></Td>
                  <Td><span className="text-xs">{taskLabel(dataset.summary?.detected_task)}</span></Td>
                  <Td align="right" mono>{bytes(dataset.size_bytes)}</Td>
                  <Td><Pill tone={statusTone(dataset.profiling_status)}>{dataset.profiling_status}</Pill></Td>
                  <Td align="right"><span className="text-2xs text-ink-400">{relativeTime(dataset.created_at)}</span></Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </div>
  );
}
