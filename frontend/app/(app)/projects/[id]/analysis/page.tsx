"use client";

import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { isProjectActive, useApi } from "@/lib/hooks";
import {
  Button, Card, Disclosure, EmptyState, Figure, Label, LoadingBlock, NoteMarker, Pill, ProgressBar, SectionHeader,
  Stat, StatGroup, Table, TableCaption, Td, Th, severityTone,
} from "@/components/ui";
import { sectionKicker } from "@/components/projectSections";
import { FeatureAssociationChart } from "@/components/charts";
import { count, metric, percent, taskLabel, titleCase } from "@/lib/format";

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
    return <EmptyState title="No dataset" description="Upload a CSV on the Dataset tab before running the analysis." />;
  }

  const canStart = project.data.dataset.profiling_status === "profiled" && !active;
  let highIndex = 0;

  return (
    <div className="space-y-6">
      <div className="kicker">{sectionKicker("analysis")}</div>
      <Card>
        <SectionHeader
          title="Analysis status"
          description={analysis.data?.status_detail || "Not started."}
          action={canStart ? (
            <div className="flex gap-2">
              <Button size="sm" onClick={async () => { await api.startAnalysis(id, false); analysis.refresh(); project.refresh(); }}>
                {(project.data.agent_run_count ?? 0) > 0 ? "Run again" : "Start analysis"}
              </Button>
              {(project.data.agent_run_count ?? 0) > 0 && (
                <Button size="sm" variant="secondary"
                        onClick={async () => { await api.startAnalysis(id, true); analysis.refresh(); project.refresh(); }}>
                  Reset and re-run
                </Button>
              )}
            </div>
          ) : undefined}
        />
        <StatGroup>
          <Stat label="Stage" value={<span className="font-sans text-lg font-semibold">{titleCase(analysis.data?.status ?? "—")}</span>} />
          <Stat label="Iteration" value={analysis.data?.iteration ?? 0} />
          <Stat label="Agents complete"
                value={`${analysis.data?.agents_completed.length ?? 0}/${analysis.data?.agents_expected.length ?? 7}`} />
          <Stat label="Detected task" value={<span className="font-serif text-lg font-semibold">{taskLabel(analysis.data?.detected_task)}</span>}
                sub={analysis.data?.task_confidence != null ? <span className="font-mono">{percent(analysis.data.task_confidence, 0)} confidence</span> : undefined} />
        </StatGroup>
        {active && <ProgressBar className="mt-4" value={analysis.data?.progress ?? 0} />}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <SectionHeader title="Dataset Analyst findings"
                         description={analyst?.summary || "The Dataset Analyst has not run yet."} />
          {!analyst?.detail && <LoadingBlock lines={3} />}
          {analyst?.detail && (
            <>
              <div className="border-t border-line-soft">
                {analyst.detail.findings.slice(0, 8).map((finding, index) => (
                  <div key={index} className="flex gap-2.5 border-b border-line-soft py-2.5 last:border-b-0">
                    {finding.severity === "high" && <NoteMarker n={++highIndex} tone="red" />}
                    <Pill tone={severityTone(finding.severity)} className="mt-0.5 shrink-0">
                      {finding.severity}
                    </Pill>
                    <div className="min-w-0">
                      <div className="text-[14px] font-semibold text-ink-900">{finding.title}</div>
                      <p className="mt-0.5 font-serif text-[15px] leading-relaxed text-ink-700">{finding.detail}</p>
                    </div>
                  </div>
                ))}
              </div>
              {analyst.detail.rationale.length > 0 && (
                <Disclosure summary="Analyst reasoning" className="border-t border-t-ink-800 mt-2">
                  <div className="space-y-2.5">
                    {analyst.detail.rationale.map((line, index) => (
                      <p key={index} className="font-serif text-[15px] leading-relaxed text-ink-800">{line}</p>
                    ))}
                  </div>
                </Disclosure>
              )}
            </>
          )}
        </Card>

        <Card>
          <SectionHeader title="Task identification"
                         description={classifier?.summary || "The Task Classifier has not run yet."} />
          {profile && (
            <>
              <div className="rule-top rule-bottom py-4">
                <Label>Detected task</Label>
                <div className="mt-1 font-serif text-[26px] font-semibold leading-tight text-ink-900">
                  {taskLabel(profile.task)}
                </div>
                <div className="mt-3 flex items-baseline gap-2">
                  <Label>Confidence</Label>
                  <span className="mark text-[17px] font-bold">{percent(profile.task_confidence, 0)}</span>
                </div>
                <p className="mt-3 border-t border-line-soft pt-2.5 font-serif text-[15px] leading-relaxed text-ink-700">
                  <span className="font-sans text-[13px] font-semibold text-ink-900">Reason: </span>{profile.task_reason}
                </p>
              </div>
              {classifier?.detail && classifier.detail.rationale.length > 0 && (
                <Disclosure summary="Classifier reasoning" className="mt-2">
                <ol className="space-y-1.5">
                  {classifier.detail.rationale.map((line, index) => (
                    <li key={index} className="flex gap-2 text-[13px] leading-relaxed text-ink-700">
                      <span className="font-mono text-[12px] text-ink-500">{index + 1}.</span>{line}
                    </li>
                  ))}
                </ol>
                </Disclosure>
              )}
            </>
          )}
          {!profile && <LoadingBlock lines={3} />}
        </Card>
      </div>

      {profile && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <SectionHeader title="Structure and dimensionality" level={3} />
            <StatGroup className="grid-cols-2">
              <Stat label="Usable features" value={count(profile.usable_feature_count)} />
              <Stat label="Rows per feature" value={metric(profile.samples_per_feature, 1)}
                    sub={profile.samples_per_feature < 10 ? <span className="bg-highlight px-1 text-ink-900">fewer than 10</span> : undefined} />
            </StatGroup>
            <dl className="mt-4 space-y-2 border-t border-line-soft pt-3 text-[13px]">
              <Row label="Excluded as identifiers" value={profile.id_like_features.join(", ") || "none"} />
              <Row label="Constant / near-constant" value={profile.constant_features.join(", ") || "none"} />
              <Row label="High-cardinality categoricals" value={profile.high_cardinality_features.join(", ") || "none"} />
              <Row label="Columns with missing values" value={String(profile.columns_with_missing)} />
            </dl>
          </Card>

          <Figure number={1} title="Strongest measured associations"
                  caption="What the target actually correlates with, by the statistic appropriate to each variable type (Pearson r, η or Cramér's V). Top ten features.">
            {profile.target_relationships.length > 0
              ? <FeatureAssociationChart relationships={profile.target_relationships} />
              : <p className="py-6 text-center text-[13px] text-ink-500">No measurable associations were found.</p>}
          </Figure>

          {profile.leakage_risks.length > 0 && (
            <Card className="lg:col-span-2">
              <SectionHeader title="Potential leakage"
                             description="Features so strongly tied to the target that they may encode the answer." />
              <ul className="border-y-2 border-ink-800">
                {profile.leakage_risks.map((risk, index) => (
                  <li key={index} className="flex gap-3 border-b border-line-soft py-3 last:border-b-0">
                    <Pill tone={severityTone(risk.severity)} className="mt-0.5 shrink-0">{risk.severity}</Pill>
                    <div>
                      <span className="font-mono text-[12.5px] font-bold text-ink-900">{risk.feature}</span>
                      <p className="mt-0.5 font-serif text-[15px] leading-relaxed text-ink-700">{risk.reason}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {profile.strong_feature_pairs.length > 0 && (
            <Card className="lg:col-span-2">
              <SectionHeader title="Collinear feature pairs" level={3} />
              <TableCaption number={1}>Feature pairs with |r| ≥ 0.85. Linear-model coefficients become unstable here; tree ensembles are unaffected.</TableCaption>
              <Table>
                <thead><tr><Th>Feature A</Th><Th>Feature B</Th><Th align="right">Pearson r</Th></tr></thead>
                <tbody>
                  {profile.strong_feature_pairs.map((pair, index) => (
                    <tr key={index}>
                      <Td><span className="font-mono text-[12.5px]">{pair.a}</span></Td>
                      <Td><span className="font-mono text-[12.5px]">{pair.b}</span></Td>
                      <Td align="right" mono>{pair.correlation.toFixed(3)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="shrink-0 text-ink-600">{label}</dt>
      <dd className="truncate text-right font-mono text-[12.5px] text-ink-800">{value}</dd>
    </div>
  );
}
