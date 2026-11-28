"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { isProjectActive, useApi } from "@/lib/hooks";
import {
  Button, Card, EmptyState, Label, LoadingBlock, Pill, SectionHeader, Stat, StatGroup, Table, Td, Th, buttonClass, statusTone,
} from "@/components/ui";
import { sectionKicker } from "@/components/projectSections";
import { CountUp } from "@/components/motion";
import { count, percent, relativeTime, taskLabel, titleCase } from "@/lib/format";
import { Timeline } from "@/components/Timeline";

export default function ProjectOverviewPage() {
  const { id } = useParams<{ id: string }>();
  const { data: project, refresh } = useApi(() => api.getProject(id), [id], { pollMs: 5000 });
  const active = isProjectActive(project?.status);
  const history = useApi(() => api.getHistory(id), [id], { pollMs: active ? 4000 : 30000 });
  const activity = useApi(() => api.getActivity(id), [id], { pollMs: active ? 3000 : 30000 });

  const summary = project?.dataset?.summary;
  const canStart = project?.dataset?.profiling_status === "profiled" && !active;

  async function start(force: boolean) {
    await api.startAnalysis(id, force);
    await Promise.all([refresh(), activity.refresh()]);
  }

  return (
    <div className="space-y-6">
    <div className="kicker">{sectionKicker("")}</div>
    <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
      <div className="space-y-6">
        <Card>
          <SectionHeader
            title="Dataset at a glance"
            description={project?.dataset ? undefined : "Upload a CSV to begin."}
            action={project?.dataset && (
              <Link href={`/projects/${id}/dataset`} className="text-[13px] font-medium text-ink-800 underline underline-offset-2 hover:text-accent-ink">
                Full profile →
              </Link>
            )}
          />
          {!project?.dataset ? (
            <EmptyState title="No dataset yet"
                        description="ALTAIR needs a CSV before any agent can run."
                        action={<Link href={`/projects/${id}/dataset`} className={buttonClass("primary", "sm")}>Upload dataset</Link>} />
          ) : !summary ? (
            <div className="space-y-3">
              <p className="text-[13px] text-ink-500">
                {project.dataset.profiling_status === "failed"
                  ? project.dataset.profiling_error
                  : "Profiling in progress…"}
              </p>
              <LoadingBlock lines={2} />
            </div>
          ) : (
            <>
              <StatGroup>
                <Stat label="Rows" value={count(summary.rows)} />
                <Stat label="Columns" value={count(summary.columns)} />
                <Stat label="Numerical" value={count(summary.numerical_features)} />
                <Stat label="Categorical" value={count(summary.categorical_features)} />
              </StatGroup>
              <StatGroup className="mt-5 grid-cols-2 border-t border-line-soft pt-4 sm:grid-cols-4">
                <Stat label="Missing values" value={percent(summary.missing_ratio, 1)}
                      sub={summary.missing_ratio > 0.15 ? <span className="bg-highlight px-1 text-ink-900">above 15%</span> : undefined} />
                <Stat label="Duplicate rows" value={count(summary.duplicate_rows)}
                      sub={summary.duplicate_rows > 0 ? <span className="bg-highlight px-1 text-ink-900">duplicates present</span> : undefined} />
                <div>
                  <Label>Target</Label>
                  <div className="mt-1.5 truncate font-mono text-[15px] font-bold text-ink-900">
                    {project.dataset.target_column ?? "—"}
                  </div>
                  <div className="mt-1 text-xs text-ink-500">
                    {project.dataset.target_source === "user" ? "Set by you" : "Inferred by ALTAIR"}
                  </div>
                </div>
                <div>
                  <Label>Detected task</Label>
                  <div className="mt-1.5 text-[15px] font-semibold text-ink-900">{taskLabel(summary.detected_task)}</div>
                  <div className="mt-1 font-mono text-xs text-ink-500">{percent(summary.task_confidence, 0)} confidence</div>
                </div>
              </StatGroup>
              {summary.task_reason && (
                <p className="mt-4 border-t border-line-soft pt-3 font-serif text-[15px] leading-relaxed text-ink-700">
                  <span className="font-sans text-[13px] font-semibold text-ink-900">Why: </span>{summary.task_reason}
                </p>
              )}
            </>
          )}
        </Card>

        <Card>
          <SectionHeader title="Decision history"
                         description="Every recommendation, challenge, experiment and revision, in order."
                         action={history.data && history.data.timeline.length > 0 && (
                           <Pill tone={history.data.reflections.some((r) => r.should_change) ? "caution" : "positive"}>
                             {history.data.iterations} iteration{history.data.iterations === 1 ? "" : "s"}
                           </Pill>
                         )} />
          {history.loading && <LoadingBlock lines={4} />}
          {history.data && history.data.timeline.length === 0 && (
            <EmptyState title="Nothing recorded yet"
                        description="The decision trail fills in as the agents work."
                        action={canStart ? <Button size="sm" onClick={() => start(false)}>Start analysis</Button> : undefined} />
          )}
          {history.data && history.data.timeline.length > 0 && <Timeline events={history.data.timeline} />}
        </Card>
      </div>

      <div className="space-y-5">
        <Card>
          <SectionHeader title="Recommendation" level={3} />
          {project?.recommendation ? (
            <>
              <Label>
                {project.recommendation.stage === "final" ? "Final" : "Provisional — experiments pending"}
              </Label>
              <div className="mt-1.5 font-serif text-[24px] font-semibold leading-tight text-ink-900">
                {project.recommendation.algorithm_name}
              </div>
              <div className="mt-1 font-mono text-[13px] text-ink-500">{project.recommendation.library}</div>
              <div className="mt-4 flex items-baseline gap-2">
                <span className="font-mono text-[32px] font-bold leading-none text-accent">
                  <CountUp value={project.recommendation.confidence} format={(v) => percent(v, 0)} />
                </span>
                <span className="font-mono text-[11px] uppercase tracking-[0.1em] text-ink-500">confidence</span>
              </div>
              <Link href={`/projects/${id}/recommendation`}
                    className="mt-4 inline-block text-[14px] font-medium text-ink-800 underline underline-offset-2 hover:text-accent-ink">
                Read the recommendation →
              </Link>
            </>
          ) : (
            <p className="py-2 text-[13px] leading-relaxed text-ink-500">
              No recommendation yet. It appears once the agents have generated and scored candidates.
            </p>
          )}
        </Card>

        <Card>
          <SectionHeader title="Agents" level={3}
                         action={<Link href={`/projects/${id}/agents`} className="text-[13px] font-medium text-ink-800 underline underline-offset-2 hover:text-accent-ink">Detail →</Link>} />
          {activity.data ? (
            <Table className="[&_table]:min-w-0">
              <thead><tr><Th>Agent</Th><Th align="right">Status</Th></tr></thead>
              <tbody>
                {activity.data.agents.map((agent) => (
                  <tr key={agent.agent}>
                    <Td className="truncate">{agent.name}</Td>
                    <Td align="right">
                      <Pill tone={statusTone(agent.status)}>{agent.status === "pending" ? "waiting" : agent.status}</Pill>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          ) : <LoadingBlock lines={4} />}
        </Card>

        <Card>
          <SectionHeader title="Run control" level={3} />
          <div className="space-y-3">
            <div className="flex items-center justify-between text-[13px]">
              <span className="text-ink-600">Experiments</span>
              <span className="tabular text-ink-900">{project?.experiment_count ?? 0}</span>
            </div>
            <div className="flex items-center justify-between text-[13px]">
              <span className="text-ink-600">Agent runs</span>
              <span className="tabular text-ink-900">{project?.agent_run_count ?? 0}</span>
            </div>
            <div className="flex items-center justify-between text-[13px]">
              <span className="text-ink-600">Last updated</span>
              <span className="tabular text-ink-900">{relativeTime(project?.updated_at)}</span>
            </div>
            <div className="border-t border-line-soft pt-3">
              {active ? (
                <p className="text-[13px] leading-relaxed text-ink-600">
                  {project?.status_detail || "Analysis running…"}
                </p>
              ) : canStart ? (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => start(false)}>
                    {(project?.agent_run_count ?? 0) > 0 ? "Run again" : "Start analysis"}
                  </Button>
                  {(project?.agent_run_count ?? 0) > 0 && (
                    <Button size="sm" variant="secondary" onClick={() => start(true)}>Reset and re-run</Button>
                  )}
                </div>
              ) : (
                <p className="text-[13px] leading-relaxed text-ink-600">
                  {project?.dataset ? "Waiting for dataset profiling to finish." : "Upload a dataset first."}
                </p>
              )}
            </div>
          </div>
        </Card>
      </div>
    </div>
    </div>
  );
}
