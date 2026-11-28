/**
 * A project is navigated by its eight study stages (seven agents, then the
 * decision). Each stage links to the page that shows it; the agent stages that
 * have no page of their own (3 Candidates, 4 Research, 7 Reflect) open that
 * agent on the Agents page by URL hash.
 */
export interface Stage {
  n: number;
  label: string;
  /** Path under /projects/[id]/, optionally with a #hash. */
  href: string;
  /** Agent key behind the stage; null for the decision. */
  agent: string | null;
}

export const STAGES: Stage[] = [
  { n: 1, label: "Data", href: "dataset", agent: "dataset_analyst" },
  { n: 2, label: "Task", href: "analysis", agent: "task_classifier" },
  { n: 3, label: "Candidates", href: "agents#agent-algorithm_selector", agent: "algorithm_selector" },
  { n: 4, label: "Research", href: "agents#agent-research_agent", agent: "research_agent" },
  { n: 5, label: "Challenge", href: "challenge", agent: "skeptic_agent" },
  { n: 6, label: "Experiment", href: "experiments", agent: "experiment_agent" },
  { n: 7, label: "Reflect", href: "agents#agent-reflection_agent", agent: "reflection_agent" },
  { n: 8, label: "Decide", href: "recommendation", agent: null },
];

/** Fired when a stage link targets an agent on the Agents page (detail: "#agent-…"). */
export const STAGE_EVENT = "altair:stage";

/** Which stage the current page shows, from the path under /projects/[id] and the hash. */
export function stageForLocation(subpath: string, hash: string): number | null {
  const page = subpath.replace(/^\//, "").split("/")[0];
  if (page === "agents") {
    const match = STAGES.find((s) => s.href === `agents${hash}`);
    return match ? match.n : null;
  }
  const match = STAGES.find((s) => s.href === page);
  return match ? match.n : null;
}

/** Project pages, kept for the kicker each page shows above its content. */
export const PROJECT_SECTIONS = [
  { slug: "", label: "Overview" },
  { slug: "dataset", label: "Dataset" },
  { slug: "analysis", label: "Analysis" },
  { slug: "agents", label: "Agents" },
  { slug: "challenge", label: "Challenge" },
  { slug: "experiments", label: "Experiments" },
  { slug: "recommendation", label: "Recommendation" },
  { slug: "report", label: "Report" },
] as const;

export type ProjectSectionSlug = (typeof PROJECT_SECTIONS)[number]["slug"];

const KICKERS: Record<ProjectSectionSlug, string> = {
  "": "Overview",
  dataset: "1 · Data",
  analysis: "2 · Task",
  agents: "Agents · stages 1–7",
  challenge: "5 · Challenge",
  experiments: "6 · Experiment",
  recommendation: "8 · Decide",
  report: "Report",
};

/** e.g. sectionKicker("recommendation") -> "8 · Decide" (uppercased by .kicker). */
export function sectionKicker(slug: ProjectSectionSlug): string {
  return KICKERS[slug];
}
