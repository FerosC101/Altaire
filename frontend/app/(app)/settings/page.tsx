"use client";

import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Card, ErrorState, LoadingBlock, Pill, SectionHeader, Table, Td, Th } from "@/components/ui";
import { count, titleCase } from "@/lib/format";

/**
 * Settings is read-only by design. Every value here comes from a server-side
 * environment variable; exposing an editor in the browser would mean shipping
 * secrets to the client, which ALTAIR never does.
 */
export default function SettingsPage() {
  const status = useApi(() => api.getStatus(), [], { pollMs: 30000 });
  const tools = useApi(() => api.getTools(), []);
  const algorithms = useApi(() => api.getAlgorithms(), []);

  if (status.loading) return <Card><LoadingBlock lines={5} /></Card>;
  if (status.error || !status.data) {
    return <ErrorState title="Cannot reach the API" message={status.error?.message ?? "Unknown error."}
                       remedy={status.error?.remedy} onRetry={status.refresh} />;
  }

  const data = status.data;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-ink-900">Settings</h1>
        <p className="mt-1 text-[13px] text-ink-500">
          Server configuration, read from environment variables. Secrets are never sent to the browser.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <SectionHeader title="LLM provider"
                         description="Provider-agnostic: ALTAIR speaks to whichever provider the environment names."
                         action={<Pill tone={data.llm.configured ? "accent" : "neutral"}>
                           {data.llm.configured ? "Configured" : "Not configured"}
                         </Pill>} />
          <dl className="space-y-2 text-[13px]">
            <Row label="Provider" value={data.llm.provider} />
            <Row label="Model" value={data.llm.model ?? "—"} />
            <Row label="Mode" value={titleCase(data.llm.mode)} />
            <Row label="Supported" value={data.llm.supported_providers.join(", ")} />
          </dl>
          <p className="mt-3 border-t border-line pt-3 text-xs leading-relaxed text-ink-500">{data.llm.note}</p>
          <pre className="mt-3 overflow-x-auto rounded border border-line bg-sunken p-3 font-mono text-[11.5px] leading-relaxed text-ink-600">{`ALTAIR_LLM_PROVIDER=anthropic
ALTAIR_LLM_API_KEY=…        # never leaves the server
ALTAIR_LLM_MODEL=claude-opus-5
# ALTAIR_LLM_BASE_URL=…     # required for openai_compatible`}</pre>
        </Card>

        <Card>
          <SectionHeader title="Database"
                         action={<Pill tone={data.database.using_fallback ? "caution" : "positive"}>
                           {data.database.engine}
                         </Pill>} />
          <dl className="space-y-2 text-[13px]">
            <Row label="Engine" value={data.database.engine} />
            <Row label="Connection" value={data.database.url} mono />
          </dl>
          <p className="mt-3 border-t border-line pt-3 text-xs leading-relaxed text-ink-500">{data.database.note}</p>

          <div className="mt-4 border-t border-line pt-3">
            <SectionHeader title="Experiment tracking" level={3} />
            <dl className="space-y-2 text-[13px]">
              <Row label="Backend" value={data.tracking.backend} />
              <Row label="MLflow installed" value={data.tracking.mlflow_installed ? "yes" : "no"} />
            </dl>
            <p className="mt-2 text-xs leading-relaxed text-ink-500">{data.tracking.note}</p>
          </div>
        </Card>
      </div>

      <Card>
        <SectionHeader title="ML libraries"
                       description="A library that cannot be imported is reported as unavailable, and its algorithms are skipped rather than silently scored." />
        <div className="space-y-3">
          {data.libraries.map((library) => (
            <div key={library.key} className="rounded border border-line bg-sunken p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-semibold text-ink-900">{library.name}</span>
                  <Pill tone={library.available ? "positive" : "caution"}>
                    {library.available ? "available" : "unavailable"}
                  </Pill>
                </div>
                <a href={library.homepage} target="_blank" rel="noreferrer"
                   className="text-xs text-accent hover:underline">Documentation ↗</a>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-ink-600">{library.rationale}</p>
              {!library.available && library.unavailable_reason && (
                <p className="mt-1.5 whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-caution">
                  {library.unavailable_reason.split("\n").slice(0, 3).join("\n")}
                </p>
              )}
            </div>
          ))}
        </div>
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <SectionHeader title="Limits" description="Guardrails applied to uploads, profiling and training." />
          <dl className="space-y-2 text-[13px]">
            {Object.entries(data.limits).map(([key, value]) => (
              <Row key={key} label={titleCase(key)} value={count(value)} />
            ))}
          </dl>
        </Card>

        <Card>
          <SectionHeader title="Tool layer"
                         description={`${tools.data?.tool_count ?? 0} MCP-compatible tools across ${Object.keys(tools.data?.categories ?? {}).length} categories.`} />
          {tools.data && (
            <div className="space-y-3">
              {Object.entries(tools.data.categories).map(([category, list]) => (
                <div key={category}>
                  <div className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">
                    {titleCase(category)}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {list.map((tool) => (
                      <span key={tool.name} title={tool.description}
                            className="rounded border border-line bg-sunken px-2 py-0.5 font-mono text-[11px] text-ink-600">
                        {tool.name}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {algorithms.data && (
        <Card>
          <SectionHeader title="Algorithm catalogue"
                         description="What ALTAIR can actually run. Candidate generation draws only from this list." />
          <Table>
            <thead>
              <tr>
                <Th>Algorithm</Th><Th>Family</Th><Th>Library</Th><Th>Tasks</Th>
                <Th>Interpretability</Th><Th>Training cost</Th><Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {algorithms.data.algorithms.map((algorithm: any) => (
                <tr key={algorithm.key}>
                  <Td><span className="font-medium text-ink-900">{algorithm.name}</span></Td>
                  <Td><span className="text-xs text-ink-500">{titleCase(algorithm.family)}</span></Td>
                  <Td><span className="text-xs text-ink-500">{algorithm.library}</span></Td>
                  <Td>
                    <span className="text-2xs text-ink-500">
                      {algorithm.tasks.map((t: string) => titleCase(t)).join(", ")}
                    </span>
                  </Td>
                  <Td><span className="text-xs">{titleCase(algorithm.interpretability)}</span></Td>
                  <Td><span className="text-xs">{titleCase(algorithm.training_cost)}</span></Td>
                  <Td>
                    <Pill tone={algorithm.available ? "positive" : "caution"}>
                      {algorithm.available ? "ready" : "unavailable"}
                    </Pill>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      )}
    </div>
  );
}

function Row({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line py-1.5 last:border-b-0">
      <dt className="shrink-0 text-ink-500">{label}</dt>
      <dd className={`truncate text-right font-medium text-ink-800 ${mono ? "font-mono text-[12px]" : ""}`}>{value}</dd>
    </div>
  );
}
