/* The seven agents, placed as a constellation. x / y are % of the sky box.
   Shared by the landing page and the sign-in page so the sign-in transition
   continues onto exactly the same shape. */
export const AGENTS = [
  { name: "Dataset Analyst", role: "Characterises the data and surfaces quality risks", x: 8, y: 72 },
  { name: "Task Classifier", role: "Determines the learning task and its confidence", x: 22, y: 50 },
  { name: "Algorithm Selection", role: "Generates and justifies the candidate shortlist", x: 38, y: 60 },
  { name: "Research Agent", role: "Analyses each candidate and picks its library", x: 52, y: 30 },
  { name: "Adversarial / Skeptic", role: "Challenges the recommendation: PASS or REJECT", x: 66, y: 48 },
  { name: "Experiment Agent", role: "Trains, cross-validates and measures every candidate", x: 80, y: 22 },
  { name: "Self-Reflection", role: "Audits the decision against the evidence, and revises it", x: 92, y: 40 },
];

export const CONSTELLATION = AGENTS.map((a) => `${a.x},${a.y}`).join(" ");

export const pad = (n: number) => String(n).padStart(2, "0");

/** Set by the sign-in page just before it navigates to "/", read once there. */
export const ARRIVAL_KEY = "altair:arrival";

/* Background star dust: a fixed pseudo-random field so server and client agree. */
export function makeDust(count: number, seed: number) {
  let s = seed;
  const rand = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  return Array.from({ length: count }, () => ({ left: rand() * 100, top: rand() * 100, delay: rand() * 4 }));
}

export function prefersReducedMotion(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
