"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { isProjectActive, useApi } from "@/lib/hooks";
import type { AgentActivityEntry } from "@/lib/types";
import {
  Button, Card, LoadingBlock, Pill, ProgressBar, SectionHeader, StatusDot,
  severityTone, statusTone,
} from "@/components/ui";
import { seconds, timeOfDay, titleCase } from "@/lib/format";

const STATUS_GLYPH: Record<string, string> = {
  complete: "✓", running: "●", failed: "✕", skipped: "–", pending: "○",
};

export default function AgentsPage() {
  const { id } = useParams<{ id: string }>();
  const project = useApi(() => api.getProject(id), [id], { pollMs: 5000 });
  const active = isProjectActive(project.data?.status);
  const activity = useApi(() => api.getActivity(id), [id], { pollMs: active ? 2000 : 20000 });
  const [expanded, setExpanded] = useState<string | null>(null);

  const canStart = project.data?.dataset?.profiling_status === "profiled" && !active;

  return (
    <div className="space-y-5">
      <Card>
        <SectionHeader
          title="Agent Activity"
          description={activity.data?.status_detail || "The autonomous process, step by step. Nothing here is hidden behind a spinner."}
          action={canStart ? (
            <Button size="sm" onClick={async () => { await api.startAnalysis(id, (project.data?.agent_run_count ?? 0) > 0); activity.refresh(); project.refresh(); }}>
              {(project.data?.agent_run_count ?? 0) > 0 ? "Re-run pipeline" : "Start pipeline"}
            </Button>
          ) : undefined}
        />
        {activity.data?.running && (
          <div className="mb-4">
            <ProgressBar value={0} indeterminate />
          </div>
        )}
        {!activity.data && <LoadingBlock lines={6} />}

        <div className="divide-y divide-line">
          {activity.data?.agents.map((agent) => (
            <AgentRow key={agent.agent} agent={agent}
                      open={expanded === agent.agent}
                      onToggle={() => setExpanded(expanded === agent.agent ? null : agent.agent)} />
          ))}
        </div>
      </Card>

      <Card>
        <SectionHeader title="Tool layer" level={3}
                       description="Agents act only through named, recorded tools — an MCP-compatible surface, so the same tools can be served over MCP without changing the handlers." />
        <ToolCatalog />
      </Card>
    </div>
  );
}

function AgentRow({
  agent, open, onToggle,
}: { agent: AgentActivityEntry; open: boolean; onToggle: () => void }) {
  const tone = statusTone(agent.status);
  const hasDetail = !!agent.detail;

  return (
    <div className="py-3.5">
      <button onClick={onToggle} disabled={!hasDetail}
              className="flex w-full items-start gap-3 text-left disabled:cursor-default">
        <span className={`mt-0.5 w-4 shrink-0 text-center font-mono text-sm ${
          tone === "positive" ? "text-positive" : tone === "critical" ? "text-critical"
            : tone === "accent" ? "text-accent" : "text-ink-300"}`}>
          {STATUS_GLYPH[agent.status] ?? "○"}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[13.5px] font-semibold text-ink-900">{agent.name}</span>
            {agent.status === "running" && <StatusDot tone="accent" pulse />}
            {agent.run_count > 1 && <Pill>{agent.run_count} runs</Pill>}
            {agent.reasoning_source === "llm_augmented" && <Pill tone="accent">LLM-augmented</Pill>}
            {agent.reasoning_source === "deterministic" && agent.status === "complete" && (
              <Pill>Deterministic</Pill>
            )}
          </div>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-600">
            {agent.status === "pending" ? "Waiting" : agent.summary || agent.current_task}
          </p>
          {agent.error && <p className="mt-1 text-xs text-critical">{agent.error}</p>}
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-ink-400">
            <span>{agent.role}</span>
            {agent.finished_at && <span className="tabular">{timeOfDay(agent.finished_at)}</span>}
            {agent.duration_ms != null && <span className="tabular">{seconds(agent.duration_ms / 1000)}</span>}
            {agent.iteration != null && <span>iteration {agent.iteration}</span>}
          </div>
        </div>

        {hasDetail && (
          <span className="mt-1 shrink-0 text-xs text-ink-400">{open ? "Hide" : "Inspect"}</span>
        )}
      </button>

      {open && agent.detail && <AgentDetail agent={agent} />}
    </div>
  );
}

function AgentDetail({ agent }: { agent: AgentActivityEntry }) {
  const detail = agent.detail!;
  return (
    <div className="mt-3.5 ml-7 animate-slide-in space-y-4 rounded-lg border border-line bg-sunken p-4">
      {/* Only concise decision rationale, evidence and findings are exposed -
          never the model's private chain of thought. */}
      {detail.rationale.length > 0 && (
        <section>
          <h4 className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">Decision rationale</h4>
          <ul className="mt-1.5 space-y-1.5">
            {detail.rationale.map((line, index) => (
              <li key={index} className="text-[13px] leading-relaxed text-ink-700">{line}</li>
            ))}
          </ul>
        </section>
      )}

      {detail.evidence.length > 0 && (
        <section>
          <h4 className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">Evidence</h4>
          <div className="mt-1.5 overflow-hidden rounded border border-line">
            {detail.evidence.slice(0, 12).map((item, index) => (
              <div key={index}
                   className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-line bg-elevated px-3 py-1.5 last:border-b-0">
                <span className="font-mono text-[12px] text-ink-600">{item.metric}</span>
                <span className="tabular text-[12.5px] font-medium text-ink-900">{String(item.value)}</span>
                <span className="text-2xs text-ink-400">{item.source}</span>
                {item.note && <span className="w-full text-2xs leading-relaxed text-ink-500">{item.note}</span>}
              </div>
            ))}
          </div>
        </section>
      )}

      {detail.findings.length > 0 && (
        <section>
          <h4 className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">Findings</h4>
          <div className="mt-1.5 space-y-2">
            {detail.findings.map((finding, index) => (
              <div key={index} className="rounded border border-line bg-elevated p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <span className="text-[13px] font-medium text-ink-900">{finding.title}</span>
                  <div className="flex shrink-0 gap-1.5">
                    {finding.blocking && <Pill tone="critical">blocking</Pill>}
                    <Pill tone={severityTone(finding.severity)}>{finding.severity}</Pill>
                  </div>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-ink-600">{finding.detail}</p>
                {finding.evidence && (
                  <p className="mt-1.5 text-xs leading-relaxed text-ink-500">
                    <span className="font-medium text-ink-600">Evidence: </span>{finding.evidence}
                  </p>
                )}
                {finding.recommendation && (
                  <p className="mt-1 text-xs leading-relaxed text-ink-500">
                    <span className="font-medium text-ink-600">Recommendation: </span>{finding.recommendation}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {detail.tool_calls.length > 0 && (
        <section>
          <h4 className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">Tool calls</h4>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {detail.tool_calls.map((call, index) => (
              <span key={index}
                    className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[11px] ${
                      call.status === "ok" ? "border-line bg-elevated text-ink-600"
                        : "border-[color-mix(in_srgb,var(--critical)_30%,var(--line))] text-critical"}`}
                    title={call.error || call.summary}>
                {call.tool}
                <span className="tabular text-ink-400">{call.duration_ms}ms</span>
              </span>
            ))}
          </div>
        </section>
      )}

      {agent.history.length > 1 && (
        <section>
          <h4 className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">Run history</h4>
          <div className="mt-1.5 space-y-1">
            {agent.history.map((run, index) => (
              <div key={index} className="flex items-baseline gap-2 text-xs">
                <span className="tabular text-ink-400">iteration {run.iteration}</span>
                <Pill tone={statusTone(run.status)}>{run.status}</Pill>
                <span className="truncate text-ink-600">{run.summary}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function ToolCatalog() {
  const { data } = useApi(() => api.getTools(), []);
  if (!data) return <LoadingBlock lines={3} />;
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Object.entries(data.categories).map(([category, tools]) => (
        <div key={category}>
          <div className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">
            {titleCase(category)} tools
          </div>
          <ul className="mt-2 space-y-1.5">
            {tools.map((tool) => (
              <li key={tool.name} title={tool.description}
                  className="rounded border border-line bg-sunken px-2 py-1 font-mono text-[11.5px] text-ink-700">
                {tool.name}
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}
