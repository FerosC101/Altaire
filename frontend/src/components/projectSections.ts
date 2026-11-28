/** Project tabs, numbered like paper sections. Pages derive their "§ n" kicker from here. */
export const PROJECT_SECTIONS = [
  { slug: "", label: "Overview" },
  { slug: "dataset", label: "Dataset" },
  { slug: "analysis", label: "Analysis" },
  { slug: "agents", label: "Agents" },
  { slug: "experiments", label: "Experiments" },
  { slug: "recommendation", label: "Recommendation" },
  { slug: "report", label: "Report" },
] as const;

export type ProjectSectionSlug = (typeof PROJECT_SECTIONS)[number]["slug"];

/** e.g. sectionKicker("recommendation") -> "§ 6 · Recommendation" (uppercased by .kicker). */
export function sectionKicker(slug: ProjectSectionSlug): string {
  const index = PROJECT_SECTIONS.findIndex((s) => s.slug === slug);
  return `§ ${index + 1} · ${PROJECT_SECTIONS[index].label}`;
}
