"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/api";
import { isProjectActive, useApi } from "@/lib/hooks";
import type { AgentActivityEntry } from "@/lib/types";
import {
  Button, Card, Label, LoadingBlock, Pill, ProgressBar, SectionHeader, Table, Td, Th,
  severityTone, statusTone,
} from "@/components/ui";
import { sectionKicker } from "@/components/projectSections";
import { seconds, timeOfDay, titleCase } from "@/lib/format";

export default function AgentsPage() {
  const { id } = useParams<{ id: string }>();
  const project = useApi(() => api.getProject(id), [id], { pollMs: 5000 });
  const active = isProjectActive(project.data?.status);
  const activity = useApi(() => api.getActivity(id), [id], { pollMs: active ? 2000 : 20000 });
  const [expanded, setExpanded] = useState<string | null>(null);

  const canStart = project.data?.dataset?.profiling_status === "profiled" && !active;

  return (
    <div className="space-y-6">
      <div className="kicker">{sectionKicker("agents")}</div>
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

        {/* Numbered steps joined by a 1px ink rule. */}
        <ol className="relative mt-2">
          {activity.data?.agents.map((agent, index, all) => (
            <AgentRow key={agent.agent} agent={agent} step={index + 1} last={index === all.length - 1}
                      open={expanded === agent.agent}
                      onToggle={() => setExpanded(expanded === agent.agent ? null : agent.agent)} />
          ))}
        </ol>
      </Card>

      <Card>
        <SectionHeader title="Tool layer" level={3}
                       description="Agents act only through named, recorded tools — an MCP-compatible surface, so the same tools can be served over MCP without changing the handlers." />
        <ToolCatalog />
      </Card>
    </div>
  );
}

function StepMarker({ status }: { status: AgentActivityEntry["status"] }) {
  if (status === "running") {
    return <span className="block h-2.5 w-2.5 animate-pulse-soft rounded-full bg-accent" aria-hidden />;
  }
  if (status === "complete") return <span className="block h-2.5 w-2.5 bg-ink-800" aria-hidden />;
  if (status === "failed") return <span className="block h-2.5 w-2.5 bg-accent" aria-hidden />;
  return <span className="block h-2.5 w-2.5 border border-ink-400 bg-elevated" aria-hidden />;
}

function AgentRow({
  agent, step, last, open, onToggle,
}: { agent: AgentActivityEntry; step: number; last: boolean; open: boolean; onToggle: () => void }) {
  const hasDetail = !!agent.detail;
  const detailId = `agent-detail-${agent.agent}`;

  return (
    <li className="relative grid grid-cols-[44px_1fr] gap-x-3">
      {/* connector */}
      {!last && <span aria-hidden className="absolute bottom-0 left-[21px] top-8 w-px bg-ink-800" />}
      <div className="relative z-10 flex flex-col items-center pt-3">
        <span className="font-mono text-[13px] font-bold text-ink-900">{String(step).padStart(2, "0")}</span>
        <span className="mt-1.5 bg-elevated p-0.5"><StepMarker status={agent.status} /></span>
      </div>

      <div className={`min-w-0 py-3 ${last ? "" : "border-b border-line-soft"}`}>
        <button onClick={onToggle} disabled={!hasDetail} aria-expanded={hasDetail ? open : undefined}
                aria-controls={hasDetail ? detailId : undefined}
                className="flex w-full items-start gap-3 rounded-sm text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-800 disabled:cursor-default">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[15px] font-semibold text-ink-900">{agent.name}</span>
              {agent.status === "running" && <Pill tone="accent">running</Pill>}
              {agent.status === "failed" && <Pill tone="critical">failed</Pill>}
              {agent.status === "skipped" && <Pill>skipped</Pill>}
              {agent.run_count > 1 && <Pill>{agent.run_count} runs</Pill>}
              {agent.reasoning_source === "llm_augmented" && <Pill tone="positive">LLM-augmented</Pill>}
              {agent.reasoning_source === "deterministic" && agent.status === "complete" && (
                <Pill>Deterministic</Pill>
              )}
            </div>
            <p className="mt-1 text-[14px] leading-relaxed text-ink-700">
              {agent.status === "pending" ? "Waiting" : agent.summary || agent.current_task}
            </p>
            {agent.error && <p className="mt-1 text-[13px] text-accent-ink">{agent.error}</p>}
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-ink-500">
              <span className="font-sans text-[12px]">{agent.role}</span>
              {agent.finished_at && <span>{timeOfDay(agent.finished_at)}</span>}
              {agent.duration_ms != null && <span>{seconds(agent.duration_ms / 1000)}</span>}
              {agent.iteration != null && <span>iteration {agent.iteration}</span>}
            </div>
          </div>

          {hasDetail && (
            <span className="mt-1 shrink-0 text-[13px] text-ink-700 underline underline-offset-2">{open ? "Hide" : "Inspect"}</span>
          )}
        </button>

        {open && agent.detail && <div id={detailId}><AgentDetail agent={agent} /></div>}
      </div>
    </li>
  );
}

function AgentDetail({ agent }: { agent: AgentActivityEntry }) {
  const detail = agent.detail!;
  return (
    <div className="mt-3.5 animate-slide-in space-y-4 rounded-sm border border-line bg-elevated p-4">
      {/* Only concise decision rationale, evidence and findings are exposed -
          never the model's private chain of thought. */}
      {detail.rationale.length > 0 && (
        <section>
          <h4><Label>Decision rationale</Label></h4>
          <ol className="mt-1.5 space-y-1.5">
            {detail.rationale.map((line, index) => (
              <li key={index} className="flex gap-2 font-serif text-[15px] leading-relaxed text-ink-800">
                <span className="font-mono text-[12px] leading-[1.9] text-ink-500">{index + 1}.</span>{line}
              </li>
            ))}
          </ol>
        </section>
      )}

      {detail.evidence.length > 0 && (
        <section>
          <h4><Label>Evidence</Label></h4>
          <div className="mt-1.5 border-y border-ink-800 font-mono text-[12px]">
            {detail.evidence.slice(0, 12).map((item, index) => (
              <div key={index}
                   className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 border-b border-line-soft py-1.5 last:border-b-0">
                <span className="text-ink-600">{item.metric}</span>
                <span className="font-bold text-ink-900">{String(item.value)}</span>
                <span className="text-ink-500">{item.source}</span>
                {item.note && <span className="w-full font-sans text-xs leading-relaxed text-ink-600">{item.note}</span>}
              </div>
            ))}
          </div>
        </section>
      )}

      {detail.findings.length > 0 && (
        <section>
          <h4><Label>Findings</Label></h4>
          <div className="mt-1.5 border-y border-ink-800">
            {detail.findings.map((finding, index) => (
              <div key={index} className="border-b border-line-soft py-2.5 last:border-b-0">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <span className="text-[14px] font-semibold text-ink-900">{finding.title}</span>
                  <div className="flex shrink-0 gap-1.5">
                    {finding.blocking && <Pill tone="critical">blocking</Pill>}
                    <Pill tone={severityTone(finding.severity)}>{finding.severity}</Pill>
                  </div>
                </div>
                <p className="mt-1 font-serif text-[15px] leading-relaxed text-ink-700">{finding.detail}</p>
                {finding.evidence && (
                  <p className="mt-1.5 text-[13px] leading-relaxed text-ink-600">
                    <span className="font-semibold text-ink-800">Evidence: </span>{finding.evidence}
                  </p>
                )}
                {finding.recommendation && (
                  <p className="mt-1 text-[13px] leading-relaxed text-ink-600">
                    <span className="font-semibold text-ink-800">Recommendation: </span>{finding.recommendation}
                  </p>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {detail.tool_calls.length > 0 && (
        <section>
          <h4><Label>Tool calls</Label></h4>
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {detail.tool_calls.map((call, index) => (
              <span key={index}
                    className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 font-mono text-[11px] ${
                      call.status === "ok" ? "border-line bg-elevated text-ink-700"
                        : "border-accent text-accent-ink"}`}
                    title={call.error || call.summary}>
                {call.tool}
                <span className="text-ink-500">{call.duration_ms}ms</span>
              </span>
            ))}
          </div>
        </section>
      )}

      {agent.history.length > 1 && (
        <section>
          <h4><Label>Run history</Label></h4>
          <div className="mt-1.5 space-y-1">
            {agent.history.map((run, index) => (
              <div key={index} className="flex items-baseline gap-2 text-xs">
                <span className="tabular text-ink-500">iteration {run.iteration}</span>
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
    <Table>
      <thead><tr><Th>Category</Th><Th>Tool</Th><Th>Description</Th></tr></thead>
      <tbody>
        {Object.entries(data.categories).flatMap(([category, tools]) =>
          tools.map((tool, index) => (
            <tr key={tool.name}>
              <Td className="whitespace-nowrap text-ink-600">{index === 0 ? titleCase(category) : ""}</Td>
              <Td><span className="font-mono text-[12px] text-ink-900">{tool.name}</span></Td>
              <Td className="text-[13px] text-ink-700">{tool.description}</Td>
            </tr>
          )))}
      </tbody>
    </Table>
  );
}
