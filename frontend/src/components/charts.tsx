"use client";

import {
  Bar, BarChart, CartesianGrid, Cell, ErrorBar, Line, LineChart, ReferenceLine,
  ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, LabelList,
} from "recharts";
import type { ReactNode } from "react";
import { formatMetricValue, metric, percent } from "@/lib/format";

/*
 * Chart conventions used throughout ALTAIR ("journal print"):
 *  - one measure per axis, never a second y-scale;
 *  - navy ink (--chart-1) for every series at full strength; red
 *    (--chart-selected) marks only the recommended / selected model; yellow
 *    (--chart-3) marks penalty or adversarial components;
 *  - square bars, horizontal hairline gridlines only, a 1.5px ink baseline,
 *    Space Mono axis ticks and direct labels;
 *  - a hover tooltip on every plot; marks grow in over 700ms, unless the
 *    user prefers reduced motion (Recharts animates in JS, so CSS can't stop it);
 *  - every chart is a numbered figure accompanied by the same numbers in a
 *    table elsewhere on the page.
 */

/** Recharts animates in JavaScript, so honour prefers-reduced-motion here. */
function animate(): boolean {
  return typeof window === "undefined" || !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}

const AXIS = { fontSize: 11, fill: "var(--chart-axis)", fontFamily: "var(--font-mono)" };
const GRID = "var(--chart-grid)";
const BASELINE = { stroke: "var(--ink-800)", strokeWidth: 1.5 };
const LABEL_STYLE = { fontSize: 11, fill: "var(--ink-800)", fontFamily: "var(--font-mono)" };

function ChartFrame({ height = 240, children }: { height?: number; children: ReactNode }) {
  return (
    <div style={{ width: "100%", height }}>
      <ResponsiveContainer width="100%" height="100%">
        {children as any}
      </ResponsiveContainer>
    </div>
  );
}

function TooltipBox({ title, rows }: { title: string; rows: [string, string][] }) {
  return (
    <div className="rounded-sm border border-line bg-elevated px-3 py-2">
      <p className="font-sans text-xs font-semibold text-ink-900">{title}</p>
      <div className="mt-1 space-y-0.5">
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-4 text-[11px]">
            <span className="font-sans text-ink-600">{label}</span>
            <span className="tabular text-ink-900">{value}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------------------------- model comparison (bars) */

export interface ModelBar {
  name: string;
  score: number;
  std?: number | null;
  holdout?: number | null;
  selected?: boolean;
}

export function ModelComparisonChart({
  models, metricName, metricLabel, higherIsBetter,
}: {
  models: ModelBar[]; metricName: string; metricLabel: string; higherIsBetter: boolean;
}) {
  if (!models.length) return null;
  const data = models.map((m) => ({
    ...m,
    // Recharts ErrorBar takes a [minus, plus] pair; the cross-validation
    // standard deviation is the honest uncertainty on the selection score.
    error: m.std != null ? [m.std, m.std] : undefined,
  }));
  const values = models.map((m) => m.score);
  const pad = (Math.max(...values) - Math.min(...values) || Math.abs(values[0]) || 1) * 0.25;
  const domain: [number, number] = [
    Math.min(...values) - pad < 0 && higherIsBetter ? Math.min(0, Math.min(...values) - pad) : Math.min(...values) - pad,
    Math.max(...values) + pad,
  ];

  return (
    <ChartFrame height={Math.max(160, models.length * 42 + 40)}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 72, bottom: 4, left: 4 }} barCategoryGap={10}>
        <CartesianGrid horizontal={false} stroke={GRID} />
        <XAxis type="number" domain={domain} tick={AXIS} axisLine={BASELINE} tickLine={false}
               tickFormatter={(v) => formatMetricValue(metricName, v)} />
        <YAxis type="category" dataKey="name" width={168} tick={{ ...AXIS, fontSize: 12, fontFamily: "var(--font-sans)", fill: "var(--ink-800)" }}
               axisLine={BASELINE} tickLine={false} />
        <Tooltip
          cursor={{ fill: "var(--chart-grid)", opacity: 0.4 }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const d = payload[0].payload as ModelBar;
            const rows: [string, string][] = [[`${metricLabel} (cross-validated)`, formatMetricValue(metricName, d.score)]];
            if (d.std != null) rows.push(["Fold std. deviation", `±${metric(d.std)}`]);
            if (d.holdout != null) rows.push(["Held-out split", formatMetricValue(metricName, d.holdout)]);
            if (d.selected) rows.push(["Status", "Recommended"]);
            return <TooltipBox title={d.name} rows={rows} />;
          }}
        />
        <Bar dataKey="score" radius={0} maxBarSize={18} isAnimationActive={animate()} animationDuration={700} animationEasing="ease-out">
          {data.map((entry) => (
            <Cell key={entry.name} fill={entry.selected ? "var(--chart-selected)" : "var(--chart-1)"} />
          ))}
          {data.some((d) => d.error) && <ErrorBar dataKey="error" width={4} strokeWidth={1.5} stroke="var(--chart-axis)" />}
          <LabelList dataKey="score" position="right" offset={10}
                     content={(props: any) => {
                       const { x, y, width, height, value, index } = props;
                       const selected = data[index]?.selected;
                       // Start the label past the error whisker: px-per-unit from this bar's own length.
                       const span = Number(value) - domain[0];
                       const std = data[index]?.std ?? 0;
                       const whisker = span > 0 ? (std * Number(width)) / span : 0;
                       return (
                         <text x={Number(x) + Number(width) + whisker + 8} y={Number(y) + Number(height) / 2} dy="0.35em"
                               // A white halo keeps the label legible where an error whisker crosses it.
                               style={{ ...LABEL_STYLE, fontWeight: selected ? 700 : 400,
                                        paintOrder: "stroke", stroke: "var(--chart-surface)", strokeWidth: 4 }}>
                           {formatMetricValue(metricName, value as number)}
                         </text>
                       );
                     }} />
        </Bar>
      </BarChart>
    </ChartFrame>
  );
}

/* --------------------------------------------------- class distribution */

export function ClassDistributionChart({
  classes,
}: { classes: { label: string; count: number; ratio: number }[] }) {
  if (!classes.length) return null;
  return (
    <ChartFrame height={Math.max(150, classes.length * 34 + 36)}>
      <BarChart data={classes} layout="vertical" margin={{ top: 4, right: 60, bottom: 4, left: 4 }} barCategoryGap={8}>
        <CartesianGrid horizontal={false} stroke={GRID} />
        <XAxis type="number" tick={AXIS} axisLine={BASELINE} tickLine={false}
               tickFormatter={(v) => v.toLocaleString()} />
        <YAxis type="category" dataKey="label" width={120} tick={{ ...AXIS, fontSize: 12 }}
               axisLine={BASELINE} tickLine={false} />
        <Tooltip
          cursor={{ fill: "var(--chart-grid)", opacity: 0.4 }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const d = payload[0].payload as { label: string; count: number; ratio: number };
            return <TooltipBox title={d.label} rows={[["Rows", d.count.toLocaleString()], ["Share", percent(d.ratio)]]} />;
          }}
        />
        <Bar dataKey="count" fill="var(--chart-1)" radius={0} maxBarSize={16} isAnimationActive={animate()} animationDuration={700} animationEasing="ease-out">
          <LabelList dataKey="ratio" position="right" offset={10}
                     formatter={(v: number) => percent(v)}
                     style={LABEL_STYLE} />
        </Bar>
      </BarChart>
    </ChartFrame>
  );
}

/* ---------------------------------------------------------- histogram */

export function HistogramChart({
  bins, label = "Rows",
}: { bins: { bin_start: number; bin_end: number; count: number }[]; label?: string }) {
  if (!bins.length) return null;
  const data = bins.map((b) => ({ ...b, mid: (b.bin_start + b.bin_end) / 2 }));
  return (
    <ChartFrame height={190}>
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 4, left: 0 }} barCategoryGap={1}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="mid" tick={AXIS} axisLine={BASELINE} tickLine={false}
               tickFormatter={(v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(Math.round(v * 100) / 100))} />
        <YAxis tick={AXIS} axisLine={false} tickLine={false} width={40} />
        <Tooltip
          cursor={{ fill: "var(--chart-grid)", opacity: 0.4 }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const d = payload[0].payload as { bin_start: number; bin_end: number; count: number };
            return <TooltipBox title={`${metric(d.bin_start, 2)} – ${metric(d.bin_end, 2)}`}
                               rows={[[label, d.count.toLocaleString()]]} />;
          }}
        />
        <Bar dataKey="count" fill="var(--chart-1)" radius={0} isAnimationActive={animate()} animationDuration={700} animationEasing="ease-out" />
      </BarChart>
    </ChartFrame>
  );
}

/* ---------------------------------------------------------- ROC curve */

export function RocCurveChart({ points, auc }: { points: { fpr: number; tpr: number }[]; auc?: number | null }) {
  if (!points.length) return null;
  return (
    <ChartFrame height={230}>
      <LineChart data={points} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="fpr" type="number" domain={[0, 1]} tick={AXIS} axisLine={BASELINE} tickLine={false}
               tickFormatter={(v) => v.toFixed(1)} />
        <YAxis type="number" domain={[0, 1]} tick={AXIS} axisLine={false} tickLine={false} width={38}
               tickFormatter={(v) => v.toFixed(1)} />
        {/* The diagonal is the no-skill baseline: any useful model sits above it. */}
        <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 1, y: 1 }]} stroke="var(--chart-reference)"
                       strokeDasharray="4 4" strokeWidth={1.5} />
        <Tooltip
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const d = payload[0].payload as { fpr: number; tpr: number };
            return <TooltipBox title="Operating point"
                               rows={[["False positive rate", d.fpr.toFixed(3)],
                                      ["True positive rate", d.tpr.toFixed(3)]]} />;
          }}
        />
        <Line type="monotone" dataKey="tpr" stroke="var(--chart-selected)" strokeWidth={2} dot={false}
              isAnimationActive={animate()} animationDuration={700} animationEasing="ease-out" />
      </LineChart>
    </ChartFrame>
  );
}

/* ------------------------------------------------------ residual scatter */

export function PredictionScatter({ points }: { points: { actual: number; predicted: number }[] }) {
  if (!points.length) return null;
  const all = points.flatMap((p) => [p.actual, p.predicted]);
  const min = Math.min(...all);
  const max = Math.max(...all);
  const pad = (max - min) * 0.05 || 1;
  const domain: [number, number] = [min - pad, max + pad];
  const fmt = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(0)}k` : v.toFixed(1));

  return (
    <ChartFrame height={250}>
      <ScatterChart margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis type="number" dataKey="actual" domain={domain} name="Actual" tick={AXIS}
               axisLine={BASELINE} tickLine={false} tickFormatter={fmt} />
        <YAxis type="number" dataKey="predicted" domain={domain} name="Predicted" tick={AXIS}
               axisLine={false} tickLine={false} width={46} tickFormatter={fmt} />
        {/* Perfect prediction lies on y = x; distance from this line is the error. */}
        <ReferenceLine segment={[{ x: domain[0], y: domain[0] }, { x: domain[1], y: domain[1] }]}
                       stroke="var(--chart-reference)" strokeDasharray="4 4" strokeWidth={1.5} />
        <Tooltip
          cursor={{ strokeDasharray: "3 3", stroke: "var(--chart-axis)" }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const d = payload[0].payload as { actual: number; predicted: number };
            return <TooltipBox title="Prediction"
                               rows={[["Actual", metric(d.actual, 2)], ["Predicted", metric(d.predicted, 2)],
                                      ["Error", metric(d.predicted - d.actual, 2)]]} />;
          }}
        />
        <Scatter data={points} fill="var(--chart-1)" fillOpacity={0.55} isAnimationActive={animate()} animationDuration={700} animationEasing="ease-out" />
      </ScatterChart>
    </ChartFrame>
  );
}

/* ------------------------------------------------ confidence breakdown */

export function ConfidenceBreakdownChart({
  components, weights,
}: { components: Record<string, number>; weights: Record<string, number> }) {
  const data = Object.entries(components).map(([key, value]) => ({
    key,
    name: key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
    value,
    weight: weights[key] ?? 0,
    contribution: value * (weights[key] ?? 0),
  }));
  if (!data.length) return null;
  // Yellow: penalties (negative values) and the adversarial (skeptic) component.
  // Red: the measured (empirical) result, the strongest evidence. Ink otherwise.
  const fillFor = (d: { key: string; value: number }) =>
    d.value < 0 || d.key === "adversarial" ? "var(--chart-3)"
      : d.key === "empirical" ? "var(--chart-selected)" : "var(--chart-1)";

  return (
    <ChartFrame height={data.length * 38 + 30}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 48, bottom: 4, left: 4 }} barCategoryGap={8}>
        <CartesianGrid horizontal={false} stroke={GRID} />
        <XAxis type="number" domain={[0, 1]} tick={AXIS} axisLine={BASELINE} tickLine={false}
               tickFormatter={(v) => `${(v * 100).toFixed(0)}%`} />
        <YAxis type="category" dataKey="name" width={130} tick={{ ...AXIS, fontSize: 12, fontFamily: "var(--font-sans)", fill: "var(--ink-800)" }}
               axisLine={BASELINE} tickLine={false} />
        <Tooltip
          cursor={{ fill: "var(--chart-grid)", opacity: 0.4 }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const d = payload[0].payload as { name: string; value: number; weight: number; contribution: number };
            return <TooltipBox title={d.name}
                               rows={[["Component score", percent(d.value)], ["Weight", percent(d.weight, 0)],
                                      ["Contribution", percent(d.contribution)]]} />;
          }}
        />
        <Bar dataKey="value" radius={0} maxBarSize={16} isAnimationActive={animate()} animationDuration={700} animationEasing="ease-out">
          {data.map((entry) => <Cell key={entry.key} fill={fillFor(entry)} />)}
          {/* Show the component score; its weight is in the tooltip. */}
          <LabelList dataKey="value" position="right" offset={10}
                     formatter={(v: number) => v.toFixed(2)}
                     style={LABEL_STYLE} />
        </Bar>
      </BarChart>
    </ChartFrame>
  );
}

/* -------------------------------------------- feature-target association */

export function FeatureAssociationChart({
  relationships,
}: { relationships: { feature: string; statistic: string; value: number; strength: number }[] }) {
  const data = relationships.slice(0, 10);
  if (!data.length) return null;
  return (
    <ChartFrame height={data.length * 30 + 30}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 56, bottom: 4, left: 4 }} barCategoryGap={6}>
        <CartesianGrid horizontal={false} stroke={GRID} />
        <XAxis type="number" domain={[0, 1]} tick={AXIS} axisLine={BASELINE} tickLine={false}
               tickFormatter={(v) => v.toFixed(1)} />
        <YAxis type="category" dataKey="feature" width={140} tick={{ ...AXIS, fontSize: 12 }}
               axisLine={BASELINE} tickLine={false} />
        <Tooltip
          cursor={{ fill: "var(--chart-grid)", opacity: 0.4 }}
          content={({ active, payload }) => {
            if (!active || !payload?.length) return null;
            const d = payload[0].payload as { feature: string; statistic: string; value: number };
            return <TooltipBox title={d.feature}
                               rows={[[d.statistic.replace(/_/g, " "), metric(d.value, 3)]]} />;
          }}
        />
        <Bar dataKey="strength" fill="var(--chart-1)" radius={0} maxBarSize={14} isAnimationActive={animate()} animationDuration={700} animationEasing="ease-out">
          <LabelList dataKey="value" position="right" offset={8}
                     formatter={(v: number) => metric(v, 2)}
                     style={LABEL_STYLE} />
        </Bar>
      </BarChart>
    </ChartFrame>
  );
}
