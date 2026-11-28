"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import type { ReportSection } from "@/lib/types";
import { Timeline } from "@/components/Timeline";
import {
  Button, Callout, Card, EmptyState, Label, LoadingBlock, Pill, Table, Td, Th, severityTone,
} from "@/components/ui";
import { sectionKicker } from "@/components/projectSections";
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
                  action={<Button onClick={async () => {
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
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0 max-w-[780px]">
          <div className="kicker">{sectionKicker("report")}</div>
          <h1 className="mt-3 font-serif text-[34px] font-semibold leading-[1.15] tracking-[-0.01em] text-ink-900 md:text-[42px]">
            {data.title}
          </h1>
          <p className="mt-2 font-mono text-[12px] uppercase tracking-[0.08em] text-ink-500">
            Version {data.version} · generated from persisted artefacts only
          </p>
        </div>
        <Callout title="Export" className="w-full sm:w-auto">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={async () => {
              await navigator.clipboard.writeText(data.markdown);
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }}>{copied ? "Copied" : "Copy Markdown"}</Button>
            <Button size="sm" variant="dark" onClick={download}>Download .md</Button>
            <Button size="sm" onClick={async () => {
              setBusy(true);
              try { await api.getReport(id, true); await refresh(); } finally { setBusy(false); }
            }} disabled={busy}>{busy ? "Regenerating…" : "Regenerate"}</Button>
          </div>
        </Callout>
      </div>

      <dl className="rule-top rule-bottom grid grid-cols-2 gap-5 py-4 sm:grid-cols-4">
        <div>
          <dt><Label>Initial recommendation</Label></dt>
          <dd className="mt-1 font-serif text-[17px] font-semibold text-ink-500">{data.initial_recommendation ?? "—"}</dd>
        </div>
        <div>
          <dt><Label>Final recommendation</Label></dt>
          <dd className="mt-1 font-serif text-[17px] font-semibold text-ink-900">{data.final_recommendation ?? "—"}</dd>
        </div>
        <div>
          <dt><Label>Decision changed</Label></dt>
          <dd className="mt-1.5">
            <Pill tone={data.decision_changed ? "caution" : "positive"}>
              {data.decision_changed ? "Yes — revised" : "No — validated"}
            </Pill>
          </dd>
        </div>
        <div>
          <dt><Label>Iterations</Label></dt>
          <dd className="mt-1 font-mono text-[17px] font-bold text-ink-900">{data.summary.iterations}</dd>
        </div>
      </dl>

      <div className="grid gap-8 lg:grid-cols-[200px_1fr]">
        <nav aria-label="Report contents" className="sticky top-24 hidden h-fit lg:block">
          <Label className="font-bold text-ink-900">Contents</Label>
          <ol className="mt-2 space-y-1">
            {data.sections.map((section, index) => (
              <li key={section.key}>
                <a href={`#${section.key}`} className="flex gap-2 py-0.5 text-[13px] text-ink-600 hover:text-accent-ink hover:underline">
                  <span className="font-mono text-ink-500">{String(index + 1).padStart(2, "0")}</span>
                  {section.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <article className="mx-auto w-full max-w-[760px] rounded-sm border border-line bg-elevated px-6 py-8 md:px-12 md:py-10">
          {data.sections.map((section, index) => (
            <section key={section.key} id={section.key} className="scroll-mt-24 [&+&]:mt-10">
              <div className="prose-report">
                <h2><span className="text-ink-500">{String(index + 1).padStart(2, "0")}</span> · {section.title}</h2>
                <p>{section.body}</p>
              </div>
              <SectionData section={section} />
            </section>
          ))}
        </article>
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
            <ul className="mt-3 border-y border-ink-800">
              {data.warnings.map((warning: any, index: number) => (
                <li key={index} className="flex gap-3 border-b border-line-soft py-2 last:border-b-0">
                  <Pill tone={severityTone(warning.severity)} className="mt-0.5 shrink-0">{warning.severity}</Pill>
                  <span className="text-[14px] leading-relaxed text-ink-800">{warning.message}</span>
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
                    <Td><span className="text-ink-600">{rel.statistic.replace(/_/g, " ")}</span></Td>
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
                  <Td><span className="text-ink-600">{candidate.library}</span></Td>
                  <Td align="right" mono>{metric(candidate.suitability, 2)}</Td>
                  <Td className="max-w-[420px]">{candidate.why_appropriate?.[0] ?? "—"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          {Array.isArray(data.excluded) && data.excluded.length > 0 && (
            <div className="mt-4">
              <Label>Excluded</Label>
              <ul className="mt-1.5 space-y-1">
                {data.excluded.map((item: any) => (
                  <li key={item.algorithm} className="text-[13px] leading-relaxed text-ink-600">
                    <span className="font-semibold text-ink-800">{item.name}: </span>{item.reason}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      );

    case "agent_analysis":
      return (
        <div className="mt-3 border-y border-ink-800">
          {(data.agents ?? []).map((agent: any) => (
            <div key={agent.agent} className="border-b border-line-soft py-3 last:border-b-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[13px] font-semibold text-ink-900">
                  {agent.agent.replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase())}
                </span>
                <Pill tone={agent.reasoning_source === "llm_augmented" ? "positive" : "neutral"}>
                  {agent.reasoning_source === "llm_augmented" ? "LLM-augmented" : "Deterministic"}
                </Pill>
              </div>
              <p className="mt-1 font-serif text-[15px] leading-relaxed text-ink-800">{agent.summary}</p>
              {agent.rationale?.length > 0 && (
                <ul className="mt-2 space-y-1">
                  {agent.rationale.slice(0, 3).map((line: string, index: number) => (
                    <li key={index} className="text-[13px] leading-relaxed text-ink-600">— {line}</li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </div>
      );

    case "adversarial_verification":
      return (
        <div className="mt-3 border-y border-ink-800">
          {(data.challenges ?? []).map((challenge: any, index: number) => (
            <div key={index} className="border-b border-line-soft py-3 last:border-b-0">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <span className="font-serif text-[15px] font-semibold text-ink-900">{challenge.challenge}</span>
                <div className="flex shrink-0 gap-1.5">
                  {challenge.blocking && <Pill tone="critical">blocking</Pill>}
                  <Pill tone={severityTone(challenge.severity)}>{challenge.severity}</Pill>
                </div>
              </div>
              <dl className="mt-2 space-y-1 text-[13px] leading-relaxed">
                <div><dt className="inline font-semibold text-ink-800">Risk: </dt><dd className="inline text-ink-600">{challenge.risk}</dd></div>
                <div><dt className="inline font-semibold text-ink-800">Evidence: </dt><dd className="inline text-ink-600">{challenge.evidence}</dd></div>
                <div><dt className="inline font-semibold text-ink-800">Recommendation: </dt><dd className="inline text-ink-600">{challenge.recommendation}</dd></div>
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
                <span className="text-[14px] font-semibold text-ink-900">{experiment.name}</span>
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
                      <Td><span className="text-ink-600">{model.library}</span></Td>
                      <Td align="right" mono>
                        {model.status === "complete"
                          ? formatMetricValue(experiment.primary_metric, model.primary_score)
                          : <span className="text-ink-500">{model.status}</span>}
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
        <div className="mt-3 border-y border-ink-800">
          {(data.reflections ?? []).map((reflection: any) => (
            <div key={reflection.iteration} className="border-b border-line-soft py-3 last:border-b-0">
              <div className="flex flex-wrap items-center gap-2">
                <Label>Iteration {reflection.iteration}</Label>
                <Pill tone={reflection.supported ? "positive" : "caution"}>
                  {reflection.supported ? "Supported: YES" : "Supported: NO"}
                </Pill>
                <Pill tone={reflection.should_change ? "caution" : "neutral"}>
                  {reflection.should_change ? "Change: YES" : "Change: NO"}
                </Pill>
                {reflection.triggered_new_iteration && <Pill tone="accent">returned to analysis</Pill>}
              </div>
              <p className="mt-2 font-serif text-[15px] leading-relaxed text-ink-800">{reflection.explanation}</p>
              {reflection.revised_algorithm && (
                <p className="mt-1.5 text-[13px] text-ink-600">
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
        <div className="mt-3 grid md:grid-cols-2">
          {["initial", "final"].map((stage) => {
            const rec = data[stage];
            if (!rec) return null;
            return (
              <div key={stage}
                   className={stage === "final" ? "border-t-2 border-accent py-4 md:pl-6" : "border-ink-800 py-4 pr-6 md:border-r"}>
                <Label>{stage === "final" ? "Final" : "Initial"}</Label>
                <div className={`mt-1 font-serif text-[20px] font-semibold ${stage === "final" ? "text-ink-900" : "text-ink-500"}`}>{rec.algorithm_name}</div>
                <div className="mt-0.5 font-mono text-[12px] text-ink-500">
                  {percent(rec.confidence, 0)} confidence · {rec.library}
                </div>
                {stage === "final" && rec.justifications?.length > 0 && (
                  <ol className="mt-2.5 space-y-1 border-t border-line-soft pt-2">
                    {rec.justifications.map((line: string, index: number) => (
                      <li key={index} className="flex gap-2 font-serif text-[15px] leading-relaxed text-ink-800">
                        <span className="font-mono text-[12px] leading-[1.9] text-ink-500">{index + 1}.</span>{line}
                      </li>
                    ))}
                  </ol>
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
            <li key={index} className="flex gap-2.5 font-serif text-[15px] leading-relaxed text-ink-800">
              <span aria-hidden className="text-ink-500">—</span>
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
    <div className="flex items-baseline justify-between gap-4 border-b border-line-soft py-1.5">
      <dt className="text-ink-600">{label}</dt>
      <dd className="tabular text-ink-900">{value}</dd>
    </div>
  );
}
