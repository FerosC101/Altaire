import type { ReactNode } from "react";

/* --------------------------------------------------------------- surfaces */

export function Card({
  children, className = "", padded = true, as: Tag = "div",
}: { children: ReactNode; className?: string; padded?: boolean; as?: "div" | "section" | "article" }) {
  return (
    <Tag className={`rounded-lg border border-line bg-elevated shadow-card ${padded ? "p-5" : ""} ${className}`}>
      {children}
    </Tag>
  );
}

export function SectionHeader({
  title, description, action, level = 2,
}: { title: string; description?: ReactNode; action?: ReactNode; level?: 1 | 2 | 3 }) {
  const sizes = { 1: "text-xl", 2: "text-base", 3: "text-sm" } as const;
  return (
    <div className="mb-3 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h2 className={`${sizes[level]} font-semibold tracking-tight text-ink-900`}>{title}</h2>
        {description && <p className="mt-1 text-[13px] leading-relaxed text-ink-500">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function Label({ children }: { children: ReactNode }) {
  return (
    <div className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">{children}</div>
  );
}

/* ----------------------------------------------------------------- status */

export type Tone = "neutral" | "accent" | "positive" | "caution" | "critical";

const TONE_CLASSES: Record<Tone, string> = {
  neutral: "bg-ink-100 text-ink-600 border-ink-200",
  accent: "bg-accent-soft text-accent-ink border-transparent",
  positive: "bg-[color-mix(in_srgb,var(--positive)_12%,transparent)] text-positive border-transparent",
  caution: "bg-[color-mix(in_srgb,var(--caution)_14%,transparent)] text-caution border-transparent",
  critical: "bg-[color-mix(in_srgb,var(--critical)_12%,transparent)] text-critical border-transparent",
};

export function Pill({ children, tone = "neutral", className = "" }: { children: ReactNode; tone?: Tone; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-2xs font-semibold uppercase tracking-[0.06em] ${TONE_CLASSES[tone]} ${className}`}>
      {children}
    </span>
  );
}

const DOT_COLORS: Record<Tone, string> = {
  neutral: "bg-ink-400",
  accent: "bg-accent",
  positive: "bg-positive",
  caution: "bg-caution",
  critical: "bg-critical",
};

export function StatusDot({ tone = "neutral", pulse = false }: { tone?: Tone; pulse?: boolean }) {
  return (
    <span className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${DOT_COLORS[tone]} ${pulse ? "animate-pulse-soft" : ""}`} />
  );
}

export function statusTone(status: string | null | undefined): Tone {
  switch (status) {
    case "complete": case "profiled": case "validated": case "PASS": return "positive";
    case "failed": case "REJECT": case "critical": return "critical";
    case "partial": case "revised": case "caution": return "caution";
    case "analyzing": case "experimenting": case "reflecting": case "profiling":
    case "running": case "queued": return "accent";
    default: return "neutral";
  }
}

export function severityTone(severity: string | null | undefined): Tone {
  switch (severity) {
    case "high": return "critical";
    case "medium": return "caution";
    case "low": return "neutral";
    default: return "neutral";
  }
}

/* ------------------------------------------------------------------ stats */

export function Stat({
  label, value, sub, tone = "neutral",
}: { label: string; value: ReactNode; sub?: ReactNode; tone?: Tone }) {
  const valueTone = tone === "neutral" ? "text-ink-900" : `text-${tone}`;
  return (
    <div>
      <Label>{label}</Label>
      <div className={`mt-1.5 text-2xl font-semibold tracking-tight tabular ${valueTone}`}>{value}</div>
      {sub && <div className="mt-1 text-xs text-ink-500">{sub}</div>}
    </div>
  );
}

export function ProgressBar({
  value, tone = "accent", indeterminate = false, className = "",
}: { value: number; tone?: Tone; indeterminate?: boolean; className?: string }) {
  const fill = { neutral: "bg-ink-400", accent: "bg-accent", positive: "bg-positive",
    caution: "bg-caution", critical: "bg-critical" }[tone];
  return (
    <div className={`relative h-1.5 w-full overflow-hidden rounded-full bg-ink-100 ${className}`}>
      {indeterminate ? (
        <div className={`absolute inset-y-0 w-1/3 rounded-full ${fill} animate-sweep`} />
      ) : (
        <div className={`h-full rounded-full ${fill} transition-[width] duration-500 ease-out`}
             style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ states */

export function EmptyState({
  title, description, action, icon,
}: { title: string; description?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-line px-6 py-12 text-center">
      {icon && <div className="mb-3 text-ink-300">{icon}</div>}
      <p className="text-sm font-medium text-ink-700">{title}</p>
      {description && <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-ink-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = "Something went wrong", message, remedy, onRetry,
}: { title?: string; message: string; remedy?: string; onRetry?: () => void }) {
  return (
    <div className="rounded-lg border border-[color-mix(in_srgb,var(--critical)_30%,var(--line))] bg-[color-mix(in_srgb,var(--critical)_5%,transparent)] p-4">
      <p className="text-sm font-semibold text-critical">{title}</p>
      <p className="mt-1 text-[13px] leading-relaxed text-ink-700">{message}</p>
      {remedy && <p className="mt-2 text-[13px] leading-relaxed text-ink-500"><span className="font-medium text-ink-600">How to fix: </span>{remedy}</p>}
      {onRetry && (
        <button onClick={onRetry} className="mt-3 rounded border border-line bg-elevated px-2.5 py-1 text-xs font-medium text-ink-700 hover:bg-ink-50">
          Retry
        </button>
      )}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse-soft rounded bg-ink-100 ${className}`} />;
}

export function LoadingBlock({ lines = 3 }: { lines?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} className={`h-3 ${i === lines - 1 ? "w-2/3" : "w-full"}`} />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ table */

export function Table({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`scroll-thin -mx-1 overflow-x-auto px-1 ${className}`}>
      <table className="w-full min-w-[520px] border-collapse text-[13px]">{children}</table>
    </div>
  );
}

export function Th({ children, align = "left", className = "" }: { children?: ReactNode; align?: "left" | "right"; className?: string }) {
  return (
    <th className={`border-b border-line pb-2 pr-4 text-2xs font-semibold uppercase tracking-[0.07em] text-ink-400 ${align === "right" ? "text-right" : "text-left"} ${className}`}>
      {children}
    </th>
  );
}

export function Td({ children, align = "left", className = "", mono = false }: { children: ReactNode; align?: "left" | "right"; className?: string; mono?: boolean }) {
  return (
    <td className={`border-b border-line py-2.5 pr-4 text-ink-700 ${align === "right" ? "text-right" : ""} ${mono ? "tabular" : ""} ${className}`}>
      {children}
    </td>
  );
}

/* ----------------------------------------------------------------- button */

export function Button({
  children, variant = "primary", size = "md", className = "", ...props
}: { children: ReactNode; variant?: "primary" | "secondary" | "ghost" | "danger"; size?: "sm" | "md" }
  & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const base = "inline-flex items-center justify-center gap-1.5 rounded font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50";
  const sizes = { sm: "px-2.5 py-1 text-xs", md: "px-3.5 py-2 text-[13px]" };
  const variants = {
    primary: "bg-accent text-white hover:bg-accent-ink",
    secondary: "border border-line bg-elevated text-ink-700 hover:bg-ink-50",
    ghost: "text-ink-600 hover:bg-ink-100",
    danger: "border border-[color-mix(in_srgb,var(--critical)_35%,var(--line))] text-critical hover:bg-[color-mix(in_srgb,var(--critical)_8%,transparent)]",
  };
  return (
    <button className={`${base} ${sizes[size]} ${variants[variant]} ${className}`} {...props}>
      {children}
    </button>
  );
}
