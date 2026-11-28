"use client";

import type { TimelineEvent } from "@/lib/types";
import { Pill, StatusDot, statusTone } from "./ui";
import { timeOfDay } from "@/lib/format";

const TYPE_LABEL: Record<TimelineEvent["type"], string> = {
  recommendation: "Recommendation",
  adversarial: "Adversarial verification",
  experiment: "Experiment",
  reflection: "Self-reflection",
};

function toneFor(event: TimelineEvent) {
  if (event.type === "adversarial") return event.stage === "REJECT" ? "critical" : "positive";
  if (event.type === "reflection") return event.stage === "revised" ? "caution" : "positive";
  if (event.type === "recommendation") return event.stage === "final" ? "critical" : "neutral";
  return statusTone(event.stage);
}

/**
 * The decision trail, rendered as a vertical timeline grouped by iteration.
 * A superseded recommendation is struck through rather than removed - seeing
 * what ALTAIR abandoned is the point of the view.
 */
export function Timeline({ events }: { events: TimelineEvent[] }) {
  const iterations = Array.from(new Set(events.map((e) => e.iteration))).sort((a, b) => a - b);
  // A single running index across iterations, like numbered entries in a lab notebook.
  let step = 0;

  return (
    <ol className="space-y-6">
      {iterations.map((iteration) => {
        const group = events.filter((e) => e.iteration === iteration);
        const rejected = group.some((e) => e.type === "adversarial" && e.stage === "REJECT");
        const revised = group.some((e) => e.type === "reflection" && e.stage === "revised");
        return (
          <li key={iteration}>
            <div className="mb-3 flex items-center gap-2 border-b border-ink-800 pb-1.5">
              <span className="font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-ink-900">
                Iteration {iteration}
              </span>
              {rejected && <Pill tone="critical">Rejected</Pill>}
              {revised && <Pill tone="caution">Revised</Pill>}
            </div>

            <ol className="stagger relative ml-[13px] space-y-4 border-l border-ink-800 pl-6">
              {group.map((event, index) => {
                step += 1;
                return (
                  <li key={`${event.type}-${index}`} className="relative">
                    <span className="absolute -left-[38px] top-0 flex h-[26px] w-[26px] items-center justify-center border border-ink-800 bg-elevated font-mono text-[11px] font-bold text-ink-900">
                      {String(step).padStart(2, "0")}
                    </span>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                      <span className={`flex items-center gap-2 text-[14px] font-medium ${event.superseded ? "text-ink-400 line-through" : "text-ink-900"}`}>
                        <StatusDot tone={toneFor(event)} />
                        {event.title}
                      </span>
                      <span className="font-mono text-[11px] text-ink-500">
                        {TYPE_LABEL[event.type]} · {timeOfDay(event.timestamp)}
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[13px] leading-relaxed text-ink-600" title={event.detail}>{event.detail}</p>
                    {event.triggered_new_iteration && (
                      <p className="mt-1.5 inline-block bg-highlight px-1.5 font-mono text-[11px] uppercase tracking-[0.06em] text-ink-900">
                        ↳ returned to multi-agent analysis
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
          </li>
        );
      })}
    </ol>
  );
}
