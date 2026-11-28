"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { isProjectActive, useApi } from "@/lib/hooks";
import { EmptyState, LoadingBlock } from "@/components/ui";
import { sectionKicker } from "@/components/projectSections";
import { metric, percent, seconds } from "@/lib/format";

const SEVERITY_ORDER: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

/** Stage 5: what the Skeptic (adversarial agent) raised, and what came of it. */
export default function ChallengePage() {
  const { id } = useParams<{ id: string }>();
  const project = useApi(() => api.getProject(id), [id], { pollMs: 5000 });
  const active = isProjectActive(project.data?.status);
  const activity = useApi(() => api.getActivity(id), [id], { pollMs: active ? 3000 : 20000 });
  const rec = useApi(() => api.getRecommendation(id), [id], { pollMs: active ? 5000 : 30000 });

  const skeptic = activity.data?.agents.find((a) => a.agent === "skeptic_agent");

  if (!activity.data) return <LoadingBlock lines={5} />;
  if (!skeptic || skeptic.status === "pending" || !skeptic.detail) {
    return (
      <EmptyState title={skeptic?.status === "running" ? "The Skeptic is checking the plan…" : "No challenges yet"}
                  description="Once candidates are researched, the Skeptic looks for reasons the recommendation could be wrong. Its challenges appear here." />
    );
  }

  const detail = skeptic.detail;
  const output = detail.output as { verdict?: string; checks_performed?: string[] };
  const verdict = output.verdict ?? null;
  const checks = output.checks_performed ?? [];
  const findings = [...detail.findings].sort(
    (a, b) => (SEVERITY_ORDER[a.severity] ?? 5) - (SEVERITY_ORDER[b.severity] ?? 5));
  const blocking = findings.filter((f) => f.blocking).length;
  const raisedTitles = new Set(findings.map((f) => f.title));
  const cleanChecks = checks.filter((c) => !raisedTitles.has(c));

  const current = rec.data?.current;
  const adversarial = current?.score_breakdown.components.adversarial;
  const weight = current?.score_breakdown.weights.adversarial;

  const headline = findings.length === 0
    ? "The Skeptic tried to break the plan and found nothing"
    : `The Skeptic raised ${findings.length} challenge${findings.length === 1 ? "" : "s"}`;
  const body = findings.length === 0
    ? `It ran ${checks.length} check${checks.length === 1 ? "" : "s"} against the data and the proposed model, and none turned up a problem.`
    : blocking > 0
      ? `Its job is to find reasons the recommendation could be wrong. ${blocking} of these ${blocking === 1 ? "was" : "were"} serious enough to send the study back for another round (verdict ${verdict ?? "REJECT"}).`
      : `Its job is to find reasons the recommendation could be wrong. None of these was serious enough to stop the study (verdict ${verdict ?? "PASS"}); each one is answered below.`;

  return (
    <div className="flex flex-wrap items-start gap-12">
      <div className="min-w-0 flex-[999_1_560px] space-y-9">
        <section className="space-y-3.5">
          <div className="kicker">{sectionKicker("challenge")}</div>
          <h2 className="font-serif text-[30px] font-semibold leading-tight tracking-[-0.015em] text-ink-900">{headline}</h2>
          <p className="max-w-[640px] text-[16px] leading-relaxed text-ink-700">{body}</p>
        </section>

        {findings.map((finding, index) => (
          <article key={index} className="space-y-4 rounded-md border border-line bg-elevated p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h3 className="font-serif text-[19px] font-semibold text-ink-900">{finding.title}</h3>
              <span className="font-mono text-[12px] text-ink-600">
                severity{" "}
                <strong className={finding.severity === "high" || finding.severity === "critical" ? "text-accent-ink" : "text-ink-900"}>
                  {finding.severity}
                </strong>
                {" · "}
                <span className={finding.blocking ? "text-accent-ink" : "text-ink-900"}>
                  {finding.blocking ? "sent the study back" : "answered"}
                </span>
              </span>
            </div>
            <dl className="grid grid-cols-1 gap-x-5 gap-y-3 text-[15px] leading-relaxed sm:grid-cols-[120px_minmax(0,1fr)]">
              <dt className="text-ink-500">Risk</dt>
              <dd className="text-ink-800">{finding.detail}</dd>
              {finding.evidence && (
                <>
                  <dt className="text-ink-500">Evidence</dt>
                  <dd className="font-mono text-[13px] leading-[1.7] text-ink-800">{finding.evidence}</dd>
                </>
              )}
              {finding.recommendation && (
                <>
                  <dt className="text-ink-500">What to do</dt>
                  <dd className="text-ink-800">{finding.recommendation}</dd>
                </>
              )}
            </dl>
          </article>
        ))}

        {cleanChecks.length > 0 && (
          <section className="space-y-2.5">
            <h3 className="font-serif text-[17px] font-semibold text-ink-900">
              {findings.length ? "Also checked" : "What it checked"}
            </h3>
            <ul className="list-disc space-y-1.5 pl-5 text-[15px] leading-relaxed text-ink-700">
              {cleanChecks.map((check) => <li key={check}>{check}</li>)}
            </ul>
          </section>
        )}
      </div>

      <aside aria-label="Effect on the result" className="min-w-0 flex-[1_1_300px] space-y-7">
        <section className="space-y-2.5">
          <h3 className="font-serif text-[17px] font-semibold text-ink-900">Effect on the result</h3>
          <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-2 text-[14px]">
            <dt className="text-ink-600">Challenges raised</dt><dd className="font-mono">{findings.length}</dd>
            <dt className="text-ink-600">Sent the study back</dt>
            <dd className={`font-mono ${blocking ? "text-accent-ink" : ""}`}>{blocking}</dd>
            <dt className="text-ink-600">Checks run</dt><dd className="font-mono">{checks.length}</dd>
            {adversarial != null && (
              <>
                <dt className="text-ink-600">Challenge score</dt>
                <dd className="font-mono">{metric(adversarial, 2)}</dd>
              </>
            )}
          </dl>
          {adversarial != null && weight != null && (
            <p className="text-[13px] leading-relaxed text-ink-500">
              The challenge score counts for {percent(weight, 0)} of the final recommendation score. Lower means the
              Skeptic found more against the recommended model.
            </p>
          )}
        </section>

        <section className="space-y-1.5 border-t border-line-soft pt-5">
          <h3 className="font-mono text-[12px] uppercase tracking-[0.04em] text-ink-500">Agent</h3>
          <p className="text-[14px] leading-relaxed text-ink-800">
            Skeptic · <span className="font-mono text-[13px]">{skeptic.reasoning_source ?? "deterministic"}</span>
            {" · "}{detail.tool_calls.length} tool call{detail.tool_calls.length === 1 ? "" : "s"}
            {skeptic.duration_ms != null && <> · {seconds(skeptic.duration_ms / 1000)}</>}
            {skeptic.run_count > 1 && <> · {skeptic.run_count} runs</>}
          </p>
          <Link href={`/projects/${id}/agents#agent-skeptic_agent`}
                className="inline-block text-[14px] text-accent-ink underline underline-offset-2 hover:text-ink-900">
            Show its reasoning and tool calls
          </Link>
        </section>

        <Link href={`/projects/${id}/experiments`}
              className="block border-t border-line-soft pt-5 text-[15px] text-accent-ink underline underline-offset-2 hover:text-ink-900">
          Next: 6 · Experiment
        </Link>
      </aside>
    </div>
  );
}
