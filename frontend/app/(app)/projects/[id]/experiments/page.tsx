"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { ExperimentView } from "@/components/ExperimentView";
import { Card, EmptyState, ErrorState, LoadingBlock, Pill, statusTone } from "@/components/ui";
import { sectionKicker } from "@/components/projectSections";
import { relativeTime } from "@/lib/format";

export default function ProjectExperimentsPage() {
  const { id } = useParams<{ id: string }>();
  const list = useApi(() => api.listExperiments(id, 50), [id], { pollMs: 4000 });
  const [selected, setSelected] = useState<string | null>(null);

  const experiments = list.data?.experiments ?? [];
  useEffect(() => {
    if (!selected && experiments.length > 0) setSelected(experiments[0].id);
  }, [experiments, selected]);

  const active = experiments.find((e) => e.id === selected);
  const detail = useApi(
    () => (selected ? api.getExperimentResults(selected) : Promise.resolve(null as never)),
    [selected],
    { immediate: !!selected, pollMs: active && ["running", "queued"].includes(active.status) ? 2000 : 0 },
  );

  if (list.loading) return <Card><LoadingBlock lines={4} /></Card>;
  if (list.error) return <ErrorState message={list.error.message} remedy={list.error.remedy} onRetry={list.refresh} />;
  if (experiments.length === 0) {
    return (
      <EmptyState title="No experiments yet"
                  description="The Experiment Agent creates and runs these automatically once the candidate shortlist passes adversarial verification." />
    );
  }

  return (
    <div className="space-y-6">
    <div className="kicker">{sectionKicker("experiments")}</div>
    <div className="grid gap-6 lg:grid-cols-[260px_1fr]">
      <Card padded={false} className="h-fit overflow-hidden">
        <div className="border-b border-line-soft px-4 py-3">
          <h2 className="text-[15px] font-semibold text-ink-900">Runs</h2>
          <p className="mt-0.5 font-mono text-[11px] text-ink-500">{experiments.length} experiment(s)</p>
        </div>
        <div className="divide-y divide-line-soft">
          {experiments.map((experiment) => (
            <button key={experiment.id} onClick={() => setSelected(experiment.id)}
                    aria-pressed={selected === experiment.id}
                    className={`block w-full border-l-2 px-4 py-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-800 ${
                      selected === experiment.id ? "border-accent bg-accent-soft" : "border-transparent hover:bg-ink-50"}`}>
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-[14px] font-semibold text-ink-900">
                  Experiment #{String(experiment.sequence).padStart(2, "0")}
                </span>
                <Pill tone={statusTone(experiment.status)}>{experiment.status}</Pill>
              </div>
              <p className="mt-1 truncate font-mono text-[11px] text-ink-600">
                iteration {experiment.iteration} · {experiment.models.length} models
              </p>
              <p className="mt-0.5 font-mono text-[11px] text-ink-500">{relativeTime(experiment.created_at)}</p>
            </button>
          ))}
        </div>
      </Card>

      <div>
        {detail.loading && <Card><LoadingBlock lines={5} /></Card>}
        {detail.data && <ExperimentView experiment={detail.data} />}
      </div>
    </div>
    </div>
  );
}
