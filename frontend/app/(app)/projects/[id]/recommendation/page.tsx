"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { isProjectActive, useApi } from "@/lib/hooks";
import type { Recommendation } from "@/lib/types";
import { ModelComparisonChart, type ModelBar } from "@/components/charts";
import {
  Button, Card, Disclosure, EmptyState, Label, LoadingBlock, Pill, Stat, buttonClass,
} from "@/components/ui";
import { sectionKicker } from "@/components/projectSections";
import { formatMetricValue, metric, percent, seconds, titleCase } from "@/lib/format";

const DISPLAY_METRICS = ["accuracy", "f1_macro", "roc_auc", "precision_macro", "recall_macro",
  "mae", "rmse", "r2", "mse"];
const METRIC_LABELS: Record<string, string> = {
  accuracy: "Accuracy", f1_macro: "F1 (macro)", roc_auc: "ROC-AUC",
  precision_macro: "Precision", recall_macro: "Recall",
  mae: "MAE", rmse: "RMSE", r2: "R²", mse: "MSE",
};
// Only used to pick the chart's axis domain; ranking itself comes from the API.
const LOWER_IS_BETTER = ["mae", "rmse", "mse", "mape", "log_loss", "neg_log_loss"];
const SEVERITY_RANK: Record<string, number> = { high: 3, medium: 2, low: 1 };

type Measured = { metrics?: Record<string, number>; cv_mean?: number | null; cv_std?: number | null;
  primary_score?: number | null; holdout_score?: number | null };
type Note = { n: number; kind: "challenge" | "revision" };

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
                  description="ALTAIR makes a recommendation once the agents have generated and scored candidates. Start the analysis at stage 2 · Task." />
    );
  }

  const current = data.current;
  const breakdown = current.score_breakdown;
  const skeptic = activity.data?.agents.find((a) => a.agent === "skeptic_agent");
  const candidates = (current.candidates ?? []) as any[];
  const winnerCandidate = candidates.find((c) => c.algorithm === current.algorithm);
  const winnerMeasurement = winnerCandidate?.measured as Measured | undefined;
  const challenges = (skeptic?.detail?.output?.challenges ?? []) as any[];
  const verdict = skeptic?.detail?.output?.verdict as string | undefined;
  const checks = (skeptic?.detail?.output?.checks_performed as string[] | undefined) ?? [];

  const topChallenge = challenges.length
    ? [...challenges].sort((a, b) => (SEVERITY_RANK[b.severity] ?? 0) - (SEVERITY_RANK[a.severity] ?? 0))[0]
    : null;
  const revised = data.decision_changed && data.initial && data.final;

  // Measured candidates, best first by the API's own selection score.
  const metricName = breakdown.selection_metric ?? "";
  const metricLabel = breakdown.selection_metric_label ?? "Selection metric";
  const lowerIsBetter = LOWER_IS_BETTER.includes(metricName);
  const measured = candidates.filter((c) => c.measured && typeof c.measured.primary_score === "number");
  const bars: ModelBar[] = measured.map((c) => ({
    name: c.name ?? c.algorithm,
    score: c.measured.primary_score,
    std: c.measured.cv_std ?? null,
    holdout: c.measured.holdout_score ?? null,
    selected: c.algorithm === current.algorithm,
  }));
  const ranked = [...bars].sort((x, y) => (lowerIsBetter ? x.score - y.score : y.score - x.score));
  const isBest = ranked[0]?.selected ?? false;
  const runnerUp = ranked.find((b) => !b.selected);
  const winnerBar = bars.find((b) => b.selected);
  const lead = winnerBar && runnerUp ? (lowerIsBetter ? runnerUp.score - winnerBar.score : winnerBar.score - runnerUp.score) : null;

  // Every candidate, recommended first. Falls back to the alternatives list
  // when the API returned no candidate records.
  type Row = { key: string; name: string; confidence: number; untested: boolean; measured: Measured & { train_seconds?: number | null } | null };
  const rows: Row[] = candidates.length
    ? [...candidates]
        .sort((a, b) => (a.algorithm === current.algorithm ? -1 : b.algorithm === current.algorithm ? 1 : 0))
        .map((c) => ({ key: c.algorithm, name: c.name ?? c.algorithm, confidence: c.confidence,
                       untested: !!c.untested, measured: c.measured ?? null }))
    : [{ key: current.algorithm, name: current.algorithm_name, confidence: current.confidence, untested: false, measured: null },
       ...current.alternatives.map((a) => ({ key: a.algorithm, name: a.name, confidence: a.confidence,
                                             untested: a.untested, measured: null }))];
  const anyMeasured = rows.some((r) => r.measured);

  const kicker = `${sectionKicker("recommendation")}${current.stage !== "final" ? " · Provisional" : ""}`;
  const citation = `ALTAIR. ${project.data?.name ?? "Untitled project"}, iteration ${project.data?.current_iteration ?? current.iteration}. ` +
    `Recommendation: ${current.algorithm_name}, confidence ${percent(current.confidence, 0)}.`;

  // The verdict in one or two plain sentences, built from recorded numbers only.
  const heldOut = winnerMeasurement?.holdout_score;
  const verdictLine = winnerMeasurement?.primary_score != null ? (
    <>
      It scored <strong className="font-semibold text-ink-900">
        {formatMetricValue(metricName, heldOut ?? winnerMeasurement.primary_score)} {metricLabel}
      </strong>{" "}
      {heldOut != null ? "on data it never saw" : "in cross-validation"}
      {bars.length > 1 && (isBest ? `, the best of ${bars.length} models` : `, measured against ${bars.length - 1} other models`)}.
    </>
  ) : (
    <>No model has been measured yet, so this pick rests on the dataset profile and the agents&rsquo; research.</>
  );

  const components = Object.entries(breakdown.components) as [string, number][];

  return (
    <div className="flex flex-wrap items-start gap-12">
      {/* ------------------------------------------------------------ main */}
      <article className="min-w-0 flex-[999_1_560px] space-y-10">
        <section className="space-y-3.5">
          <div className="kicker">{kicker}</div>
          <h2 className="font-serif text-[30px] font-semibold leading-tight tracking-[-0.015em] text-ink-900">
            Use {current.algorithm_name}
          </h2>
          <p className="max-w-[660px] text-[16px] leading-relaxed text-ink-700">
            {verdictLine}{" "}
            {revised && (
              <>ALTAIR first predicted {data.initial!.algorithm_name}, then <span className="mark">changed its mind after measuring</span>.</>
            )}
            {current.stage !== "final" && <> This is provisional: experiments are still pending.</>}
          </p>
          <dl className="mt-2 flex flex-wrap border-y border-line-soft">
            <Figure1 first label="Confidence" value={percent(current.confidence, 0)} />
            {winnerMeasurement?.cv_mean != null && (
              <Figure1 label={`${metricLabel} (CV)`} value={formatMetricValue(metricName, winnerMeasurement.cv_mean)}
                       of={winnerMeasurement.cv_std != null ? `± ${metric(winnerMeasurement.cv_std, 3)}` : undefined} />
            )}
            {heldOut != null && <Figure1 label="Held-out" value={formatMetricValue(metricName, heldOut)} />}
            {lead != null && runnerUp && (
              <Figure1 label={`Lead over ${runnerUp.name}`} value={`${lead >= 0 ? "+" : "−"}${metric(Math.abs(lead), 3)}`} />
            )}
          </dl>
        </section>

        {bars.length > 0 && (
          <section className="space-y-3">
            <h3 className="font-serif text-[19px] font-semibold text-ink-900">How the models compared</h3>
            <ModelComparisonChart models={bars} metricName={metricName} metricLabel={metricLabel}
                                  higherIsBetter={!lowerIsBetter} />
            <p className="text-[13px] leading-relaxed text-ink-500">
              Dot: cross-validated {metricLabel}. Line: spread across the folds (± one standard deviation). The
              recommended model is in red. Differences smaller than the lines are not evidence.
            </p>
          </section>
        )}

        <section className="space-y-3">
          <h3 className="font-serif text-[19px] font-semibold text-ink-900">All candidates</h3>
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-[14px]">
              <thead>
                <tr className="text-left text-[13px] text-ink-500">
                  <th className="border-b border-ink-800 py-2 pr-3 font-medium">Model</th>
                  {anyMeasured && <th className="border-b border-ink-800 px-3 py-2 text-right font-medium">{metricLabel} (CV)</th>}
                  {anyMeasured && <th className="border-b border-ink-800 px-3 py-2 text-right font-medium">Held-out</th>}
                  <th className="border-b border-ink-800 px-3 py-2 text-right font-medium">Confidence</th>
                  {anyMeasured && <th className="border-b border-ink-800 py-2 pl-3 text-right font-medium">Fit time</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => {
                  const top = index === 0;
                  const cell = "border-b border-line-soft py-2.5";
                  return (
                    <tr key={row.key} className={top ? "bg-[#FBF3F1]" : undefined}>
                      <td className={`${cell} pr-3 ${top ? "font-semibold text-ink-900" : "text-ink-800"}`}>
                        {row.name}{top && <span className="ml-2 font-mono text-[11px] font-normal text-accent-ink">recommended</span>}
                        {row.untested && <Pill tone="caution" className="ml-2">untested</Pill>}
                      </td>
                      {anyMeasured && <td className={`${cell} px-3 text-right font-mono text-[13px]`}>{row.measured?.primary_score != null ? formatMetricValue(metricName, row.measured.primary_score) : "—"}</td>}
                      {anyMeasured && <td className={`${cell} px-3 text-right font-mono text-[13px]`}>{row.measured?.holdout_score != null ? formatMetricValue(metricName, row.measured.holdout_score) : "—"}</td>}
                      <td className={`${cell} px-3 text-right font-mono text-[13px]`}>{percent(row.confidence, 0)}</td>
                      {anyMeasured && <td className={`${cell} pl-3 text-right font-mono text-[13px]`}>{seconds(row.measured?.train_seconds)}</td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Secondary detail, collapsed by default */}
        <div className="border-t border-line-soft">
          <Disclosure summary="Why ALTAIR selected this"
                      meta={<span className="font-mono text-[12px] text-ink-500">{current.justifications.length} reasons</span>}>
            <ol className="space-y-2.5">
              {current.justifications.map((line, index) => (
                <li key={index} className="flex gap-3 text-[15px] leading-relaxed text-ink-800">
                  <span className="w-5 shrink-0 font-mono text-[13px] leading-[1.9] text-ink-500">{index + 1}</span>
                  <span>{highlightMetric(line, winnerMeasurement?.cv_mean != null ? metric(winnerMeasurement.cv_mean) : null)}</span>
                </li>
              ))}
            </ol>
            {current.library_reason && (
              <p className="mt-4 text-[14px] leading-relaxed text-ink-700">
                <span className="font-semibold text-ink-900">Library · {titleCase(current.library)}: </span>{current.library_reason}
              </p>
            )}
          </Disclosure>

          {winnerMeasurement?.metrics && (
            <Disclosure summary="All held-out metrics"
                        meta={<span className="font-mono text-[12px] text-ink-500">{current.algorithm_name}</span>}>
              <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-5">
                {Object.entries(winnerMeasurement.metrics)
                  .filter(([name]) => DISPLAY_METRICS.includes(name))
                  .map(([name, value]) => (
                    <Stat key={name} label={METRIC_LABELS[name] ?? name} value={formatMetricValue(name, value as number)} />
                  ))}
              </div>
            </Disclosure>
          )}

          {data.initial && data.final && (
            <Disclosure id="initial-vs-final" summary="First pick vs final pick" defaultOpen={!!revised}
                        meta={revised ? <Pill tone="caution">revised</Pill> : <Pill tone="positive">confirmed</Pill>}>
              <div className="grid md:grid-cols-2">
                <RecommendationCard label="First pick" recommendation={data.initial} muted />
                <RecommendationCard label="Final pick" recommendation={data.final} />
              </div>
            </Disclosure>
          )}
        </div>
      </article>

      {/* ------------------------------------------------------- side column */}
      <aside aria-label="Score and checks" className="min-w-0 flex-[1_1_300px] space-y-8">
        <section id="breakdown" className="scroll-mt-24 space-y-3">
          <h3 className="font-serif text-[17px] font-semibold text-ink-900">Why this score</h3>
          {components.map(([key, value]) => {
            const negative = key === "adversarial" && value < 0;
            return (
              <div key={key} className="grid grid-cols-[minmax(0,1fr)_64px_44px] items-center gap-3 text-[14px]">
                <span className="text-ink-700">
                  {COMPONENT_LABELS[key] ?? titleCase(key)}
                  {breakdown.weights[key] != null && <span className="ml-1.5 font-mono text-[11px] text-ink-500">×{breakdown.weights[key].toFixed(2)}</span>}
                </span>
                <span aria-hidden className="h-1 bg-ink-100">
                  <span className={`block h-1 ${key === "adversarial" ? "bg-accent" : "bg-ink-800"}`}
                        style={{ width: `${Math.max(0, Math.min(1, Math.abs(value))) * 100}%` }} />
                </span>
                <span className={`text-right font-mono ${negative ? "text-accent-ink" : "text-ink-900"}`}>{metric(value, 2)}</span>
              </div>
            );
          })}
          <div className="flex justify-between border-t border-ink-800 pt-2.5 text-[14px] font-semibold text-ink-900">
            <span>Confidence</span><span className="font-mono">{percent(current.confidence, 0)}</span>
          </div>
          {breakdown.explanation && (
            <details className="group text-[13px] leading-relaxed text-ink-600">
              <summary className="cursor-pointer list-none text-ink-800 underline underline-offset-2 [&::-webkit-details-marker]:hidden">
                How it&rsquo;s calculated
              </summary>
              <p className="mt-2">{breakdown.explanation}</p>
              <p className="mt-1.5">The language model does not set this number. Each part is measured, weighted and recorded.</p>
            </details>
          )}
        </section>

        {breakdown.promotion_note && (
          <section className="space-y-1.5 border-t border-line-soft pt-5">
            <h3 className="flex items-center gap-2 font-mono text-[12px] uppercase tracking-[0.04em] text-ink-500">
              <span aria-hidden className="h-[7px] w-[7px] bg-highlight" />Promotion note
            </h3>
            <p className="text-[14px] leading-relaxed text-ink-800">{breakdown.promotion_note}</p>
          </section>
        )}

        <section className="space-y-2 border-t border-line-soft pt-5">
          <h3 className="font-mono text-[12px] uppercase tracking-[0.04em] text-accent-ink">
            5 · Challenge{verdict ? ` · ${verdict === "REJECT" ? "sent back" : "passed"}` : ""}
          </h3>
          {topChallenge ? (
            <>
              <p className="text-[15px] leading-relaxed text-ink-900">{topChallenge.challenge}</p>
              {topChallenge.recommendation && <p className="text-[14px] leading-relaxed text-ink-600">{topChallenge.recommendation}</p>}
              <p className="font-mono text-[12px] text-ink-500">
                {challenges.length} raised · {checks.length} checks
              </p>
            </>
          ) : (
            <p className="text-[14px] text-ink-600">{skeptic ? "No challenges raised." : "The Skeptic has not run yet."}</p>
          )}
          <Link href={`/projects/${id}/challenge`} className="inline-block text-[14px] text-accent-ink underline underline-offset-2 hover:text-ink-900">
            See the challenge stage
          </Link>
        </section>

        {revised && (
          <section className="space-y-2 border-t border-line-soft pt-5">
            <h3 className="flex items-center gap-2 font-mono text-[12px] uppercase tracking-[0.04em] text-ink-500">
              <span aria-hidden className="h-[7px] w-[7px] bg-highlight" />7 · Reflect · revised
            </h3>
            <p className="text-[15px] leading-relaxed text-ink-900">
              {data.initial?.algorithm_name} → {data.final?.algorithm_name}
            </p>
            <a href="#initial-vs-final" className="inline-block text-[14px] text-accent-ink underline underline-offset-2 hover:text-ink-900">
              Compare the two picks
            </a>
          </section>
        )}

        <section className="space-y-3 border-t border-line-soft pt-5">
          <h3 className="font-mono text-[12px] uppercase tracking-[0.04em] text-ink-500">Cite this run</h3>
          <p className="font-mono text-[12px] leading-relaxed text-ink-800">{citation}</p>
          <div className="flex flex-wrap gap-2">
            <CopyButton text={citation} />
            <Link href={`/projects/${id}/report`} className={buttonClass("dark")}>Export report</Link>
          </div>
        </section>
      </aside>
    </div>
  );
}

const COMPONENT_LABELS: Record<string, string> = {
  dataset_fit: "Fits the dataset",
  agent_reasoning: "Agent reasoning",
  adversarial: "Challenge check",
  empirical: "Measured result",
  reflection: "Self-reflection",
};

/** One figure in the row of key numbers under the verdict. */
function Figure1({ label, value, of, first = false }: { label: string; value: string; of?: string; first?: boolean }) {
  return (
    <div className={`flex flex-[1_1_140px] flex-col gap-0.5 py-3.5 ${first ? "pr-5" : "border-l border-line-soft px-5"}`}>
      <dt className="truncate text-[13px] text-ink-500" title={label}>{label}</dt>
      <dd className="font-mono text-[24px] text-ink-900">
        {value}{of && <span className="text-[14px] text-ink-500"> {of}</span>}
      </dd>
    </div>
  );
}

/** Wrap the first occurrence of the CV score (and a following "± / +/- std") in the highlighter. */
function highlightMetric(line: string, cvText: string | null) {
  if (!cvText) return line;
  const at = line.indexOf(cvText);
  if (at < 0) return line;
  const rest = line.slice(at + cvText.length);
  const std = rest.match(/^\s*(±|\+\/-)\s*[0-9.]+/)?.[0] ?? "";
  return (
    <>
      {line.slice(0, at)}
      <span className="mark">{cvText}{std}</span>
      {rest.slice(std.length)}
    </>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <Button variant="secondary" aria-live="polite"
            onClick={async () => {
              try { await navigator.clipboard.writeText(text); setCopied(true); } catch { /* clipboard unavailable */ }
            }}>
      {copied ? "Copied" : "Copy citation"}
    </Button>
  );
}

function RecommendationCard({
  label, recommendation, muted = false,
}: { label: string; recommendation: Recommendation; muted?: boolean }) {
  return (
    <div className={muted
      ? "border-ink-800 py-4 pr-6 md:border-r"
      : "border-t-[3px] border-accent py-4 md:pl-6"}>
      <Label>{label}</Label>
      <div className={`mt-1 font-serif text-[20px] font-semibold ${muted ? "text-ink-500" : "text-ink-900"}`}>
        {recommendation.algorithm_name}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-3 text-[13px] text-ink-500">
        <span className="font-mono">{percent(recommendation.confidence, 0)} confidence</span>
        <span className="font-mono">iteration {recommendation.iteration}</span>
        {recommendation.superseded && <Pill tone="caution">superseded</Pill>}
      </div>
    </div>
  );
}
