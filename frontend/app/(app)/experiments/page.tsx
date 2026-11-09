"use client";

import Link from "next/link";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import {
  Card, EmptyState, ErrorState, LoadingBlock, Pill, ProgressBar, Table, Td, Th, statusTone,
} from "@/components/ui";
import { count, formatMetricValue, relativeTime, titleCase } from "@/lib/format";

export default function ExperimentsPage() {
  const { data, error, loading, refresh } = useApi(() => api.listExperiments(undefined, 100), [], { pollMs: 5000 });

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink-900">Experiments</h1>
        <p className="mt-1 text-[13px] text-ink-500">
          Every model comparison ALTAIR has run, across all projects.
        </p>
      </div>

      {loading && <Card><LoadingBlock lines={5} /></Card>}
      {error && <ErrorState message={error.message} remedy={error.remedy} onRetry={refresh} />}
      {data?.experiments.length === 0 && (
        <EmptyState title="No experiments yet"
                    description="Experiments are created automatically by the Experiment Agent once a candidate shortlist survives adversarial verification." />
      )}

      {data && data.experiments.length > 0 && (
        <Card>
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
                      <Link href={`/experiments/${experiment.id}`} className="font-medium text-ink-900 hover:text-accent">
                        {experiment.name}
                      </Link>
                      <div className="text-2xs text-ink-400">
                        {experiment.models.slice(0, 3).map((m) => m.name).join(" · ")}
                        {experiment.models.length > 3 && ` +${experiment.models.length - 3}`}
                      </div>
                    </Td>
                    <Td>
                      <Link href={`/projects/${experiment.project_id}`} className="text-xs text-ink-500 hover:text-accent">
                        {experiment.project_name ?? "—"}
                      </Link>
                    </Td>
                    <Td><span className="text-xs">{titleCase(experiment.task_type)}</span></Td>
                    <Td align="right" mono>{experiment.models.length}</Td>
                    <Td><span className="text-[13px] font-medium">{winner?.name ?? "—"}</span></Td>
                    <Td align="right" mono>
                      {winner ? formatMetricValue(experiment.primary_metric, winner.primary_score) : "—"}
                    </Td>
                    <Td><span className="text-xs text-ink-500">{experiment.primary_metric_label}</span></Td>
                    <Td>
                      {["running", "queued"].includes(experiment.status) ? (
                        <div className="w-24"><ProgressBar value={experiment.progress} indeterminate={experiment.status === "queued"} /></div>
                      ) : (
                        <Pill tone={statusTone(experiment.status)}>{experiment.status}</Pill>
                      )}
                    </Td>
                    <Td align="right"><span className="text-2xs text-ink-400">{relativeTime(experiment.created_at)}</span></Td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        </Card>
      )}
    </div>
  );
}
