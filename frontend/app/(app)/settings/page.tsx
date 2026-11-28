"use client";

import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Card, ErrorState, LoadingBlock, PageTitle, Pill, SectionHeader, Table, Td, Th } from "@/components/ui";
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
    <div className="space-y-6">
      <PageTitle title="Settings"
                 description="Server configuration, read from environment variables. Secrets are never sent to the browser." />

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <SectionHeader title="LLM provider"
                         description="Provider-agnostic: ALTAIR speaks to whichever provider the environment names."
                         action={<Pill tone={data.llm.configured ? "positive" : "neutral"}>
                           {data.llm.configured ? "Configured" : "Not configured"}
                         </Pill>} />
          <dl className="space-y-2 text-[13px]">
            <Row label="Provider" value={data.llm.provider} />
            <Row label="Model" value={data.llm.model ?? "—"} />
            <Row label="Mode" value={titleCase(data.llm.mode)} />
            <Row label="Supported" value={data.llm.supported_providers.join(", ")} />
          </dl>
          <p className="mt-3 text-[13px] leading-relaxed text-ink-600">{data.llm.note}</p>
          <pre className="mt-3 overflow-x-auto rounded-sm border border-line bg-elevated p-3 font-mono text-[12px] leading-relaxed text-ink-800">{`ALTAIR_LLM_PROVIDER=anthropic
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
          <p className="mt-3 text-[13px] leading-relaxed text-ink-600">{data.database.note}</p>

          <div className="mt-4 border-t border-line-soft pt-3">
            <SectionHeader title="Experiment tracking" level={3} />
            <dl className="space-y-2 text-[13px]">
              <Row label="Backend" value={data.tracking.backend} />
              <Row label="MLflow installed" value={data.tracking.mlflow_installed ? "yes" : "no"} />
            </dl>
            <p className="mt-2 text-[13px] leading-relaxed text-ink-600">{data.tracking.note}</p>
          </div>
        </Card>
      </div>

      <Card>
        <SectionHeader title="ML libraries"
                       description="A library that cannot be imported is reported as unavailable, and its algorithms are skipped rather than silently scored." />
        <Table>
          <thead><tr><Th>Library</Th><Th>Status</Th><Th>Rationale</Th><Th align="right">Docs</Th></tr></thead>
          <tbody>
            {data.libraries.map((library) => (
              <tr key={library.key}>
                <Td className="whitespace-nowrap font-semibold text-ink-900">{library.name}</Td>
                <Td>
                  <Pill tone={library.available ? "positive" : "caution"}>
                    {library.available ? "available" : "unavailable"}
                  </Pill>
                </Td>
                <Td className="min-w-[280px]">
                  <span className="text-ink-700">{library.rationale}</span>
                  {!library.available && library.unavailable_reason && (
                    <p className="mt-1.5 whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-ink-800">
                      {library.unavailable_reason.split("\n").slice(0, 3).join("\n")}
                    </p>
                  )}
                </Td>
                <Td align="right">
                  <a href={library.homepage} target="_blank" rel="noreferrer"
                     aria-label={`${library.name} documentation (opens in a new tab)`}
                     className="whitespace-nowrap text-ink-800 underline underline-offset-2 hover:text-accent-ink">Documentation ↗</a>
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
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
            <Table className="[&_table]:min-w-0">
              <thead><tr><Th>Category</Th><Th>Tools</Th></tr></thead>
              <tbody>
                {Object.entries(tools.data.categories).map(([category, list]) => (
                  <tr key={category}>
                    <Td className="whitespace-nowrap align-top text-ink-700">{titleCase(category)}</Td>
                    <Td>
                      <div className="flex flex-wrap gap-x-3 gap-y-1">
                        {list.map((tool) => (
                          <span key={tool.name} title={tool.description} className="font-mono text-[12px] text-ink-900">
                            {tool.name}
                          </span>
                        ))}
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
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
                  <Td><span className="font-semibold text-ink-900">{algorithm.name}</span></Td>
                  <Td><span className="text-ink-700">{titleCase(algorithm.family)}</span></Td>
                  <Td><span className="font-mono text-[12px] text-ink-700">{algorithm.library}</span></Td>
                  <Td>
                    <span className="text-xs text-ink-700">
                      {algorithm.tasks.map((t: string) => titleCase(t)).join(", ")}
                    </span>
                  </Td>
                  <Td>{titleCase(algorithm.interpretability)}</Td>
                  <Td>{titleCase(algorithm.training_cost)}</Td>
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
    <div className="flex items-baseline justify-between gap-4 border-b border-line-soft py-1.5 last:border-b-0">
      <dt className="shrink-0 font-mono text-[12px] text-ink-600">{label}</dt>
      <dd className={`truncate text-right text-ink-900 ${mono ? "font-mono text-[12px]" : ""}`}>{value}</dd>
    </div>
  );
}
