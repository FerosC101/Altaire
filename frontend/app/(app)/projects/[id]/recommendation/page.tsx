"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { isProjectActive, useApi } from "@/lib/hooks";
import type { Recommendation } from "@/lib/types";
import { ConfidenceBreakdownChart, ModelComparisonChart, type ModelBar } from "@/components/charts";
import {
  Button, Callout, Card, EmptyState, Figure, FootRef, Label, LoadingBlock, NoteMarker, Pill,
  Stat, Table, TableCaption, Td, Th, buttonClass, severityTone, statusTone,
} from "@/components/ui";
import { sectionKicker } from "@/components/projectSections";
import { formatMetricValue, metric, percent, titleCase } from "@/lib/format";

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
                  description="ALTAIR produces a recommendation once the agents have generated and scored candidates. Start the analysis from the Agents tab." />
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

  // Footnotes are numbered in the order they are placed.
  const notes: Note[] = [];
  if (topChallenge) notes.push({ n: notes.length + 1, kind: "challenge" });
  if (revised) notes.push({ n: notes.length + 1, kind: "revision" });
  const noteFor = (kind: Note["kind"]) => notes.find((n) => n.kind === kind);

  // Fig. 1: measured candidates only. Recommended model first, then the API's order.
  const metricName = breakdown.selection_metric ?? "";
  const metricLabel = breakdown.selection_metric_label ?? "Selection metric";
  const bars: ModelBar[] = candidates
    .filter((c) => c.measured && typeof c.measured.primary_score === "number")
    .map((c) => ({
      name: c.name ?? c.algorithm,
      score: c.measured.primary_score,
      std: c.measured.cv_std ?? null,
      holdout: c.measured.holdout_score ?? null,
      selected: c.algorithm === current.algorithm,
    }));
  const hasComparison = bars.length > 0;
  let figure = 0;
  const comparisonFig = hasComparison ? ++figure : null;
  const breakdownFig = ++figure;

  // Abstract: the first two justifications. If one already quotes the CV score,
  // highlight it in place rather than repeating it in an extra sentence.
  const abstractLines = current.justifications.slice(0, 2);
  const cvText = winnerMeasurement?.cv_mean != null ? metric(winnerMeasurement.cv_mean) : null;
  const metricInText = !!cvText && abstractLines.some((line) => line.includes(cvText));

  const kicker = `${sectionKicker("recommendation")}${current.stage !== "final" ? " · Provisional" : ""}`;
  const citation = `ALTAIR. ${project.data?.name ?? "Untitled project"}, iteration ${project.data?.current_iteration ?? current.iteration}. ` +
    `Recommendation: ${current.algorithm_name}, confidence ${percent(current.confidence, 0)}.`;

  return (
    <div className="flex flex-wrap gap-10">
      {/* ------------------------------------------------------------ article */}
      <article className="min-w-0 space-y-10" style={{ flex: "999 1 600px" }}>
        <header>
          <div className="kicker">{kicker}</div>
          <h1 className="mt-3 max-w-[780px] font-serif text-[34px] font-semibold leading-[1.15] tracking-[-0.01em] text-ink-900 md:text-[44px]">
            {current.algorithm_name}
            {notes.map((note, i) => (
              <span key={note.n}>
                {i > 0 && <sup className="font-mono text-[0.55em] text-accent-ink">,</sup>}
                <FootRef n={note.n} href={`#note-${note.n}`} />
              </span>
            ))}
          </h1>
          <p className="mt-2 text-[15px] text-ink-500">
            {current.stage === "final" ? "Recommended model" : "Provisional recommendation — experiments pending"}
            {" · "}library <span className="font-mono text-ink-800">{titleCase(current.library)}</span>
          </p>

          {/* Abstract */}
          <div className="rule-top rule-bottom mt-6 flex flex-wrap gap-x-8 gap-y-5 py-5">
            <div className="min-w-[260px] flex-1">
              <div className="font-mono text-[12px] font-bold uppercase tracking-[0.1em] text-ink-900">Abstract</div>
              <p className="mt-2 font-serif text-[18px] leading-[1.6] text-ink-800">
                {abstractLines.map((line, i) => <span key={i}>{highlightMetric(line, cvText)} </span>)}
                {winnerMeasurement?.cv_mean != null && !metricInText && (
                  <>
                    Cross-validated {metricLabel}:{" "}
                    <span className="mark">
                      {metric(winnerMeasurement.cv_mean)}
                      {winnerMeasurement.cv_std != null && <> ± {metric(winnerMeasurement.cv_std, 3)}</>}
                    </span>.{" "}
                  </>
                )}
                {revised && (
                  <>
                    An earlier run favoured {data.initial!.algorithm_name}; the recommendation was revised
                    after measurement.
                    <FootRef n={noteFor("revision")!.n} href={`#note-${noteFor("revision")!.n}`} />
                  </>
                )}
              </p>
            </div>
            <div className="w-[180px] shrink-0 border-l border-ink-800 pl-6">
              <div className="font-mono text-[12px] font-bold uppercase tracking-[0.1em] text-ink-900">Confidence</div>
              <div className="mt-1 font-mono text-[56px] font-bold leading-none text-accent">
                {percent(current.confidence, 0)}
              </div>
              <a href="#breakdown" className="mt-3 inline-block text-[13px] text-ink-700 underline underline-offset-2 hover:text-accent-ink">
                How it is built ↓
              </a>
            </div>
          </div>
        </header>

        {/* Measured performance */}
        {winnerMeasurement && (
          <section aria-labelledby="measured-heading">
            <h2 id="measured-heading" className="text-[16px] font-semibold text-ink-900">Measured performance</h2>
            <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
              {Object.entries(winnerMeasurement.metrics ?? {})
                .filter(([name]) => DISPLAY_METRICS.includes(name))
                .map(([name, value]) => (
                  <Stat key={name} label={METRIC_LABELS[name] ?? name} value={formatMetricValue(name, value as number)} />
                ))}
            </div>
            <p className="mt-3 text-[13px] text-ink-500">
              Held-out test split. Ranking used the cross-validated {breakdown.selection_metric_label ?? "selection metric"}
              {winnerMeasurement.cv_mean != null && (
                <> (<span className="font-mono">{metric(winnerMeasurement.cv_mean)} ± {metric(winnerMeasurement.cv_std, 3)}</span>)</>
              )}.
            </p>
          </section>
        )}

        {/* Fig. 1: model comparison */}
        {hasComparison && (
          <Figure number={comparisonFig!}
                  caption={<>{metricLabel} by model (cross-validated; whiskers show the fold standard deviation). The recommended model is marked in red.</>}>
            <ModelComparisonChart models={bars} metricName={metricName} metricLabel={metricLabel}
                                  higherIsBetter={!LOWER_IS_BETTER.includes(metricName)} />
          </Figure>
        )}

        {/* Fig. 2: confidence breakdown */}
        <div className="space-y-4">
          <Figure number={breakdownFig} id="breakdown"
                  title="How the confidence was computed"
                  caption={breakdown.explanation || "Component scores and their weights."}>
            <p className="mb-3 text-[13px] leading-relaxed text-ink-500">
              The language model does not set this number. Each component is measured, weighted and recorded.
            </p>
            <ConfidenceBreakdownChart components={breakdown.components} weights={breakdown.weights} />
          </Figure>
          {breakdown.promotion_note && (
            <Callout title="Promotion note">
              <p className="font-serif text-[16px] leading-relaxed text-ink-800">{breakdown.promotion_note}</p>
            </Callout>
          )}
        </div>

        {/* Table 1: why selected + alternatives */}
        <section aria-labelledby="why-heading">
          <h2 id="why-heading" className="text-[16px] font-semibold text-ink-900">Why ALTAIR selected this</h2>
          <ol className="mt-3 space-y-2.5">
            {current.justifications.map((line, index) => (
              <li key={index} className="flex gap-3 font-serif text-[16px] leading-relaxed text-ink-800">
                <span className="w-5 shrink-0 font-mono text-[13px] leading-[1.9] text-ink-500">{index + 1}.</span>
                <span>{line}</span>
              </li>
            ))}
          </ol>
          {current.library_reason && (
            <p className="mt-4 text-[14px] leading-relaxed text-ink-700">
              <span className="font-semibold text-ink-900">Why this library: </span>{current.library_reason}
            </p>
          )}

          <div className="mt-6">
            <TableCaption number={1}>Candidates and the confidence each earned. The recommended model is the first row.</TableCaption>
            <Table>
              <thead>
                <tr><Th>Model</Th><Th align="right">Confidence</Th><Th /></tr>
              </thead>
              <tbody>
                <tr className="bg-elevated">
                  <Td className="font-bold text-ink-900">{current.algorithm_name}</Td>
                  <Td align="right" mono className="font-bold text-ink-900">{percent(current.confidence, 0)}</Td>
                  <Td><Pill tone="critical">recommended</Pill></Td>
                </tr>
                {current.alternatives.map((alt) => (
                  <tr key={alt.algorithm}>
                    <Td>{alt.name}</Td>
                    <Td align="right" mono>{percent(alt.confidence, 0)}</Td>
                    <Td>{alt.untested && <Pill tone="caution">untested</Pill>}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            {current.alternatives.length === 0 && (
              <p className="mt-2 text-[13px] text-ink-500">No alternative candidates were scored.</p>
            )}
          </div>
        </section>

        {/* Initial vs final */}
        {data.initial && data.final && (
          <section id="initial-vs-final" aria-labelledby="ivf-heading" className="scroll-mt-24">
            <h2 id="ivf-heading" className="text-[16px] font-semibold text-ink-900">Initial vs final</h2>
            <p className="mt-1 text-[13px] text-ink-500">
              Researchers need to see whether the system changed its decision — and why.
            </p>
            <div className="mt-4 grid md:grid-cols-2">
              <RecommendationCard label="Initial recommendation" recommendation={data.initial} muted />
              <RecommendationCard label="Final recommendation" recommendation={data.final} />
            </div>
          </section>
        )}

        {/* Adversarial verification */}
        {challenges.length > 0 && (
          <section aria-labelledby="adv-heading">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 id="adv-heading" className="text-[16px] font-semibold text-ink-900">Adversarial verification</h2>
                <p className="mt-1 text-[13px] text-ink-500">
                  The Skeptic Agent returned {verdict ?? "a verdict"} after testing {checks.length} challenge categories.
                </p>
              </div>
              {verdict && <Pill tone={verdict === "REJECT" ? "critical" : statusTone(verdict)}>{verdict}</Pill>}
            </div>
            <ol className="mt-4 border-y-2 border-ink-800">
              {challenges.map((challenge, index) => (
                <li key={index} className="grid gap-x-5 gap-y-2 border-b border-line-soft py-4 last:border-b-0 md:grid-cols-[110px_1fr]">
                  <div className="flex flex-wrap items-start gap-1.5">
                    <Pill tone={severityTone(challenge.severity)}>{challenge.severity}</Pill>
                    {challenge.blocking && <Pill tone="critical">blocking</Pill>}
                  </div>
                  <div className="min-w-0">
                    <p className="font-serif text-[16px] font-semibold leading-snug text-ink-900">{challenge.challenge}</p>
                    {challenge.risk && <p className="mt-1 font-serif text-[15px] leading-relaxed text-ink-700">{challenge.risk}</p>}
                    <dl className="mt-2 grid gap-1 text-[13px] leading-relaxed text-ink-700">
                      {challenge.evidence && (
                        <div><dt className="inline font-semibold text-ink-900">Evidence: </dt><dd className="inline">{challenge.evidence}</dd></div>
                      )}
                      {challenge.recommendation && (
                        <div><dt className="inline font-semibold text-ink-900">Resolution: </dt><dd className="inline">{challenge.recommendation}</dd></div>
                      )}
                    </dl>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}
      </article>

      {/* ------------------------------------------------------- side column */}
      <aside aria-label="Notes and references" className="min-w-0 space-y-8 border-t-2 border-ink-800 pt-4"
             style={{ flex: "1 1 280px" }}>
        <section>
          <Label className="font-bold text-ink-900">Notes</Label>
          {notes.length === 0 ? (
            <p className="mt-3 text-[14px] text-ink-500">No open challenges.</p>
          ) : (
            <ol className="mt-3 space-y-5">
              {notes.map((note) => (
                <li key={note.n} id={`note-${note.n}`} className="flex scroll-mt-24 gap-3">
                  <NoteMarker n={note.n} tone={note.kind === "challenge" ? "red" : "ink"} />
                  {note.kind === "challenge" && topChallenge ? (
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-accent-ink">
                        Skeptic · challenge · {topChallenge.severity}
                      </div>
                      <p className="mt-1 font-serif text-[16px] leading-snug text-ink-900">{topChallenge.challenge}</p>
                      <p className="mt-1 text-[13px] italic text-ink-600">
                        {topChallenge.blocking ? "Blocking." : "Not blocking."}
                        {verdict && <> Verdict: {verdict}.</>}
                      </p>
                    </div>
                  ) : (
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-ink-600">
                        Reflection · revised
                      </div>
                      <p className="mt-1 font-serif text-[16px] leading-snug text-ink-900">
                        {data.initial?.algorithm_name} → {data.final?.algorithm_name}
                      </p>
                      <a href="#initial-vs-final" className="mt-1 inline-block text-[13px] text-ink-700 underline underline-offset-2 hover:text-accent-ink">
                        Compare initial and final
                      </a>
                    </div>
                  )}
                </li>
              ))}
            </ol>
          )}
        </section>

        <section>
          <Label className="font-bold text-ink-900">References</Label>
          <ol className="mt-3 space-y-2 text-[14px]">
            {[
              ["Dataset profile", `/projects/${id}/dataset`],
              ["Experiments", `/projects/${id}/experiments`],
              ["Agent activity", `/projects/${id}/agents`],
            ].map(([label, href], index) => (
              <li key={href} className="flex gap-2">
                <span className="font-mono text-ink-500">[{index + 1}]</span>
                <Link href={href} className="text-ink-800 underline underline-offset-2 hover:text-accent-ink">{label}</Link>
              </li>
            ))}
          </ol>
        </section>

        <Callout title="Cite this run">
          <p className="font-mono text-[12px] leading-relaxed text-ink-800">{citation}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <CopyButton text={citation} />
            <Link href={`/projects/${id}/report`} className={buttonClass("dark")}>Export report</Link>
          </div>
        </Callout>
      </aside>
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
      : "border-t-2 border-accent py-4 md:pl-6"}>
      <Label>{label}</Label>
      <div className={`mt-1 font-serif text-[20px] font-semibold ${muted ? "text-ink-500" : "text-ink-900"}`}>
        {recommendation.algorithm_name}
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-3 text-[13px] text-ink-500">
        <span className="font-mono">{percent(recommendation.confidence, 0)} confidence</span>
        <span className="font-mono">iteration {recommendation.iteration}</span>
        {recommendation.superseded && <Pill tone="caution">superseded</Pill>}
      </div>
      {recommendation.justifications.length > 0 && (
        <p className={`mt-2.5 border-t border-line-soft pt-2 font-serif text-[15px] leading-relaxed ${muted ? "text-ink-500" : "text-ink-800"}`}>
          {recommendation.justifications[recommendation.justifications.length - 1]}
        </p>
      )}
    </div>
  );
}
