"use client";

import Link from "next/link";
import { usePathname, useParams } from "next/navigation";
import { api } from "@/lib/api";
import { isProjectActive, useApi } from "@/lib/hooks";
import { ErrorState, Pill, ProgressBar, StatusDot, statusTone } from "@/components/ui";
import { percent, taskLabel, titleCase } from "@/lib/format";

const TABS = [
  { slug: "", label: "Overview" },
  { slug: "dataset", label: "Dataset" },
  { slug: "analysis", label: "Analysis" },
  { slug: "agents", label: "Agents" },
  { slug: "experiments", label: "Experiments" },
  { slug: "recommendation", label: "Recommendation" },
  { slug: "report", label: "Report" },
];

export default function ProjectLayout({ children }: { children: React.ReactNode }) {
  const params = useParams<{ id: string }>();
  const pathname = usePathname();
  const id = params.id;

  const { data: project, error } = useApi(() => api.getProject(id), [id], { pollMs: 5000 });
  const active = isProjectActive(project?.status);
  const { data: analysis } = useApi(() => api.getAnalysis(id), [id], { pollMs: active ? 3000 : 20000 });

  if (error) {
    return <ErrorState title="Project unavailable" message={error.message} remedy={error.remedy} />;
  }

  const base = `/projects/${id}`;

  return (
    <div className="space-y-5">
      <header className="rounded-lg border border-line bg-elevated p-5 shadow-card">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <StatusDot tone={statusTone(project?.status)} pulse={active} />
              <h1 className="truncate text-lg font-semibold tracking-tight text-ink-900">
                {project?.name ?? "Loading…"}
              </h1>
              {project?.is_demo && <Pill>Demo</Pill>}
            </div>
            <p className="mt-1 text-[13px] text-ink-500">
              {project?.dataset ? project.dataset.name : "No dataset uploaded yet"}
              {project?.dataset?.target_column && (
                <> · target <span className="font-mono text-ink-700">{project.dataset.target_column}</span></>
              )}
            </p>
          </div>

          <div className="flex flex-wrap items-start gap-6">
            <div>
              <div className="text-2xs font-semibold uppercase tracking-[0.08em] text-ink-400">Detected task</div>
              <div className="mt-1 text-[13px] font-semibold text-ink-900">{taskLabel(project?.detected_task)}</div>
              {project?.task_confidence != null && (
                <div className="mt-0.5 text-2xs tabular text-ink-500">{percent(project.task_confidence, 0)} confidence</div>
              )}
            </div>
            <div className="min-w-[190px]">
              <div className="text-2xs font-semibold uppercase tracking-[0.08em] text-ink-400">Status</div>
              <div className="mt-1 flex items-center gap-2">
                <Pill tone={statusTone(project?.status)}>{titleCase(project?.status ?? "unknown")}</Pill>
                {(project?.current_iteration ?? 0) > 0 && (
                  <span className="text-2xs tabular text-ink-500">iteration {project?.current_iteration}</span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* While the pipeline runs, the header itself narrates what is happening -
            the process is never hidden behind a single spinner. */}
        {active && (
          <div className="mt-4 border-t border-line pt-3">
            <div className="flex items-center justify-between gap-4">
              <p className="truncate text-xs text-ink-600">{project?.status_detail || "Working…"}</p>
              <span className="shrink-0 text-2xs tabular text-ink-400">
                {analysis ? `${analysis.agents_completed.length}/${analysis.agents_expected.length} agents` : ""}
              </span>
            </div>
            <ProgressBar className="mt-2" value={analysis?.progress ?? 0} indeterminate={!analysis} />
          </div>
        )}
        {!active && project?.status === "failed" && (
          <div className="mt-4 rounded border border-[color-mix(in_srgb,var(--critical)_28%,var(--line))] bg-[color-mix(in_srgb,var(--critical)_5%,transparent)] px-3 py-2">
            <p className="text-xs leading-relaxed text-critical">{project.status_detail}</p>
          </div>
        )}
      </header>

      <nav className="flex gap-1 overflow-x-auto border-b border-line">
        {TABS.map(({ slug, label }) => {
          const href = slug ? `${base}/${slug}` : base;
          const isActive = slug ? pathname.startsWith(href) : pathname === base;
          return (
            <Link key={label} href={href}
                  className={`relative shrink-0 px-3 py-2 text-[13px] font-medium transition-colors ${
                    isActive ? "text-accent-ink" : "text-ink-500 hover:text-ink-800"}`}>
              {label}
              {isActive && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-accent" />}
            </Link>
          );
        })}
      </nav>

      <div className="animate-slide-in">{children}</div>
    </div>
  );
}
