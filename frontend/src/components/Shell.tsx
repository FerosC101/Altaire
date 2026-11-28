"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, redirectToLogin, type User } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import type { SystemStatus } from "@/lib/types";
import { buttonClass } from "./ui";

const NAV = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/projects", label: "Projects" },
  { href: "/datasets", label: "Datasets" },
  { href: "/experiments", label: "Experiments" },
  { href: "/reports", label: "Reports" },
];

export function Wordmark({ height = 20 }: { height?: number }) {
  // native aspect ratio of the file ≈ 6.14 : 1
  return (
    <Image src="/brand/altair-wordmark.png" alt="ALTAIR" height={height}
           width={Math.round(height * 6.14)} priority />
  );
}

/** Decorative star: sits at the far right of the header, never next to the wordmark. */
export function BrandStar({ size = 28 }: { size?: number }) {
  return <Image src="/brand/altair-star.png" alt="" aria-hidden width={size} height={size} className="star" />;
}

function initials(user: User): string {
  const source = user.display_name.trim() || user.email;
  const parts = source.split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : source.slice(0, 2);
  return letters.toUpperCase();
}

/* ---------------------------------------------------------------- account */

/**
 * The star is the account button. Opening the menu cross-fades it to the
 * inverted star; all star images share identical framing so only the colours
 * change. `tone` picks the variant: "light" for the white app header (navy
 * star → yellow star), "dark" for the night-sky landing header (v3 off-white
 * star → v4 yellow star, and a yellow offset shadow that stays visible on navy).
 */
const TONES = {
  light: {
    idle: "/brand/altair-star.png",
    active: "/brand/altair-star-active.png",
    focus: "focus-visible:outline-ink-800",
    shadowOpen: "shadow-[6px_6px_0_var(--ink-800)]",
    shadowClosed: "shadow-[0_0_0_var(--ink-800)]",
  },
  dark: {
    idle: "/brand/altair-star-v3.png",
    active: "/brand/altair-star-v4.png",
    focus: "focus-visible:outline-highlight",
    shadowOpen: "shadow-[6px_6px_0_var(--highlight)]",
    shadowClosed: "shadow-[0_0_0_var(--highlight)]",
  },
} as const;

export function AccountMenu({ user, tone = "light" }: { user: User; tone?: keyof typeof TONES }) {
  const theme = TONES[tone];
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();

  useEffect(() => setOpen(false), [pathname]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        button.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function signOut() {
    setSigningOut(true);
    try {
      await api.logout();
    } finally {
      window.location.assign("/");
    }
  }

  return (
    <div ref={root} className="relative">
      <button ref={button} type="button" onClick={() => setOpen((v) => !v)}
              aria-haspopup="menu" aria-expanded={open} aria-controls="account-menu"
              aria-label={`Account: ${user.display_name || user.email}`}
              className={`relative flex h-11 w-11 items-center justify-center rounded-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${theme.focus}`}>
        <Image src={theme.idle} alt="" aria-hidden width={30} height={30}
               className={`absolute transition-opacity duration-[280ms] ease-[cubic-bezier(0.25,0.8,0.25,1)] motion-reduce:transition-none ${open ? "opacity-0" : "opacity-100"}`} />
        <Image src={theme.active} alt="" aria-hidden width={30} height={30}
               className={`absolute transition-opacity duration-[280ms] ease-[cubic-bezier(0.25,0.8,0.25,1)] motion-reduce:transition-none ${open ? "opacity-100" : "opacity-0"}`} />
      </button>

      {/* Always mounted so it can animate both ways. While closed it is
          `invisible`, which also takes it out of the accessibility tree and tab
          order. A transitioned `visibility` stays visible for the whole fade in
          either direction, so the menu never vanishes mid-animation. It grows out
          of the star (top-right origin) and its offset shadow slides into place. */}
      <div id="account-menu" role="menu" aria-label="Account"
           className={`absolute right-0 top-[calc(100%+12px)] z-30 w-[280px] origin-top-right border-2 border-ink-800 bg-elevated
                       transition-[opacity,transform,box-shadow,visibility] duration-[280ms] ease-[cubic-bezier(0.25,0.8,0.25,1)] motion-reduce:transition-none ${
             open
               ? `visible translate-y-0 scale-100 opacity-100 ${theme.shadowOpen}`
               : `invisible -translate-y-2 scale-95 opacity-0 ${theme.shadowClosed}`
           }`}>
        <div className="flex items-center gap-3 p-4">
          <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ink-800 text-[14px] font-semibold text-white">
            {initials(user)}
          </span>
          <div className="min-w-0">
            <div className="truncate text-[15px] font-semibold text-ink-900">{user.display_name || user.email}</div>
            <div className="truncate text-[13px] text-ink-500" title={user.email}>{user.email}</div>
          </div>
        </div>
        {user.is_admin && (
          <div className="px-4 pb-3">
            <span className="border border-ink-300 px-1.5 py-0.5 font-mono text-[11px] uppercase tracking-[0.1em] text-ink-600">
              Administrator
            </span>
          </div>
        )}
        <div className="flex flex-col border-t border-ink-200">
          <Link href="/settings" role="menuitem"
                className="px-4 py-3 text-[14px] text-ink-900 hover:bg-ink-50 focus-visible:bg-ink-50 focus-visible:outline-none">
            Settings
          </Link>
          <button type="button" role="menuitem" onClick={signOut} disabled={signingOut}
                  className="min-h-11 border-t border-ink-200 px-4 py-3 text-left text-[14px] text-accent-ink hover:bg-accent-soft focus-visible:bg-accent-soft focus-visible:outline-none disabled:opacity-60">
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------ status dock */

function DockItem({ label, detail, children, flagged = false }: {
  label: string; detail: string; children: ReactNode; flagged?: boolean;
}) {
  return (
    <div className="group relative">
      <button type="button" aria-label={`${label}. ${detail}`}
              className={`flex h-11 w-11 items-center justify-center rounded-full border-2 border-ink-800 text-ink-800 shadow-[2px_2px_0_var(--ink-800)] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-800 ${
                flagged ? "bg-highlight" : "bg-elevated hover:bg-ink-50"}`}>
        {children}
      </button>
      {/* Visual label only; the button's aria-label carries the same text. */}
      <span aria-hidden
            className="pointer-events-none invisible absolute right-[calc(100%+12px)] top-1/2 z-30 w-max max-w-[260px] -translate-y-1/2 bg-ink-800 px-3 py-2 text-[13px] leading-snug text-white opacity-0 transition-opacity duration-150 group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100 motion-reduce:transition-none">
        <span className="block font-semibold">{label}</span>
        <span className="block text-ink-100">{detail}</span>
      </span>
    </div>
  );
}

/** System status as floating icons in the bottom-right corner; labels open to the left. */
function StatusDock({ status }: { status: SystemStatus | null }) {
  if (!status) return null;
  const llm = status.llm.configured;
  const fallback = status.database.using_fallback;
  return (
    <aside aria-label="System status" className="fixed bottom-5 right-5 z-20 flex flex-col gap-2.5 md:bottom-6 md:right-6">
      <DockItem
        label={llm ? `LLM reasoning · ${status.llm.provider}` : "Deterministic reasoning"}
        detail={llm
          ? `Agents are augmented by ${status.llm.provider}${status.llm.model ? ` (${status.llm.model})` : ""}.`
          : "Rule-based agents; no LLM is configured."}>
        <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
             strokeLinecap="round" strokeLinejoin="round">
          <rect x="4" y="4" width="16" height="16" rx="2" /><path d="M9 9h6v6H9z" />
          <path d="M9 1v3M15 1v3M9 20v3M15 20v3M1 9h3M1 15h3M20 9h3M20 15h3" />
        </svg>
      </DockItem>
      <DockItem
        label={fallback ? "SQLite fallback" : "PostgreSQL"}
        detail={fallback ? "PostgreSQL is unreachable, so data is in a local SQLite file." : "Connected to the primary database."}
        flagged={fallback}>
        <svg aria-hidden width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
             strokeLinecap="round" strokeLinejoin="round">
          <ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5" />
          <path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" />
        </svg>
      </DockItem>
    </aside>
  );
}

/* ------------------------------------------------------------------ shell */

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { data: session, error: sessionError } = useApi(() => api.me(), []);
  // Status is fetched only once signed in (it is a protected route).
  const { data: status } = useApi(() => api.getStatus(), [Boolean(session)], { immediate: Boolean(session) });

  useEffect(() => {
    if (sessionError?.status === 401) redirectToLogin();
  }, [sessionError]);

  return (
    <div className="min-h-screen bg-surface">
      <header className="sticky top-0 z-20 border-b-2 border-ink-800 bg-elevated">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-x-9 gap-y-0 px-5 py-2.5 md:px-10">
          <Link href="/" aria-label="ALTAIR home"
                className="shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink-800">
            <Wordmark height={20} />
          </Link>

          <nav aria-label="Main"
               className="scroll-thin order-last -mx-5 flex w-[calc(100%+2.5rem)] overflow-x-auto px-2 md:order-none md:mx-0 md:w-auto md:flex-1 md:px-0">
            {NAV.map(({ href, label }) => {
              const active = pathname === href || pathname.startsWith(`${href}/`);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={`shrink-0 border-b-2 px-3.5 py-3 text-[15px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-800 ${
                    active ? "underline-draw border-transparent font-semibold text-ink-900" : "border-transparent text-ink-500 hover:text-ink-900"
                  }`}
                >
                  {label}
                </Link>
              );
            })}
          </nav>

          <div className="ml-auto flex items-center gap-4">
            <Link href="/projects/new" className={`${buttonClass("primary")} text-[15px]`}>
              New project
            </Link>
            {session && <AccountMenu user={session.user} />}
          </div>
        </div>
      </header>

      {session && <StatusDock status={status} />}

      {/* Re-keyed only when the top-level section changes, so project tabs and
          their data are not remounted. The bottom padding lets the last row of
          content scroll clear of the status dock. */}
      <main key={pathname.split("/")[1] ?? ""}
            className="page-enter mx-auto w-full max-w-[1280px] px-5 pb-36 pt-10 md:px-10">
        {/* Pages render only once the session is confirmed, so a signed-out
            visitor is redirected instead of seeing a page full of errors. */}
        {session ? children : sessionError && sessionError.status !== 401 ? (
          <p role="alert" className="text-[14px] text-accent-ink">
            {sessionError.message}{sessionError.remedy ? ` ${sessionError.remedy}` : ""}
          </p>
        ) : (
          <p className="text-[14px] text-ink-500">Checking your session…</p>
        )}
      </main>
    </div>
  );
}
