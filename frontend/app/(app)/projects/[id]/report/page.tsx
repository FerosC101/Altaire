"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import type { ReportSection } from "@/lib/types";
import { Timeline } from "@/components/Timeline";
import {
  Button, Card, EmptyState, LoadingBlock, Pill, SectionHeader, Table, Td, Th, severityTone,
} from "@/components/ui";
import { count, formatMetricValue, metric, percent, seconds } from "@/lib/format";

export default function ReportPage() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error, refresh } = useApi(() => api.getReport(id), [id]);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  if (loading) return <Card><LoadingBlock lines={6} /></Card>;
  if (error || !data) {
    return (
      <EmptyState title="No report yet"
                  description="A research report is generated automatically when the multi-agent analysis completes."
                  action={<Button size="sm" onClick={async () => {
                    setBusy(true);
                    try { await api.getReport(id, true); await refresh(); } finally { setBusy(false); }
                  }} disabled={busy}>{busy ? "Generating…" : "Generate now"}</Button>} />
    );
  }

  async function download() {
    const blob = new Blob([data!.markdown], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `altair-report-${id.slice(0, 8)}-v${data!.version}.md`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-5">
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold tracking-tight text-ink-900">{data.title}</h1>
            <p className="mt-1 text-xs text-ink-500">
              Version {data.version} · generated from persisted artefacts only
            </p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={async () => {
              await navigator.clipboard.writeText(data.markdown);
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }}>{copied ? "Copied" : "Copy Markdown"}</Button>
            <Button size="sm" variant="secondary" onClick={download}>Download .md</Button>
            <Button size="sm" onClick={async () => {
              setBusy(true);
              try { await api.getReport(id, true); await refresh(); } finally { setBusy(false); }
            }} disabled={busy}>{busy ? "Regenerating…" : "Regenerate"}</Button>
          </div>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-5 border-t border-line pt-4 sm:grid-cols-4">
          <div>
            <div className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">Initial recommendation</div>
            <div className="mt-1 text-[14px] font-semibold text-ink-600">{data.initial_recommendation ?? "—"}</div>
          </div>
          <div>
            <div className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">Final recommendation</div>
            <div className="mt-1 text-[14px] font-semibold text-ink-900">{data.final_recommendation ?? "—"}</div>
          </div>
          <div>
            <div className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">Decision changed</div>
            <div className="mt-1">
              <Pill tone={data.decision_changed ? "caution" : "positive"}>
                {data.decision_changed ? "Yes — revised" : "No — validated"}
              </Pill>
            </div>
          </div>
          <div>
            <div className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">Iterations</div>
            <div className="tabular mt-1 text-[14px] font-semibold text-ink-900">{data.summary.iterations}</div>
          </div>
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-[200px_1fr]">
        <nav className="sticky top-20 hidden h-fit lg:block">
          <div className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">Contents</div>
          <ol className="mt-2 space-y-1">
            {data.sections.map((section, index) => (
              <li key={section.key}>
                <a href={`#${section.key}`} className="flex gap-2 py-0.5 text-xs text-ink-500 hover:text-accent">
                  <span className="tabular text-ink-300">{String(index + 1).padStart(2, "0")}</span>
                  {section.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="space-y-4">
          {data.sections.map((section) => (
            <Card key={section.key} as="section" className="scroll-mt-20">
              <div id={section.key} />
              <h2 className="text-[15px] font-semibold tracking-tight text-ink-900">{section.title}</h2>
              <p className="mt-2 text-[13px] leading-relaxed text-ink-600">{section.body}</p>
              <SectionData section={section} />
            </Card>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Each report section renders its own structured payload rather than prose alone. */
function SectionData({ section }: { section: ReportSection }) {
  const data = section.data ?? {};

  switch (section.key) {
    case "dataset_characteristics":
      return (
        <>
          {Array.isArray(data.warnings) && data.warnings.length > 0 && (
            <ul className="mt-3 space-y-1.5">
              {data.warnings.map((warning: any, index: number) => (
                <li key={index} className="flex gap-2.5">
                  <Pill tone={severityTone(warning.severity)} className="mt-0.5 shrink-0">{warning.severity}</Pill>
                  <span className="text-xs leading-relaxed text-ink-600">{warning.message}</span>
                </li>
              ))}
            </ul>
          )}
          {Array.isArray(data.target_relationships) && data.target_relationships.length > 0 && (
            <Table className="mt-4">
              <thead><tr><Th>Feature</Th><Th>Statistic</Th><Th align="right">Value</Th></tr></thead>
              <tbody>
                {data.target_relationships.map((rel: any) => (
                  <tr key={rel.feature}>
                    <Td><span className="font-mono text-[12.5px]">{rel.feature}</span></Td>
                    <Td><span className="text-xs text-ink-500">{rel.statistic.replace(/_/g, " ")}</span></Td>
                    <Td align="right" mono>{metric(rel.value, 3)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </>
      );

    case "candidate_algorithms":
      return (
        <>
          <Table className="mt-3">
            <thead><tr><Th>Algorithm</Th><Th>Library</Th><Th align="right">Suitability</Th><Th>Leading reason</Th></tr></thead>
            <tbody>
              {(data.candidates ?? []).map((candidate: any) => (
                <tr key={candidate.algorithm}>
                  <Td><span className="font-medium text-ink-900">{candidate.name}</span></Td>
                  <Td><span className="text-xs text-ink-500">{candidate.library}</span></Td>
                  <Td align="right" mono>{metric(candidate.suitability, 2)}</Td>
                  <Td className="max-w-[420px] text-xs">{candidate.why_appropriate?.[0] ?? "—"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          {Array.isArray(data.excluded) && data.excluded.length > 0 && (
            <div className="mt-3 border-t border-line pt-3">
              <div className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">Excluded</div>
              <ul className="mt-1.5 space-y-1">
                {data.excluded.map((item: any) => (
                  <li key={item.algorithm} className="text-xs leading-relaxed text-ink-500">
                    <span className="font-medium text-ink-600">{item.name}: </span>{item.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      );

    case "agent_analysis":
      return (
        <div className="mt-3 space-y-2.5">
          {(data.agents ?? []).map((agent: any) => (
            <div key={agent.agent} className="rounded border border-line bg-sunken p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] font-semibold text-ink-900">
                  {agent.agent.replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase())}
                </span>
                <Pill tone={agent.reasoning_source === "llm_augmented" ? "accent" : "neutral"}>
                  {agent.reasoning_source === "llm_augmented" ? "LLM-augmented" : "Deterministic"}
                </Pill>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-ink-600">{agent.summary}</p>
              {agent.rationale?.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {agent.rationale.slice(0, 3).map((line: string, index: number) => (
                    <li key={index} className="text-xs leading-relaxed text-ink-500">· {line}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      );

    case "adversarial_verification":
      return (
        <div className="mt-3 space-y-2.5">
          {(data.challenges ?? []).map((challenge: any, index: number) => (
            <div key={index} className="rounded border border-line bg-sunken p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="text-[13px] font-medium text-ink-900">{challenge.challenge}</span>
                <div className="flex shrink-0 gap-1.5">
                  {challenge.blocking && <Pill tone="critical">blocking</Pill>}
                  <Pill tone={severityTone(challenge.severity)}>{challenge.severity}</Pill>
                </div>
              </div>
              <dl className="mt-2 space-y-1 text-xs leading-relaxed">
                <div><dt className="inline font-medium text-ink-600">Risk: </dt><dd className="inline text-ink-500">{challenge.risk}</dd></div>
                <div><dt className="inline font-medium text-ink-600">Evidence: </dt><dd className="inline text-ink-500">{challenge.evidence}</dd></div>
                <div><dt className="inline font-medium text-ink-600">Recommendation: </dt><dd className="inline text-ink-500">{challenge.recommendation}</dd></div>
              </dl>
            </div>
          ))}
        </div>
      );

    case "model_comparison":
      return (
        <div className="mt-3 space-y-5">
          {(data.experiments ?? []).map((experiment: any) => (
            <div key={experiment.id}>
              <div className="mb-1.5 flex items-center gap-2">
                <span className="text-[13px] font-semibold text-ink-800">{experiment.name}</span>
                <Pill>{experiment.status}</Pill>
              </div>
              <Table>
                <thead>
                  <tr>
                    <Th>#</Th><Th>Model</Th><Th>Library</Th>
                    <Th align="right">{experiment.primary_metric_label} (CV)</Th>
                    <Th align="right">Held-out</Th><Th align="right">Std</Th><Th align="right">Train</Th>
                  </tr>
                </thead>
                <tbody>
                  {experiment.models.map((model: any) => (
                    <tr key={model.id}>
                      <Td mono>{model.rank ?? "—"}</Td>
                      <Td><span className="font-medium text-ink-900">{model.name}</span></Td>
                      <Td><span className="text-xs text-ink-500">{model.library}</span></Td>
                      <Td align="right" mono>
                        {model.status === "complete"
                          ? formatMetricValue(experiment.primary_metric, model.primary_score)
                          : <span className="text-xs text-ink-400">{model.status}</span>}
                      </Td>
                      <Td align="right" mono>{formatMetricValue(experiment.primary_metric, model.holdout_score)}</Td>
                      <Td align="right" mono>{metric(model.cv_std, 3)}</Td>
                      <Td align="right" mono>{seconds(model.train_seconds)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </div>
          ))}
        </div>
      );

    case "self_reflection":
      return (
        <div className="mt-3 space-y-2.5">
          {(data.reflections ?? []).map((reflection: any) => (
            <div key={reflection.iteration} className="rounded border border-line bg-sunken p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-2xs font-semibold uppercase tracking-[0.08em] text-ink-400">
                  Iteration {reflection.iteration}
                </span>
                <Pill tone={reflection.supported ? "positive" : "caution"}>
                  {reflection.supported ? "Supported: YES" : "Supported: NO"}
                </Pill>
                <Pill tone={reflection.should_change ? "caution" : "neutral"}>
                  {reflection.should_change ? "Change: YES" : "Change: NO"}
                </Pill>
                {reflection.triggered_new_iteration && <Pill tone="accent">returned to analysis</Pill>}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-ink-600">{reflection.explanation}</p>
              {reflection.revised_algorithm && (
                <p className="mt-1.5 text-xs text-ink-500">
                  <span className="font-medium text-ink-600">{reflection.original_algorithm}</span>
                  {" → "}
                  <span className="font-medium text-ink-800">{reflection.revised_algorithm}</span>
                </p>
              )}
            </div>
          ))}
        </div>
      );

    case "final_recommendation":
      return (
        <div className="mt-3 grid gap-3 md:grid-cols-2">
          {["initial", "final"].map((stage) => {
            const rec = data[stage];
            if (!rec) return null;
            return (
              <div key={stage}
                   className={`rounded-lg border p-4 ${stage === "final" ? "border-accent/40 bg-accent-soft" : "border-line bg-sunken"}`}>
                <div className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">
                  {stage === "final" ? "Final" : "Initial"}
                </div>
                <div className="mt-1 text-lg font-semibold text-ink-900">{rec.algorithm_name}</div>
                <div className="tabular mt-0.5 text-xs text-ink-500">
                  {percent(rec.confidence, 0)} confidence · {rec.library}
                </div>
                {stage === "final" && rec.justifications?.length > 0 && (
                  <ul className="mt-2.5 space-y-1 border-t border-line pt-2">
                    {rec.justifications.map((line: string, index: number) => (
                      <li key={index} className="text-xs leading-relaxed text-ink-600">· {line}</li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      );

    case "limitations":
      return (
        <ul className="mt-3 space-y-1.5">
          {(data.limitations ?? []).map((item: string, index: number) => (
            <li key={index} className="flex gap-2.5 text-xs leading-relaxed text-ink-600">
              <span className="mt-[6px] h-1 w-1 shrink-0 rounded-full bg-caution" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
      );

    case "experiment_history":
      return <div className="mt-4">{data.timeline?.length ? <Timeline events={data.timeline} /> : null}</div>;

    case "experimental_methodology":
      return (
        <dl className="mt-3 grid gap-x-8 gap-y-1.5 text-[13px] sm:grid-cols-2">
          <Row label="Random seed" value={String(data.random_seed ?? "—")} />
          <Row label="Cross-validation folds" value={String(data.cv_folds ?? "—")} />
          <Row label="Training rows" value={count(data.n_train_rows)} />
          <Row label="Held-out rows" value={count(data.n_test_rows)} />
          <Row label="Tracking backend" value={String(data.tracking?.backend ?? "—")} />
          <Row label="Selection metric" value={String(data.primary_metric ?? "—")} />
        </dl>
      );

    case "dataset_overview":
      return (
        <dl className="mt-3 grid gap-x-8 gap-y-1.5 text-[13px] sm:grid-cols-2">
          <Row label="Rows" value={count(data.rows)} />
          <Row label="Columns" value={count(data.columns)} />
          <Row label="Numerical features" value={count(data.numerical)} />
          <Row label="Categorical features" value={count(data.categorical)} />
          <Row label="Missing values" value={percent(data.missing_ratio)} />
          <Row label="Duplicate rows" value={count(data.duplicates)} />
        </dl>
      );

    case "problem_identification":
      return (
        <dl className="mt-3 grid gap-x-8 gap-y-1.5 text-[13px] sm:grid-cols-2">
          <Row label="Task" value={String(data.task ?? "—")} />
          <Row label="Confidence" value={percent(data.confidence, 0)} />
          <Row label="Target column" value={String(data.target ?? "—")} />
          <Row label="Target selected by" value={data.target_source === "user" ? "researcher" : "ALTAIR"} />
        </dl>
      );

    default:
      return null;
  }
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line py-1">
      <dt className="text-ink-500">{label}</dt>
      <dd className="tabular font-medium text-ink-800">{value}</dd>
    </div>
  );
}
