/**
 * The eight study stages in miniature: one flat block per stage, in pipeline
 * order. Stages 1-7 are the seven agents; stage 8 is the decision. Navy = done,
 * pulsing red = working now, red outline = failed, grey = not started.
 */

export const STEP_NAMES = [
  "Data", "Task", "Candidates", "Research", "Challenge", "Experiment", "Reflect", "Decide",
] as const;

export const STEP_COUNT = STEP_NAMES.length;

export type StepState = "done" | "current" | "failed" | "todo";

const BLOCK: Record<StepState, string> = {
  done: "bg-ink-800",
  current: "animate-pulse-soft bg-accent",
  failed: "border border-accent bg-accent-soft",
  todo: "bg-ink-200",
};

export function StepTracker({
  steps, label, showNames = false,
}: { steps: StepState[]; label: string; showNames?: boolean }) {
  return (
    <div role="img" aria-label={label}>
      <div className="grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}>
        {steps.map((state, i) => (
          <span key={i} className="flex min-w-0 flex-col gap-1.5">
            <span className={`block h-1.5 ${BLOCK[state]}`} />
            {showNames && (
              <span className={`truncate text-[12px] leading-tight ${
                state === "current" ? "font-semibold text-ink-900"
                  : state === "failed" ? "font-semibold text-accent-ink" : "text-ink-500"}`}>
                <span className="mr-1 font-mono text-[11px] text-ink-500">{i + 1}</span>{STEP_NAMES[i]}
              </span>
            )}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Legend for the tracker blocks. */
export function StepLegend() {
  return (
    <div className="flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-ink-600">
      <span className="flex items-center gap-2"><span className="h-1.5 w-4 bg-ink-800" />Done</span>
      <span className="flex items-center gap-2"><span className="h-1.5 w-4 bg-accent" />Working now</span>
      <span className="flex items-center gap-2"><span className="h-1.5 w-4 border border-accent bg-accent-soft" />Stopped</span>
      <span className="flex items-center gap-2"><span className="h-1.5 w-4 bg-ink-200" />Not started</span>
    </div>
  );
}
