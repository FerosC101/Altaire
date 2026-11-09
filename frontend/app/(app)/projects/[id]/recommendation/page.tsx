"use client";

import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { isProjectActive, useApi } from "@/lib/hooks";
import type { Recommendation } from "@/lib/types";
import { ConfidenceBreakdownChart } from "@/components/charts";
import {
  Card, EmptyState, LoadingBlock, Pill, SectionHeader, Table, Td, Th, severityTone,
} from "@/components/ui";
import { formatMetricValue, metric, percent, titleCase } from "@/lib/format";

const DISPLAY_METRICS = ["accuracy", "f1_macro", "roc_auc", "precision_macro", "recall_macro",
  "mae", "rmse", "r2", "mse"];
const METRIC_LABELS: Record<string, string> = {
  accuracy: "Accuracy", f1_macro: "F1 (macro)", roc_auc: "ROC-AUC",
  precision_macro: "Precision", recall_macro: "Recall",
  mae: "MAE", rmse: "RMSE", r2: "R²", mse: "MSE",
};

export default function RecommendationPage() {
  const { id } = useParams<{ id: string }>();
  const project = useApi(() => api.getProject(id), [id], { pollMs: 6000 });
  const active = isProjectActive(project.data?.status);
  const { data, loading, error } = useApi(() => api.getRecommendation(id), [id],
    { pollMs: active ? 4000 : 0 });
  const activity = useApi(() => api.getActivity(id), [id], { pollMs: active ? 5000 : 0 });

  if (loading) return <Card><LoadingBlock lines={5} /></Card>;
  if (error || !data?.current) {
    return (
      <EmptyState title="No recommendation yet"
                  description="ALTAIR produces a recommendation once the agents have generated and scored candidates. Start the analysis from the Agents tab." />
    );
  }

  const current = data.current;
  const skeptic = activity.data?.agents.find((a) => a.agent === "skeptic_agent");
  const winnerCandidate = (current.candidates ?? []).find(
    (c: any) => c.algorithm === current.algorithm) as any;
  const winnerMeasurement = winnerCandidate?.measured as
    { metrics?: Record<string, number>; cv_mean?: number; cv_std?: number } | undefined;
  const challenges = (skeptic?.detail?.output?.challenges ?? []) as any[];

  return (
    <div className="space-y-5">
      {data.decision_changed && data.initial && data.final && (
        <Card className="border-caution/40 bg-[color-mix(in_srgb,var(--caution)_5%,transparent)]">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Pill tone="caution">Decision changed</Pill>
            <p className="text-[13px] leading-relaxed text-ink-700">
              ALTAIR initially recommended <span className="font-semibold">{data.initial.algorithm_name}</span> and
              revised it to <span className="font-semibold">{data.final.algorithm_name}</span> after experimentation
              and self-reflection.
            </p>
          </div>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-[1.25fr_1fr]">
        <Card>
          <div className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">
            {current.stage === "final" ? "Recommended model" : "Provisional recommendation — experiments pending"}
          </div>
          <h2 className="mt-1.5 text-3xl font-semibold tracking-tight text-ink-900">{current.algorithm_name}</h2>

          <div className="mt-5 grid grid-cols-2 gap-6 border-t border-line pt-4">
            <div>
              <div className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">Library</div>
              <div className="mt-1 text-[15px] font-semibold text-ink-900">{titleCase(current.library)}</div>
            </div>
            <div>
              <div className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">Confidence</div>
              <div className="tabular mt-1 text-[26px] font-semibold leading-none text-accent">
                {percent(current.confidence, 0)}
              </div>
            </div>
          </div>

          {current.library_reason && (
            <p className="mt-4 border-t border-line pt-3 text-[13px] leading-relaxed text-ink-600">
              <span className="font-medium text-ink-700">Why this library: </span>{current.library_reason}
            </p>
          )}

          {winnerMeasurement && (
            <div className="mt-5 border-t border-line pt-4">
              <h3 className="text-[13px] font-semibold text-ink-900">Measured performance</h3>
              <div className="mt-2.5 grid grid-cols-2 gap-4 sm:grid-cols-4">
                {Object.entries(winnerMeasurement.metrics ?? {})
                  .filter(([name]) => DISPLAY_METRICS.includes(name))
                  .map(([name, value]) => (
                    <div key={name}>
                      <div className="text-2xs font-semibold uppercase tracking-[0.08em] text-ink-400">
                        {METRIC_LABELS[name] ?? name}
                      </div>
                      <div className="tabular mt-1 text-[15px] font-semibold text-ink-900">
                        {formatMetricValue(name, value as number)}
                      </div>
                    </div>
                  ))}
              </div>
              <p className="mt-2.5 text-2xs text-ink-400">
                Held-out test split. Ranking used the cross-validated{" "}
                {current.score_breakdown.selection_metric_label ?? "selection metric"}
                {winnerMeasurement.cv_mean != null && (
                  <> ({metric(winnerMeasurement.cv_mean as number)} ± {metric(winnerMeasurement.cv_std as number, 3)})</>
                )}.
              </p>
            </div>
          )}

          <div className="mt-5 border-t border-line pt-4">
            <h3 className="text-[13px] font-semibold text-ink-900">Why ALTAIR selected this</h3>
            <ul className="mt-2.5 space-y-2">
              {current.justifications.map((line, index) => (
                <li key={index} className="flex gap-2.5 text-[13px] leading-relaxed text-ink-600">
                  <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-accent" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
        </Card>

        <div className="space-y-5">
          <Card>
            <SectionHeader title="How the confidence was computed" level={3}
                           description="The language model does not set this number. Each component is measured, weighted and recorded." />
            <ConfidenceBreakdownChart components={current.score_breakdown.components}
                                      weights={current.score_breakdown.weights} />
            <p className="mt-2 text-xs leading-relaxed text-ink-500">{current.score_breakdown.explanation}</p>
            {current.score_breakdown.promotion_note && (
              <p className="mt-2 border-t border-line pt-2 text-xs leading-relaxed text-caution">
                {current.score_breakdown.promotion_note}
              </p>
            )}
          </Card>

          <Card>
            <SectionHeader title="Alternatives" level={3}
                           description="Every other candidate, with the confidence it earned." />
            {current.alternatives.length === 0 ? (
              <p className="py-3 text-xs text-ink-400">No alternative candidates were scored.</p>
            ) : (
              <div className="space-y-2.5">
                {current.alternatives.map((alt) => (
                  <div key={alt.algorithm}>
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="truncate text-[13px] text-ink-700">
                        {alt.name}
                        {alt.untested && <Pill tone="caution" className="ml-2">untested</Pill>}
                      </span>
                      <span className="tabular shrink-0 text-[13px] font-medium text-ink-900">
                        {percent(alt.confidence, 0)}
                      </span>
                    </div>
                    <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-ink-100">
                      <div className="h-full rounded-full bg-ink-300"
                           style={{ width: `${alt.confidence * 100}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>

      {data.initial && data.final && (
        <Card>
          <SectionHeader title="Initial vs final"
                         description="Researchers need to see whether the system changed its decision — and why." />
          <div className="grid gap-4 md:grid-cols-2">
            <RecommendationCard label="Initial recommendation" recommendation={data.initial} muted />
            <RecommendationCard label="Final recommendation" recommendation={data.final} />
          </div>
        </Card>
      )}

      {challenges.length > 0 && (
        <Card>
          <SectionHeader title="Adversarial verification"
                         description={`The Skeptic Agent returned ${skeptic?.detail?.output?.verdict ?? "a verdict"} after testing ${(skeptic?.detail?.output?.checks_performed as string[] ?? []).length} challenge categories.`}
                         action={<Pill tone={skeptic?.detail?.output?.verdict === "REJECT" ? "critical" : "positive"}>
                           {String(skeptic?.detail?.output?.verdict ?? "")}
                         </Pill>} />
          <Table>
            <thead>
              <tr><Th>Challenge</Th><Th>Risk</Th><Th>Severity</Th><Th>Evidence</Th><Th>Recommendation</Th></tr>
            </thead>
            <tbody>
              {challenges.map((challenge, index) => (
                <tr key={index}>
                  <Td className="max-w-[220px]">
                    <span className="font-medium text-ink-900">{challenge.challenge}</span>
                    {challenge.blocking && <Pill tone="critical" className="ml-2">blocking</Pill>}
                  </Td>
                  <Td className="max-w-[240px] text-xs">{challenge.risk}</Td>
                  <Td><Pill tone={severityTone(challenge.severity)}>{challenge.severity}</Pill></Td>
                  <Td className="max-w-[260px] text-xs">{challenge.evidence}</Td>
                  <Td className="max-w-[240px] text-xs">{challenge.recommendation}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </div>
  );
}

function RecommendationCard({
  label, recommendation, muted = false,
}: { label: string; recommendation: Recommendation; muted?: boolean }) {
  return (
    <div className={`rounded-lg border p-4 ${muted ? "border-line bg-sunken" : "border-accent/40 bg-accent-soft"}`}>
      <div className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">{label}</div>
      <div className={`mt-1 text-lg font-semibold ${muted ? "text-ink-600" : "text-ink-900"}`}>
        {recommendation.algorithm_name}
      </div>
      <div className="mt-1 flex items-center gap-3 text-xs text-ink-500">
        <span className="tabular">{percent(recommendation.confidence, 0)} confidence</span>
        <span>iteration {recommendation.iteration}</span>
        {recommendation.superseded && <Pill tone="caution">superseded</Pill>}
      </div>
      {recommendation.justifications.length > 0 && (
        <p className="mt-2.5 border-t border-line pt-2 text-xs leading-relaxed text-ink-600">
          {recommendation.justifications[recommendation.justifications.length - 1]}
        </p>
      )}
    </div>
  );
}
