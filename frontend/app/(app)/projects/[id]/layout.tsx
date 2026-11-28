"use client";

import Link from "next/link";
import { usePathname, useParams } from "next/navigation";
import { api } from "@/lib/api";
import { isProjectActive, useApi } from "@/lib/hooks";
import { ErrorState, Label, Pill, ProgressBar, RunStrip, statusTone } from "@/components/ui";
import { PROJECT_SECTIONS } from "@/components/projectSections";
import { percent, taskLabel, titleCase } from "@/lib/format";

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
  const iteration = project?.current_iteration ?? 0;

  return (
    <div className="space-y-8">
      <header>
        <RunStrip
          left={
            <nav aria-label="Breadcrumb">
              <Link href="/projects" className="hover:text-ink-900 hover:underline">Projects</Link>
              <span aria-hidden className="mx-2">/</span>
              <span className="text-ink-900">{project?.name ?? "…"}</span>
            </nav>
          }
          right={
            <>
              {project?.is_demo && <Pill>Demo</Pill>}
              <span>{titleCase(project?.status ?? "unknown")}</span>
              {iteration > 0 && <><span aria-hidden>·</span><span>Iteration {iteration}</span></>}
              {project?.dataset && <><span aria-hidden>·</span><span className="normal-case">{project.dataset.name}</span></>}
            </>
          }
        />

        <div className="mt-6 flex flex-wrap items-end justify-between gap-6">
          <div className="min-w-0">
            <h1 className="font-serif text-[32px] font-semibold leading-tight tracking-[-0.01em] text-ink-900">
              {project?.name ?? "Loading…"}
            </h1>
            <p className="mt-1.5 text-[15px] text-ink-500">
              {project?.dataset ? project.dataset.name : "No dataset uploaded yet"}
              {project?.dataset?.target_column && (
                <> · target <span className="font-mono text-ink-800">{project.dataset.target_column}</span></>
              )}
            </p>
          </div>

          <dl className="flex flex-wrap items-start gap-8">
            <div>
              <dt><Label>Detected task</Label></dt>
              <dd className="mt-1 text-[14px] font-semibold text-ink-900">
                {taskLabel(project?.detected_task)}
                {project?.task_confidence != null && (
                  <span className="ml-2 font-mono text-[12px] font-normal text-ink-500">{percent(project.task_confidence, 0)}</span>
                )}
              </dd>
            </div>
            <div>
              <dt><Label>Status</Label></dt>
              <dd className="mt-1 flex items-center gap-2">
                <Pill tone={statusTone(project?.status)}>{titleCase(project?.status ?? "unknown")}</Pill>
                {iteration > 0 && <span className="font-mono text-[12px] text-ink-500">iter. {iteration}</span>}
              </dd>
            </div>
          </dl>
        </div>

        {/* While the pipeline runs, the header itself narrates what is happening -
            the process is never hidden behind a single spinner. */}
        {active && (
          <div className="mt-5 border-t border-line-soft pt-3">
            <div className="flex items-center justify-between gap-4">
              <p className="truncate text-[13px] text-ink-700">{project?.status_detail || "Working…"}</p>
              <span className="shrink-0 font-mono text-[12px] text-ink-500">
                {analysis ? `${analysis.agents_completed.length}/${analysis.agents_expected.length} agents` : ""}
              </span>
            </div>
            <ProgressBar className="mt-2" value={analysis?.progress ?? 0} indeterminate={!analysis} />
          </div>
        )}
        {!active && project?.status === "failed" && (
          <div role="alert" className="mt-5 rounded-sm border border-line border-l-4 border-l-accent bg-elevated px-3 py-2">
            <p className="text-[13px] leading-relaxed text-accent-ink">{project.status_detail}</p>
          </div>
        )}
      </header>

      <nav aria-label="Project sections" className="scroll-thin flex overflow-x-auto border-b border-ink-800">
        {PROJECT_SECTIONS.map(({ slug, label }, index) => {
          const href = slug ? `${base}/${slug}` : base;
          const isActive = slug ? pathname.startsWith(href) : pathname === base;
          return (
            <Link key={label} href={href} aria-current={isActive ? "page" : undefined}
                  className={`-mb-px flex shrink-0 items-baseline gap-2 border-b-2 px-3.5 py-2.5 text-[14px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-800 ${
                    isActive ? "border-accent font-semibold text-ink-900" : "border-transparent text-ink-500 hover:text-ink-900"}`}>
              <span className="font-mono text-[12px]">{index + 1}</span>
              {label}
            </Link>
          );
        })}
      </nav>

      <div className="animate-slide-in">{children}</div>
    </div>
  );
}
