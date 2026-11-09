"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { ExperimentView } from "@/components/ExperimentView";
import { Card, ErrorState, LoadingBlock } from "@/components/ui";

export default function ExperimentDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data, error, loading, refresh } = useApi(() => api.getExperimentResults(id), [id], { pollMs: 3000 });

  if (loading) return <Card><LoadingBlock lines={6} /></Card>;
  if (error || !data) {
    return <ErrorState title="Experiment unavailable" message={error?.message ?? "Not found."}
                       remedy={error?.remedy} onRetry={refresh} />;
  }

  return (
    <div className="space-y-4">
      <Link href={`/projects/${data.project_id}/experiments`}
            className="text-xs font-medium text-accent hover:underline">
        ← Back to project experiments
      </Link>
      <ExperimentView experiment={data} />
    </div>
  );
}
