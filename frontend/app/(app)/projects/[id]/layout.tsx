"use client";

import Link from "next/link";
import { usePathname, useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { isProjectActive, useApi } from "@/lib/hooks";
import type { AgentActivityEntry, Project } from "@/lib/types";
import { buttonClass, ErrorState, Pill, ProgressBar, statusTone } from "@/components/ui";
import { STAGES, STAGE_EVENT, stageForLocation, type Stage } from "@/components/projectSections";
import { percent, taskLabel, titleCase } from "@/lib/format";

type StageLook = { bar: string; note: string; noteTone: "plain" | "red"; mark: "none" | "red" | "yellow" };

/** What one stage shows in the stepper: bar colour, a short note, an optional marker. */
function stageLook(stage: Stage, project: Project | null, agents: AgentActivityEntry[] | undefined): StageLook {
  if (stage.agent === null) {
    const rec = project?.recommendation;
    return rec
      ? { bar: "bg-ink-800", note: rec.algorithm_name, noteTone: "plain", mark: "none" }
      : { bar: "bg-ink-200", note: "waiting", noteTone: "plain", mark: "none" };
  }
  const agent = agents?.find((a) => a.agent === stage.agent);
  if (!agent) return { bar: "bg-ink-200", note: "waiting", noteTone: "plain", mark: "none" };

  switch (agent.status) {
    case "running":
      return { bar: "animate-pulse-soft bg-accent", note: "working…", noteTone: "red", mark: "none" };
    case "failed":
      return { bar: "bg-accent", note: "stopped", noteTone: "red", mark: "red" };
    case "pending":
      return { bar: "bg-ink-200", note: "waiting", noteTone: "plain", mark: "none" };
    case "skipped":
      return { bar: "bg-ink-300", note: "skipped", noteTone: "plain", mark: "none" };
  }
  // complete
  if (stage.agent === "skeptic_agent") {
    const raised = agent.detail?.findings.length ?? 0;
    return raised > 0
      ? { bar: "bg-ink-800", note: `${raised} raised`, noteTone: "red", mark: "red" }
      : { bar: "bg-ink-800", note: "no issues", noteTone: "plain", mark: "none" };
  }
  if (stage.agent === "reflection_agent" && (project?.current_iteration ?? 0) > 1) {
    return { bar: "bg-ink-800", note: "revised", noteTone: "plain", mark: "yellow" };
  }
  if (stage.agent === "task_classifier" && project?.detected_task) {
    return { bar: "bg-ink-800", note: taskLabel(project.detected_task).toLowerCase(), noteTone: "plain", mark: "none" };
  }
  return { bar: "bg-ink-800", note: "done", noteTone: "plain", mark: "none" };
}

export default function ProjectLayout({ children }: { children: React.ReactNode }) {
  const params = useParams<{ id: string }>();
  const pathname = usePathname();
  const id = params.id;

  const { data: project, error } = useApi(() => api.getProject(id), [id], { pollMs: 5000 });
  const active = isProjectActive(project?.status);
  const { data: analysis } = useApi(() => api.getAnalysis(id), [id], { pollMs: active ? 3000 : 20000 });
  const { data: activity } = useApi(() => api.getActivity(id), [id], { pollMs: active ? 3000 : 20000 });

  // Agent stages live on one page, told apart by the URL hash. Next.js links
  // don't fire `hashchange`, so the stepper also records the hash on click.
  const [hash, setHash] = useState("");
  useEffect(() => {
    const read = () => setHash(window.location.hash);
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [pathname]);

  if (error) {
    return <ErrorState title="Project unavailable" message={error.message} remedy={error.remedy} />;
  }

  const base = `/projects/${id}`;
  const iteration = project?.current_iteration ?? 0;
  const viewing = stageForLocation(pathname.slice(base.length), hash);
  const onOverview = pathname === base;
  const onReport = pathname.startsWith(`${base}/report`);

  return (
    <div>
      <header className="flex flex-col gap-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <nav aria-label="Breadcrumb" className="text-[14px] text-ink-500">
              <Link href="/projects" className="hover:text-ink-900 hover:underline">Projects</Link>
              <span aria-hidden className="mx-1.5">/</span>
              {onOverview ? <span className="text-ink-900">Overview</span>
                : <Link href={base} className="hover:text-ink-900 hover:underline">Overview</Link>}
            </nav>
            <h1 className="mt-1.5 font-serif text-[32px] font-semibold leading-tight tracking-[-0.015em] text-ink-900">
              {project?.name ?? "Loading…"}
            </h1>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[13px] text-ink-600">
              {project?.dataset ? (
                <>
                  <span>{project.detected_task ? taskLabel(project.detected_task).toLowerCase() : "task not identified yet"}
                    {project.task_confidence != null && ` (${percent(project.task_confidence, 0)})`}</span>
                  <span aria-hidden>·</span>
                  <span>target <span className="text-ink-900">{project.dataset.target_column ?? "—"}</span></span>
                  <span aria-hidden>·</span>
                  <span>{project.dataset.name}</span>
                </>
              ) : <span>no dataset uploaded yet</span>}
              {iteration > 0 && <><span aria-hidden>·</span><span>iteration {iteration}</span></>}
              {project?.is_demo && <Pill>example</Pill>}
              {project && project.status !== "complete" && (
                <Pill tone={statusTone(project.status)}>{titleCase(project.status)}</Pill>
              )}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link href={`${base}/report`} aria-current={onReport ? "page" : undefined}
                  className={`${buttonClass(onReport ? "secondary" : "dark")} !min-h-10`}>
              {onReport ? "Viewing report" : "Open report"}
            </Link>
          </div>
        </div>

        {/* While the pipeline runs, the header narrates what is happening. */}
        {active && (
          <div>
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
          <div role="alert" className="rounded-md bg-accent-soft px-3 py-2">
            <p className="text-[13px] leading-relaxed text-accent-ink">{project.status_detail}</p>
          </div>
        )}

        <nav aria-label="Study stages" className="scroll-thin -mx-5 overflow-x-auto px-5 md:mx-0 md:px-0">
          <ol className="grid min-w-[880px] grid-cols-8 gap-1.5">
            {STAGES.map((stage) => {
              const look = stageLook(stage, project ?? null, activity?.agents);
              const isViewing = viewing === stage.n;
              const href = `${base}/${stage.href}`;
              const hashPart = stage.href.includes("#") ? `#${stage.href.split("#")[1]}` : "";
              return (
                <li key={stage.n}>
                  <Link href={href} aria-current={isViewing ? "step" : undefined}
                        onClick={() => {
                          setHash(hashPart);
                          if (hashPart) window.dispatchEvent(new CustomEvent(STAGE_EVENT, { detail: hashPart }));
                        }}
                        className="group flex min-h-[60px] flex-col gap-1 pt-2.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-800">
                    <span className={`block h-[3px] ${isViewing ? "bg-accent" : look.bar}`} />
                    <span className={`text-[14px] ${isViewing ? "font-bold text-ink-900" : "font-medium text-ink-800 group-hover:text-ink-900"}`}>
                      <span className="mr-1.5 font-mono text-[12px] font-normal text-ink-500">{stage.n}</span>{stage.label}
                    </span>
                    <span className={`flex items-center gap-1.5 truncate font-mono text-[11px] ${look.noteTone === "red" ? "text-accent-ink" : "text-ink-500"}`}>
                      {look.mark !== "none" && (
                        <span aria-hidden className={`h-[7px] w-[7px] shrink-0 ${look.mark === "red" ? "bg-accent" : "bg-highlight"}`} />
                      )}
                      <span className="truncate">{look.note}</span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </nav>
      </header>

      <div className="mt-8 border-t border-line-soft pt-8">
        <div key={pathname} className="page-enter">{children}</div>
      </div>
    </div>
  );
}
