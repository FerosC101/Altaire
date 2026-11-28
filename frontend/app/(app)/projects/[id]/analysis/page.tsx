"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { isProjectActive, useApi } from "@/lib/hooks";
import { Button, Disclosure, EmptyState, Figure, LoadingBlock, ProgressBar } from "@/components/ui";
import { sectionKicker } from "@/components/projectSections";
import { FeatureAssociationChart } from "@/components/charts";
import { count, metric, percent, taskLabel } from "@/lib/format";

/** Small coloured square used to mark how much a note matters. */
function SeverityMark({ severity }: { severity: string }) {
  const colour = severity === "high" || severity === "critical" ? "bg-accent"
    : severity === "medium" ? "bg-highlight" : "bg-ink-300";
  return <span aria-hidden className={`mt-[7px] h-[7px] w-[7px] shrink-0 ${colour}`} />;
}

export default function AnalysisPage() {
  const { id } = useParams<{ id: string }>();
  const project = useApi(() => api.getProject(id), [id], { pollMs: 5000 });
  const active = isProjectActive(project.data?.status);
  const analysis = useApi(() => api.getAnalysis(id), [id], { pollMs: active ? 2500 : 20000 });
  const activity = useApi(() => api.getActivity(id), [id], { pollMs: active ? 3000 : 20000 });

  const datasetId = project.data?.dataset?.id;
  const detail = useApi(
    () => (datasetId ? api.getProfile(datasetId) : Promise.resolve(null as never)),
    [datasetId], { immediate: !!datasetId },
  );

  const analyst = activity.data?.agents.find((a) => a.agent === "dataset_analyst");
  const classifier = activity.data?.agents.find((a) => a.agent === "task_classifier");
  const profile = detail.data?.profile;

  if (!project.data?.dataset) {
    return <EmptyState title="No dataset" description="Upload a CSV at stage 1 · Data before running the analysis." />;
  }

  const canStart = project.data.dataset.profiling_status === "profiled" && !active;
  const runs = project.data.agent_run_count ?? 0;
  const start = async (force: boolean) => { await api.startAnalysis(id, force); analysis.refresh(); project.refresh(); };
  const target = profile?.target ?? project.data.dataset.target_column;

  return (
    <div className="flex flex-wrap items-start gap-12">
      <div className="min-w-0 flex-[999_1_560px] space-y-9">
        <section className="space-y-3.5">
          <div className="kicker">{sectionKicker("analysis")}</div>
          <h2 className="font-serif text-[30px] font-semibold leading-tight tracking-[-0.015em] text-ink-900">
            {profile ? <>Predicting <span className="font-mono text-[26px]">{target ?? "—"}</span> is {taskLabel(profile.task).toLowerCase()}</>
              : "Working out what to predict"}
          </h2>
          <p className="max-w-[640px] text-[16px] leading-relaxed text-ink-700">
            {profile ? profile.task_reason : classifier?.summary || analysis.data?.status_detail || "The analysis has not started yet."}
          </p>

          {profile && (
            <dl className="mt-2 flex flex-wrap border-y border-line-soft">
              <StatCell first label="How sure" value={percent(profile.task_confidence, 0)} />
              <StatCell label="Usable columns" value={count(profile.usable_feature_count)} />
              <StatCell label="Rows per column" value={metric(profile.samples_per_feature, 1)}
                        flag={profile.samples_per_feature < 10 ? "fewer than 10" : undefined} />
              <StatCell label="Agents done"
                        value={`${analysis.data?.agents_completed.length ?? 0}`}
                        of={`of ${analysis.data?.agents_expected.length ?? 7}`} />
            </dl>
          )}

          {(canStart || active) && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              {canStart && (
                <>
                  <Button onClick={() => start(false)}>{runs > 0 ? "Run again" : "Start analysis"}</Button>
                  {runs > 0 && <Button variant="secondary" onClick={() => start(true)}>Reset and re-run</Button>}
                </>
              )}
              {active && (
                <div className="w-full max-w-[420px]">
                  <p className="text-[13px] text-ink-700">{analysis.data?.status_detail || "Working…"}</p>
                  <ProgressBar className="mt-2" value={analysis.data?.progress ?? 0} />
                </div>
              )}
            </div>
          )}
        </section>

        <section className="space-y-3">
          <h3 className="font-serif text-[19px] font-semibold text-ink-900">What the Dataset Analyst noticed</h3>
          {!analyst?.detail && (
            <p className="text-[15px] text-ink-600">{analyst?.summary || "The Dataset Analyst has not run yet."}</p>
          )}
          {analyst?.detail && (
            <>
              {analyst.summary && <p className="max-w-[640px] text-[15px] leading-relaxed text-ink-700">{analyst.summary}</p>}
              <ul className="border-t border-line-soft">
                {analyst.detail.findings.slice(0, 8).map((finding, index) => (
                  <li key={index} className="flex gap-3 border-b border-line-soft py-3">
                    <SeverityMark severity={finding.severity} />
                    <div className="min-w-0">
                      <div className="text-[15px] font-semibold text-ink-900">
                        {finding.title}<span className="sr-only"> ({finding.severity} severity)</span>
                      </div>
                      <p className="mt-0.5 text-[15px] leading-relaxed text-ink-700">{finding.detail}</p>
                    </div>
                  </li>
                ))}
              </ul>
              {analyst.detail.rationale.length > 0 && (
                <Disclosure summary="How the analyst got there">
                  <div className="space-y-2.5">
                    {analyst.detail.rationale.map((line, index) => (
                      <p key={index} className="text-[15px] leading-relaxed text-ink-800">{line}</p>
                    ))}
                  </div>
                </Disclosure>
              )}
            </>
          )}
        </section>

        {profile && (
          <Figure number={1} title="Which columns move with the target"
                  caption="Pearson r, correlation ratio (η) or Cramér's V, chosen by each column's type. Top ten columns.">
            {profile.target_relationships.length > 0
              ? <FeatureAssociationChart relationships={profile.target_relationships} />
              : <p className="py-6 text-center text-[13px] text-ink-500">No measurable associations were found.</p>}
          </Figure>
        )}

        {profile && profile.strong_feature_pairs.length > 0 && (
          <section className="space-y-3">
            <h3 className="font-serif text-[19px] font-semibold text-ink-900">Columns that move together</h3>
            <p className="max-w-[640px] text-[14px] leading-relaxed text-ink-600">
              Pairs with |r| ≥ 0.85. Linear models get unstable here; tree models are not affected.
            </p>
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full min-w-[420px] border-collapse text-[14px]">
                <thead>
                  <tr className="text-left text-[13px] text-ink-500">
                    <th className="border-b border-ink-800 py-2 pr-3 font-medium">Column A</th>
                    <th className="border-b border-ink-800 px-3 py-2 font-medium">Column B</th>
                    <th className="border-b border-ink-800 py-2 pl-3 text-right font-medium">Pearson r</th>
                  </tr>
                </thead>
                <tbody>
                  {profile.strong_feature_pairs.map((pair, index) => (
                    <tr key={index}>
                      <td className="border-b border-line-soft py-2.5 pr-3 font-mono text-[13px]">{pair.a}</td>
                      <td className="border-b border-line-soft px-3 py-2.5 font-mono text-[13px]">{pair.b}</td>
                      <td className="border-b border-line-soft py-2.5 pl-3 text-right font-mono text-[13px]">{pair.correlation.toFixed(3)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      <aside aria-label="Task details" className="min-w-0 flex-[1_1_300px] space-y-7">
        <section className="space-y-2.5">
          <h3 className="font-serif text-[17px] font-semibold text-ink-900">Why this task</h3>
          {!classifier?.detail && !profile && <LoadingBlock lines={3} />}
          {classifier?.detail && classifier.detail.rationale.length > 0 ? (
            <ol className="space-y-2">
              {classifier.detail.rationale.map((line, index) => (
                <li key={index} className="flex gap-2.5 text-[14px] leading-relaxed text-ink-700">
                  <span className="font-mono text-[12px] text-ink-500">{index + 1}</span>{line}
                </li>
              ))}
            </ol>
          ) : (
            <p className="text-[14px] text-ink-600">{classifier?.summary || "The Task Classifier has not run yet."}</p>
          )}
        </section>

        {profile && (
          <section className="space-y-2 border-t border-line-soft pt-5">
            <h3 className="font-mono text-[12px] uppercase tracking-[0.04em] text-ink-500">Left out or flagged</h3>
            <dl className="space-y-2 text-[14px]">
              <Row label="Identifiers" value={profile.id_like_features.join(", ") || "none"} />
              <Row label="Never change" value={profile.constant_features.join(", ") || "none"} />
              <Row label="Too many categories" value={profile.high_cardinality_features.join(", ") || "none"} />
              <Row label="Columns with gaps" value={String(profile.columns_with_missing)} />
            </dl>
          </section>
        )}

        {profile && profile.leakage_risks.length > 0 && (
          <section className="space-y-4 border-t border-line-soft pt-5">
            <h3 className="font-mono text-[12px] uppercase tracking-[0.04em] text-accent-ink">Possible leakage</h3>
            {profile.leakage_risks.map((risk, index) => (
              <div key={index} className="flex gap-2.5">
                <SeverityMark severity={risk.severity} />
                <p className="text-[14px] leading-relaxed text-ink-800">
                  <code className="mr-1 font-mono text-[13px] text-ink-900">{risk.feature}</code>
                  {risk.reason}<span className="sr-only"> ({risk.severity} severity)</span>
                </p>
              </div>
            ))}
          </section>
        )}

        <Link href={`/projects/${id}/agents#agent-algorithm_selector`}
              className="block border-t border-line-soft pt-5 text-[15px] text-accent-ink underline underline-offset-2 hover:text-ink-900">
          Next: 3 · Candidates
        </Link>
      </aside>
    </div>
  );
}

function StatCell({ label, value, of, flag, first = false }: {
  label: string; value: string; of?: string; flag?: string; first?: boolean;
}) {
  return (
    <div className={`flex flex-[1_1_130px] flex-col gap-0.5 py-3.5 ${first ? "pr-5" : "border-l border-line-soft px-5"}`}>
      <dt className="text-[13px] text-ink-500">{label}</dt>
      <dd className="font-mono text-[24px] text-ink-900">
        {value}{of && <span className="text-[14px] text-ink-500"> {of}</span>}
      </dd>
      {flag && <dd className="text-[12px] text-ink-900"><span className="mark">{flag}</span></dd>}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="shrink-0 text-ink-600">{label}</dt>
      <dd className="truncate text-right font-mono text-[13px] text-ink-800" title={value}>{value}</dd>
    </div>
  );
}
