"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { api } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Pill, StatusDot } from "./ui";

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: GridIcon },
  { href: "/projects", label: "Projects", icon: LayersIcon },
  { href: "/datasets", label: "Datasets", icon: TableIcon },
  { href: "/experiments", label: "Experiments", icon: FlaskIcon },
  { href: "/reports", label: "Reports", icon: DocIcon },
  { href: "/settings", label: "Settings", icon: GearIcon },
];

export function Wordmark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="inline-flex items-baseline gap-2">
      <span className="text-[15px] font-bold tracking-[0.16em] text-ink-900">ALTAIR</span>
      {!compact && (
        <span className="text-2xs font-medium uppercase tracking-[0.1em] text-ink-400">ML Research</span>
      )}
    </span>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { data: status } = useApi(() => api.getStatus(), []);

  return (
    <div className="flex min-h-screen bg-sunken">
      <aside className="sticky top-0 hidden h-screen w-[212px] shrink-0 flex-col border-r border-line bg-elevated md:flex">
        <div className="flex h-14 items-center px-5">
          <Link href="/" className="transition-opacity hover:opacity-70">
            <Wordmark compact />
          </Link>
        </div>

        <nav className="flex-1 px-3 py-2">
          {NAV.map(({ href, label, icon: Icon }) => {
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={href}
                href={href}
                className={`mb-0.5 flex items-center gap-2.5 rounded px-2.5 py-[7px] text-[13px] font-medium transition-colors ${
                  active ? "bg-accent-soft text-accent-ink" : "text-ink-600 hover:bg-ink-100 hover:text-ink-800"
                }`}
              >
                <Icon />
                {label}
              </Link>
            );
          })}
        </nav>

        {/* The operating mode is always visible: a researcher should never have to
            guess whether an LLM was involved in what they are reading. */}
        <div className="border-t border-line px-4 pb-6 pt-3.5">
          <div className="text-2xs font-semibold uppercase tracking-[0.08em] text-ink-400">Reasoning mode</div>
          <div className="mt-1.5 flex items-center gap-1.5">
            <StatusDot tone={status?.llm.configured ? "accent" : "neutral"} />
            <span className="text-xs font-medium text-ink-700">
              {status?.llm.configured ? "LLM-augmented" : "Deterministic"}
            </span>
          </div>
          <p className="mt-1 text-[11px] leading-snug text-ink-400">
            {status?.llm.configured
              ? `${status.llm.provider} · ${status.llm.model}`
              : "Rule-based agents; no LLM configured"}
          </p>
          {status?.database.using_fallback && (
            <div className="mt-2.5">
              <Pill tone="caution">SQLite fallback</Pill>
            </div>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-4 border-b border-line bg-elevated/85 px-5 backdrop-blur md:px-8">
          <div className="flex items-center gap-3 md:hidden">
            <Link href="/"><Wordmark compact /></Link>
          </div>
          <nav className="flex items-center gap-1 overflow-x-auto md:hidden">
            {NAV.slice(0, 4).map(({ href, label }) => (
              <Link key={href} href={href}
                    className={`rounded px-2 py-1 text-xs ${pathname.startsWith(href) ? "bg-accent-soft text-accent-ink" : "text-ink-500"}`}>
                {label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <Link href="/projects/new"
                  className="rounded bg-accent px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-accent-ink">
              New Project
            </Link>
          </div>
        </header>

        <main className="flex-1 px-5 py-6 md:px-8 md:py-8">
          <div className="mx-auto w-full max-w-[1240px]">{children}</div>
        </main>
      </div>
    </div>
  );
}

/* Inline icons keep the bundle free of an icon dependency. */
function icon(path: ReactNode) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor"
         strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
      {path}
    </svg>
  );
}
function GridIcon() { return icon(<><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /></>); }
function LayersIcon() { return icon(<><path d="M12 2 2 7l10 5 10-5-10-5Z" /><path d="m2 17 10 5 10-5" /><path d="m2 12 10 5 10-5" /></>); }
function TableIcon() { return icon(<><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M3 15h18M9 3v18" /></>); }
function FlaskIcon() { return icon(<><path d="M9 3h6M10 3v6.5L4.5 19a2 2 0 0 0 1.7 3h11.6a2 2 0 0 0 1.7-3L14 9.5V3" /><path d="M7 15h10" /></>); }
function DocIcon() { return icon(<><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" /><path d="M14 2v6h6M9 13h6M9 17h4" /></>); }
function GearIcon() { return icon(<><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.6 1.6 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.6 1.6 0 0 0-1.8-.3 1.6 1.6 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1A1.6 1.6 0 0 0 9 19.4a1.6 1.6 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.6 1.6 0 0 0 .3-1.8 1.6 1.6 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.6 1.6 0 0 0 4.6 9a1.6 1.6 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.6 1.6 0 0 0 1.8.3H9a1.6 1.6 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.6 1.6 0 0 0 1 1.5 1.6 1.6 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.6 1.6 0 0 0-.3 1.8V9a1.6 1.6 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.6 1.6 0 0 0-1.5 1Z" /></>); }
