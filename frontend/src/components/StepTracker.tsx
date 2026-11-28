/**
 * The seven-step tracker from the splash page, in miniature: one mark per
 * agent, in pipeline order. Ink = done, pulsing red = working now, outline =
 * not started, and step 7 (Self-Reflection) is a diamond that turns yellow and
 * glows once the result has been checked.
 */

export const STEP_NAMES = [
  "Upload & profile", "Identify task", "Candidates", "Research", "Challenge", "Experiment", "Reflect",
] as const;

export type StepState = "done" | "current" | "failed" | "todo";

export function StepTracker({
  steps, label, showNames = false,
}: { steps: StepState[]; label: string; showNames?: boolean }) {
  const last = steps.length - 1;
  const reached = steps.reduce((n, s, i) => (s !== "todo" ? i : n), -1);
  const failed = steps.includes("failed");

  return (
    <div role="img" aria-label={label} className="relative">
      {/* rail */}
      <div className="absolute left-[7%] right-[7%] top-2 h-0.5 bg-line-soft" />
      <div className={`absolute left-[7%] top-2 h-0.5 transition-[width] duration-700 ${failed ? "bg-accent-ink" : "bg-ink-800"}`}
           style={{ width: `${reached > 0 ? (reached / last) * 86 : 0}%` }} />
      <div className="relative grid grid-cols-7">
        {steps.map((state, i) => {
          const reflect = i === last;
          return (
            <span key={i} className="flex flex-col items-center gap-1.5">
              <span className="relative block h-[18px] w-[18px]">
                {reflect ? (
                  <>
                    {state === "done" && (
                      <span className="sky-ring absolute left-1/2 top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-highlight" />
                    )}
                    <span className={`absolute left-1/2 top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rotate-45 border-2 ${
                      state === "done" ? "border-highlight bg-highlight"
                        : state === "current" ? "animate-pulse-soft border-accent bg-accent"
                        : state === "failed" ? "border-accent bg-elevated"
                        : "border-ink-800 bg-elevated"}`} />
                  </>
                ) : (
                  <span className={`absolute inset-0 border-2 ${
                    state === "done" ? "border-ink-800 bg-ink-800"
                      : state === "current" ? "animate-pulse-soft border-accent bg-accent"
                      : state === "failed" ? "border-accent bg-elevated"
                      : "border-ink-800 bg-elevated"}`} />
                )}
              </span>
              <span className="font-mono text-[11px] text-ink-600">{String(i + 1).padStart(2, "0")}</span>
              {showNames && (
                <span className={`px-0.5 text-center text-[12px] leading-tight ${
                  state === "current" ? "font-semibold text-ink-900"
                    : state === "failed" ? "font-semibold text-accent-ink" : "text-ink-600"}`}>
                  {STEP_NAMES[i]}
                </span>
              )}
            </span>
          );
        })}
      </div>
    </div>
  );
}

/** Legend for the tracker marks. */
export function StepLegend() {
  return (
    <div className="flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-ink-600">
      <span className="flex items-center gap-2"><span className="h-3 w-3 bg-ink-800" />Done</span>
      <span className="flex items-center gap-2"><span className="h-3 w-3 bg-accent" />Working now</span>
      <span className="flex items-center gap-2"><span className="h-3 w-3 border-2 border-ink-800" />Not started</span>
      <span className="flex items-center gap-2"><span className="h-2.5 w-2.5 rotate-45 bg-highlight" />Self-reflection checked the result</span>
    </div>
  );
}
