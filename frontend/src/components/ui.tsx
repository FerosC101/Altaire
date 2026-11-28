import type { ReactNode } from "react";

/*
 * Shared "geometric lab" building blocks. White panels carry a soft 1px stroke
 * (border-line) and no shadow; dividers inside a panel use border-line-soft.
 * Red marks the recommended / selected thing; yellow is a fill only.
 */

/* --------------------------------------------------------------- surfaces */

export function Card({
  children, className = "", padded = true, as: Tag = "div", id,
}: { children: ReactNode; className?: string; padded?: boolean; as?: "div" | "section" | "article"; id?: string }) {
  return (
    <Tag id={id} className={`rounded-md border border-line bg-elevated ${padded ? "p-5" : ""} ${className}`}>
      {children}
    </Tag>
  );
}

export function SectionHeader({
  title, description, action, level = 2, kicker,
}: { title: string; description?: ReactNode; action?: ReactNode; level?: 1 | 2 | 3; kicker?: string }) {
  const sizes = { 1: "text-[17px]", 2: "text-base", 3: "text-[15px]" } as const;
  return (
    <div className="mb-3 flex items-start justify-between gap-4">
      <div className="min-w-0">
        {kicker && <div className="kicker mb-1">{kicker}</div>}
        <h2 className={`${sizes[level]} font-semibold text-ink-900`}>{title}</h2>
        {description && <p className="mt-1 text-[13px] leading-relaxed text-ink-500">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

/** Page-level title block: optional kicker, serif H1, sans lede, right-hand action. */
export function PageTitle({
  title, description, action, kicker, size = "md",
}: { title: ReactNode; description?: ReactNode; action?: ReactNode; kicker?: string; size?: "md" | "lg" }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {kicker && <div className="kicker mb-2">{kicker}</div>}
        <h1 className={`font-serif font-semibold tracking-[-0.01em] text-ink-900 ${
          size === "lg" ? "text-[34px] leading-tight md:text-[44px]" : "text-[32px] leading-tight"}`}>
          {title}
        </h1>
        {description && <p className="mt-1.5 max-w-2xl text-[15px] leading-relaxed text-ink-500">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function Label({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`font-mono text-[11px] uppercase tracking-[0.1em] text-ink-500 ${className}`}>{children}</div>
  );
}

/* ------------------------------------------------------- journal elements */

/** A numbered figure: white panel with the chart, caption underneath. */
export function Figure({
  number, title, caption, children, id, className = "",
}: { number: number; title?: ReactNode; caption?: ReactNode; children: ReactNode; id?: string; className?: string }) {
  return (
    <figure id={id} className={`reveal scroll-mt-24 ${className}`}>
      <div className="rounded-md border border-line bg-elevated px-5 pb-4 pt-5 md:px-7 md:pt-6">
        {title && <div className="mb-3 text-[15px] font-semibold text-ink-900">{title}</div>}
        {children}
      </div>
      <figcaption className="mt-2.5 text-[14px] leading-relaxed text-ink-700">
        <span className="font-mono font-bold text-ink-900">Fig. {number}.</span> {caption}
      </figcaption>
    </figure>
  );
}

/** Caption line above a results table. */
export function TableCaption({ number, children }: { number: number; children: ReactNode }) {
  return (
    <p className="mb-2 text-[14px] leading-relaxed text-ink-700">
      <span className="font-mono font-bold text-ink-900">Table {number}.</span> {children}
    </p>
  );
}

/** White panel with a 4px yellow top edge: citations, decision changes, notes. */
export function Callout({
  children, className = "", title,
}: { children: ReactNode; className?: string; title?: ReactNode }) {
  return (
    <div className={`rounded-md border border-line bg-elevated p-5 ${className}`}>
      {title && <div className="mb-2 flex items-center gap-2 font-mono text-[12px] font-medium uppercase tracking-[0.06em] text-ink-900"><span aria-hidden className="h-[7px] w-[7px] bg-highlight" />{title}</div>}
      {children}
    </div>
  );
}

/** Square footnote marker. Red for the first / critical note, ink otherwise. */
export function NoteMarker({ n, tone = "ink" }: { n: number | string; tone?: "ink" | "red" }) {
  return (
    <span aria-hidden
          className={`inline-flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-[4px] font-mono text-[12px] font-bold text-white ${
            tone === "red" ? "bg-accent" : "bg-ink-800"}`}>
      {n}
    </span>
  );
}

/** Superscript footnote reference pointing at a NoteMarker. */
export function FootRef({ n, href }: { n: number | string; href?: string }) {
  const inner = <sup className="ml-0.5 font-mono text-[0.55em] font-bold text-accent-ink">{n}</sup>;
  return href ? <a href={href} aria-label={`Note ${n}`} className="no-underline hover:underline">{inner}</a> : inner;
}

/** Mono uppercase strip: breadcrumb left, run facts right, 1px ink rule under. */
export function RunStrip({ left, right }: { left: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-line-soft pb-2 font-mono text-[12px] text-ink-500">
      <div className="min-w-0 truncate">{left}</div>
      {right && <div className="flex flex-wrap items-center gap-x-2">{right}</div>}
    </div>
  );
}

/**
 * Collapsible section for secondary detail, so pages lead with the answer and
 * keep the full evidence one click away. Native <details>: keyboard and screen
 * reader support come for free. Stack several inside a `border-t border-ink-800`.
 */
export function Disclosure({
  summary, meta, children, id, defaultOpen = false, className = "",
}: { summary: ReactNode; meta?: ReactNode; children: ReactNode; id?: string; defaultOpen?: boolean; className?: string }) {
  return (
    <details id={id} open={defaultOpen} className={`group scroll-mt-24 border-b border-line-soft ${className}`}>
      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-3.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-800 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-[15px] font-semibold text-ink-900">{summary}</span>
          {meta}
        </span>
        <span aria-hidden className="shrink-0 font-mono text-[18px] leading-none text-ink-600 transition-transform group-open:rotate-45">+</span>
      </summary>
      <div className="pb-5">{children}</div>
    </details>
  );
}

/* ----------------------------------------------------------------- status */

export type Tone = "neutral" | "accent" | "positive" | "caution" | "critical";

const TONE_CLASSES: Record<Tone, string> = {
  neutral: "border-line bg-elevated text-ink-600",
  accent: "border-transparent bg-accent-soft text-accent-ink",
  positive: "border-transparent bg-ink-800 text-white",
  caution: "border-transparent bg-[#F5E3A0] text-ink-900",
  critical: "border-transparent bg-accent-soft text-accent-ink",
};

export function Pill({ children, tone = "neutral", className = "" }: { children: ReactNode; tone?: Tone; className?: string }) {
  return (
    <span className={`inline-flex h-fit items-center gap-1.5 whitespace-nowrap rounded-[4px] border px-1.5 py-0.5 font-mono text-[11px] leading-4 ${TONE_CLASSES[tone]} ${className}`}>
      {children}
    </span>
  );
}

const DOT_COLORS: Record<Tone, string> = {
  neutral: "bg-ink-400",
  accent: "bg-accent",
  positive: "bg-ink-800",
  caution: "bg-highlight",
  critical: "bg-accent",
};

export function StatusDot({
  tone = "neutral", pulse = false, label,
}: { tone?: Tone; pulse?: boolean; label?: string }) {
  return (
    <span role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}
          className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${DOT_COLORS[tone]} ${
            pulse || tone === "accent" ? "animate-pulse-soft" : ""}`} />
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
  // Red is allowed here because the value is >= 24px. No other tone colours text.
  const valueTone = tone === "accent" ? "text-accent" : tone === "critical" ? "text-accent-ink" : "text-ink-900";
  return (
    <div>
      <Label>{label}</Label>
      <div className={`mt-1 font-mono text-[26px] font-medium leading-tight tabular ${valueTone}`}>{value}</div>
      {sub && <div className="mt-1 text-xs text-ink-500">{sub}</div>}
    </div>
  );
}

/** Stats separated by soft vertical rules; pass grid columns via className. */
export function StatGroup({ children, className = "grid-cols-2 sm:grid-cols-4" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`stagger grid gap-y-4 [&>*]:border-line-soft [&>*]:px-4 [&>*]:py-1 sm:[&>*:not(:first-child)]:border-l ${className}`}>
      {children}
    </div>
  );
}

/** Text inputs and selects: white, 1px stroke, 44px touch target, ink focus ring. */
export const inputClass =
  "min-h-[44px] w-full rounded-sm border border-input-line bg-elevated px-3 py-2.5 text-[14px] text-ink-900 " +
  "placeholder:text-ink-400 focus:outline focus:outline-2 focus:outline-offset-0 focus:outline-ink-800";

export function ProgressBar({
  value, tone = "neutral", indeterminate = false, className = "",
}: { value: number; tone?: Tone; indeterminate?: boolean; className?: string }) {
  const fill = { neutral: "bg-ink-800", accent: "bg-accent", positive: "bg-ink-800",
    caution: "bg-highlight", critical: "bg-accent" }[tone];
  return (
    <div className={`relative h-1.5 w-full overflow-hidden rounded-full bg-ink-100 ${className}`}>
      {indeterminate ? (
        <div className={`absolute inset-y-0 w-1/3 ${fill} animate-sweep`} />
      ) : (
        <div className={`h-full ${fill} transition-[width] duration-500 ease-out`}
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
    <div className="flex flex-col items-center justify-center rounded-md border border-dashed border-line bg-surface px-6 py-12 text-center">
      {icon && <div className="mb-3 text-ink-400">{icon}</div>}
      <p className="font-serif text-[18px] font-semibold text-ink-900">{title}</p>
      {description && <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-ink-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = "Something went wrong", message, remedy, onRetry,
}: { title?: string; message: string; remedy?: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-md border border-accent-soft bg-elevated p-4">
      <p className="text-sm font-semibold text-accent-ink">{title}</p>
      <p className="mt-1 text-[13px] leading-relaxed text-ink-700">{message}</p>
      {remedy && <p className="mt-2 text-[13px] leading-relaxed text-ink-500"><span className="font-medium text-ink-700">How to fix: </span>{remedy}</p>}
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-3" onClick={onRetry}>Retry</Button>
      )}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse-soft rounded-none bg-ink-100 ${className}`} />;
}

export function LoadingBlock({ lines = 3 }: { lines?: number }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-live="polite">
      {Array.from({ length: lines }).map((_, i) => (
        <Skeleton key={i} className={`h-3 ${i === lines - 1 ? "w-2/3" : "w-full"}`} />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ table */

/** Booktabs: 2px ink rule top and bottom, 1px ink under the head, no verticals. */
export function Table({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`scroll-thin overflow-x-auto ${className}`}>
      <table className="rows-hover w-full min-w-[520px] border-collapse text-[13px] [&_tbody_tr:last-child_td]:border-b-0">
        {children}
      </table>
    </div>
  );
}

export function Th({ children, align = "left", className = "" }: { children?: ReactNode; align?: "left" | "right"; className?: string }) {
  return (
    <th className={`border-b border-ink-800 py-2.5 pr-4 text-[13px] font-medium text-ink-500 first:pl-1 ${align === "right" ? "text-right" : "text-left"} ${className}`}>
      {children}
    </th>
  );
}

export function Td({ children, align = "left", className = "", mono = false }: { children: ReactNode; align?: "left" | "right"; className?: string; mono?: boolean }) {
  return (
    <td className={`border-b border-line-soft py-2.5 pr-4 text-ink-800 first:pl-1 ${align === "right" ? "text-right" : ""} ${mono ? "tabular" : ""} ${className}`}>
      {children}
    </td>
  );
}

/* ----------------------------------------------------------------- button */

export type ButtonVariant = "primary" | "secondary" | "dark" | "ghost" | "danger";

/** Class string for a button; also used to style links that act as buttons. */
export function buttonClass(variant: ButtonVariant = "primary", size: "sm" | "md" = "md"): string {
  const base = "press inline-flex items-center justify-center gap-1.5 rounded-sm font-sans " +
    "disabled:cursor-not-allowed disabled:opacity-50 " +
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-800";
  const sizes = { sm: "min-h-8 px-2.5 py-1 text-xs font-medium", md: "min-h-[44px] px-4 py-2 text-[14px] font-medium" };
  const variants: Record<ButtonVariant, string> = {
    primary: "bg-accent text-white !font-semibold hover:bg-accent-ink",
    secondary: "border border-input-line bg-elevated text-ink-900 hover:bg-ink-50",
    dark: "bg-ink-800 text-white hover:bg-ink-700",
    ghost: "text-ink-700 hover:bg-ink-100",
    danger: "border border-accent text-accent-ink hover:bg-accent-soft",
  };
  return `${base} ${sizes[size]} ${variants[variant]}`;
}

export function Button({
  children, variant = "primary", size = "md", className = "", ...props
}: { children: ReactNode; variant?: ButtonVariant; size?: "sm" | "md" }
  & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button className={`${buttonClass(variant, size)} ${className}`} {...props}>
      {children}
    </button>
  );
}
