"use client";

import Link from "next/link";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import {
  Card, EmptyState, ErrorState, LoadingBlock, PageTitle, Pill, ProgressBar, Table, Td, Th, statusTone,
} from "@/components/ui";
import { count, formatMetricValue, relativeTime, titleCase } from "@/lib/format";

export default function ExperimentsPage() {
  const { data, error, loading, refresh } = useApi(() => api.listExperiments(undefined, 100), [], { pollMs: 5000 });

  return (
    <div className="space-y-8">
      <PageTitle title="Experiments" description="Every model comparison ALTAIR has run, across all projects." />

      {loading && <Card><LoadingBlock lines={5} /></Card>}
      {error && <ErrorState message={error.message} remedy={error.remedy} onRetry={refresh} />}
      {data?.experiments.length === 0 && (
        <EmptyState title="No experiments yet"
                    description="Experiments are created automatically by the Experiment Agent once a candidate shortlist survives adversarial verification." />
      )}

      {data && data.experiments.length > 0 && (
        <Table>
            <thead>
              <tr>
                <Th>Experiment</Th><Th>Project</Th><Th>Task</Th><Th align="right">Models</Th>
                <Th>Winner</Th><Th align="right">Score</Th><Th>Metric</Th><Th>Status</Th><Th align="right">Run</Th>
              </tr>
            </thead>
            <tbody>
              {data.experiments.map((experiment) => {
                const winner = experiment.models.find((m) => m.rank === 1);
                return (
                  <tr key={experiment.id}>
                    <Td>
                      <Link href={`/experiments/${experiment.id}`} className="font-serif text-[15px] font-semibold text-ink-900 hover:text-accent-ink hover:underline">
                        {experiment.name}
                      </Link>
                      <div className="text-xs text-ink-600">
                        {experiment.models.slice(0, 3).map((m) => m.name).join(" · ")}
                        {experiment.models.length > 3 && ` +${experiment.models.length - 3}`}
                      </div>
                    </Td>
                    <Td>
                      <Link href={`/projects/${experiment.project_id}`} className="text-ink-700 underline-offset-2 hover:text-accent-ink hover:underline">
                        {experiment.project_name ?? "—"}
                      </Link>
                    </Td>
                    <Td>{titleCase(experiment.task_type)}</Td>
                    <Td align="right" mono>{experiment.models.length}</Td>
                    <Td><span className="font-semibold text-ink-900">{winner?.name ?? "—"}</span></Td>
                    <Td align="right" mono>
                      {winner ? formatMetricValue(experiment.primary_metric, winner.primary_score) : "—"}
                    </Td>
                    <Td><span className="text-ink-700">{experiment.primary_metric_label}</span></Td>
                    <Td>
                      {["running", "queued"].includes(experiment.status) ? (
                        <div className="w-24"><ProgressBar value={experiment.progress} indeterminate={experiment.status === "queued"} /></div>
                      ) : (
                        <Pill tone={statusTone(experiment.status)}>{experiment.status}</Pill>
                      )}
                    </Td>
                    <Td align="right" mono className="whitespace-nowrap text-xs text-ink-600">{relativeTime(experiment.created_at)}</Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
      )}
    </div>
  );
}
