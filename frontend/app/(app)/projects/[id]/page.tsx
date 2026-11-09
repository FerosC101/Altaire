"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import { isProjectActive, useApi } from "@/lib/hooks";
import { Button, Card, EmptyState, LoadingBlock, Pill, SectionHeader, Stat, StatusDot, statusTone } from "@/components/ui";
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
    <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
      <div className="space-y-5">
        <Card>
          <SectionHeader
            title="Dataset at a glance"
            description={project?.dataset ? undefined : "Upload a CSV to begin."}
            action={project?.dataset && (
              <Link href={`/projects/${id}/dataset`} className="text-xs font-medium text-accent hover:underline">
                Full profile
              </Link>
            )}
          />
          {!project?.dataset ? (
            <EmptyState title="No dataset yet"
                        description="ALTAIR needs a CSV before any agent can run."
                        action={<Link href={`/projects/${id}/dataset`}><Button size="sm">Upload dataset</Button></Link>} />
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
              <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
                <Stat label="Rows" value={count(summary.rows)} />
                <Stat label="Columns" value={count(summary.columns)} />
                <Stat label="Numerical" value={count(summary.numerical_features)} />
                <Stat label="Categorical" value={count(summary.categorical_features)} />
              </div>
              <div className="mt-5 grid grid-cols-2 gap-5 border-t border-line pt-4 sm:grid-cols-4">
                <Stat label="Missing values" value={percent(summary.missing_ratio, 1)}
                      tone={summary.missing_ratio > 0.15 ? "caution" : "neutral"} />
                <Stat label="Duplicate rows" value={count(summary.duplicate_rows)}
                      tone={summary.duplicate_rows > 0 ? "caution" : "neutral"} />
                <div>
                  <div className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">Target</div>
                  <div className="mt-1.5 truncate font-mono text-[15px] font-semibold text-ink-900">
                    {project.dataset.target_column ?? "—"}
                  </div>
                  <div className="mt-1 text-xs text-ink-500">
                    {project.dataset.target_source === "user" ? "Set by you" : "Inferred by ALTAIR"}
                  </div>
                </div>
                <div>
                  <div className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">Detected task</div>
                  <div className="mt-1.5 text-[15px] font-semibold text-ink-900">{taskLabel(summary.detected_task)}</div>
                  <div className="mt-1 text-xs tabular text-ink-500">{percent(summary.task_confidence, 0)} confidence</div>
                </div>
              </div>
              {summary.task_reason && (
                <p className="mt-4 border-t border-line pt-3 text-xs leading-relaxed text-ink-500">
                  <span className="font-medium text-ink-600">Why: </span>{summary.task_reason}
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
              <div className="text-2xs font-semibold uppercase tracking-[0.08em] text-ink-400">
                {project.recommendation.stage === "final" ? "Final" : "Provisional — experiments pending"}
              </div>
              <div className="mt-1.5 text-2xl font-semibold tracking-tight text-ink-900">
                {project.recommendation.algorithm_name}
              </div>
              <div className="mt-1 text-[13px] text-ink-500">{project.recommendation.library}</div>
              <div className="mt-4 flex items-baseline gap-2">
                <span className="tabular text-3xl font-semibold text-accent">
                  {percent(project.recommendation.confidence, 0)}
                </span>
                <span className="text-xs text-ink-500">confidence</span>
              </div>
              <Link href={`/projects/${id}/recommendation`}
                    className="mt-4 inline-block text-xs font-medium text-accent hover:underline">
                See the evidence →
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
                         action={<Link href={`/projects/${id}/agents`} className="text-xs font-medium text-accent hover:underline">Detail</Link>} />
          <div className="space-y-2">
            {activity.data?.agents.map((agent) => (
              <div key={agent.agent} className="flex items-center gap-2.5">
                <StatusDot tone={statusTone(agent.status)} pulse={agent.status === "running"} />
                <span className="flex-1 truncate text-[13px] text-ink-700">{agent.name}</span>
                <span className="shrink-0 text-2xs uppercase tracking-[0.06em] text-ink-400">
                  {agent.status === "pending" ? "waiting" : agent.status}
                </span>
              </div>
            ))}
            {!activity.data && <LoadingBlock lines={4} />}
          </div>
        </Card>

        <Card>
          <SectionHeader title="Run control" level={3} />
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-ink-500">Experiments</span>
              <span className="tabular font-medium text-ink-800">{project?.experiment_count ?? 0}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-ink-500">Agent runs</span>
              <span className="tabular font-medium text-ink-800">{project?.agent_run_count ?? 0}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-ink-500">Last updated</span>
              <span className="font-medium text-ink-800">{relativeTime(project?.updated_at)}</span>
            </div>
            <div className="border-t border-line pt-3">
              {active ? (
                <p className="text-xs leading-relaxed text-ink-500">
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
                <p className="text-xs leading-relaxed text-ink-500">
                  {project?.dataset ? "Waiting for dataset profiling to finish." : "Upload a dataset first."}
                </p>
              )}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
