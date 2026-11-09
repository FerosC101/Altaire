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
  if (event.type === "recommendation") return event.stage === "final" ? "accent" : "neutral";
  return statusTone(event.stage);
}

/**
 * The decision trail, rendered as a vertical timeline grouped by iteration.
 * A superseded recommendation is struck through rather than removed - seeing
 * what ALTAIR abandoned is the point of the view.
 */
export function Timeline({ events }: { events: TimelineEvent[] }) {
  const iterations = Array.from(new Set(events.map((e) => e.iteration))).sort((a, b) => a - b);

  return (
    <ol className="relative space-y-6">
      {iterations.map((iteration) => {
        const group = events.filter((e) => e.iteration === iteration);
        const rejected = group.some((e) => e.type === "adversarial" && e.stage === "REJECT");
        const revised = group.some((e) => e.type === "reflection" && e.stage === "revised");
        return (
          <li key={iteration}>
            <div className="mb-2.5 flex items-center gap-2">
              <span className="font-mono text-2xs font-semibold uppercase tracking-[0.09em] text-ink-500">
                Iteration {iteration}
              </span>
              {rejected && <Pill tone="critical">Rejected</Pill>}
              {revised && <Pill tone="caution">Revised</Pill>}
            </div>

            <div className="relative space-y-3 border-l border-line pl-5">
              {group.map((event, index) => (
                <div key={`${event.type}-${index}`} className="relative">
                  <span className="absolute -left-[23px] top-[7px]">
                    <StatusDot tone={toneFor(event)} />
                  </span>
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <span className={`text-[13px] font-medium ${event.superseded ? "text-ink-400 line-through" : "text-ink-900"}`}>
                      {event.title}
                    </span>
                    <span className="text-2xs tabular text-ink-400">
                      {TYPE_LABEL[event.type]} · {timeOfDay(event.timestamp)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-ink-500">{event.detail}</p>
                  {event.triggered_new_iteration && (
                    <p className="mt-1.5 text-2xs font-medium uppercase tracking-[0.06em] text-caution">
                      ↳ returned to multi-agent analysis
                    </p>
                  )}
                </div>
              ))}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
