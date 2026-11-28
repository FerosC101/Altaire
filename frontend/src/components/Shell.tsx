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
  // Text wordmark in the display face; inherits colour so it works on paper and navy.
  return (
    <span className="font-serif font-bold leading-none tracking-[0.08em]" style={{ fontSize: Math.round(height * 0.95) }}>
      ALTAIR
    </span>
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
 * Account button: the person's initials in a circle. `tone` picks the variant
 * for the white app header ("light") or the navy landing header ("dark").
 */
const TONES = {
  light: {
    button: "border border-input-line bg-surface text-ink-900 hover:bg-ink-50",
    open: "bg-ink-800 text-white border-ink-800",
    focus: "focus-visible:outline-ink-800",
  },
  dark: {
    button: "border border-[#4A5578] bg-transparent text-[#F7F6F4] hover:bg-white/10",
    open: "bg-[#F7F6F4] text-ink-900 border-[#F7F6F4]",
    focus: "focus-visible:outline-highlight",
  },
} as const;

export function AccountMenu({ user, tone = "light", status = null }: {
  user: User; tone?: keyof typeof TONES; status?: SystemStatus | null;
}) {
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
              className={`flex h-10 w-10 items-center justify-center rounded-full text-[13px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${theme.focus} ${
                open ? theme.open : theme.button}`}>
        {initials(user)}
      </button>

      {/* Always mounted so it can fade both ways; `invisible` while closed also
          removes it from the accessibility tree and tab order. */}
      <div id="account-menu" role="menu" aria-label="Account"
           className={`absolute right-0 top-[calc(100%+8px)] z-30 w-[300px] origin-top-right rounded-md border border-line bg-elevated shadow-menu
                       transition-[opacity,transform,visibility] duration-200 ease-out motion-reduce:transition-none ${
             open ? "visible translate-y-0 opacity-100" : "invisible -translate-y-1 opacity-0"
           }`}>
        <div className="p-4">
          <div className="truncate text-[15px] font-semibold text-ink-900">{user.display_name || user.email}</div>
          <div className="truncate text-[13px] text-ink-500" title={user.email}>{user.email}</div>
          {user.is_admin && <div className="mt-2 font-mono text-[11px] text-ink-500">administrator</div>}
        </div>
        {status && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border-t border-line-soft px-4 py-3 text-[13px]">
            <dt className="text-ink-500">Database</dt>
            <dd className={`text-right ${status.database.using_fallback ? "text-accent-ink" : "text-ink-900"}`}>
              {status.database.using_fallback ? "SQLite fallback" : "PostgreSQL"}
            </dd>
            <dt className="text-ink-500">Agents</dt>
            <dd className="truncate text-right font-mono text-[12px] text-ink-900"
                title={status.llm.configured && status.llm.model ? status.llm.model : undefined}>
              {status.llm.configured ? `${status.llm.provider}` : "deterministic"}
            </dd>
          </dl>
        )}
        <div className="flex flex-col border-t border-line-soft py-1">
          <Link href="/settings" role="menuitem"
                className="px-4 py-2.5 text-[14px] text-ink-900 hover:bg-ink-50 focus-visible:bg-ink-50 focus-visible:outline-none">
            Settings
          </Link>
          <button type="button" role="menuitem" onClick={signOut} disabled={signingOut}
                  className="min-h-10 px-4 py-2.5 text-left text-[14px] text-accent-ink hover:bg-accent-soft focus-visible:bg-accent-soft focus-visible:outline-none disabled:opacity-60">
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </div>
    </div>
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
      <header className="sticky top-0 z-20 border-b border-line-soft bg-elevated">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-x-8 gap-y-0 px-5 md:px-8">
          <Link href="/dashboard" aria-label="ALTAIR dashboard"
                className="flex min-h-[60px] shrink-0 items-center text-ink-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink-800">
            <Wordmark height={19} />
          </Link>

          <nav aria-label="Main"
               className="scroll-thin order-last -mx-5 flex w-[calc(100%+2.5rem)] gap-6 overflow-x-auto px-5 md:order-none md:mx-0 md:w-auto md:flex-1 md:self-stretch md:px-0">
            {NAV.map(({ href, label }) => {
              const active = pathname === href || pathname.startsWith(`${href}/`);
              return (
                <Link
                  key={href}
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-[48px] shrink-0 items-center text-[15px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ink-800 ${
                    active ? "font-semibold text-ink-900 shadow-[inset_0_-2px_0_var(--ink-800)]" : "text-ink-500 hover:text-ink-900"
                  }`}
                >
                  {label}
                </Link>
              );
            })}
          </nav>

          <div className="ml-auto flex items-center gap-3">
            <Link href="/projects/new" className={`${buttonClass("primary")} !min-h-10 text-[14px]`}>
              New study
            </Link>
            {session && <AccountMenu user={session.user} status={status} />}
          </div>
        </div>
      </header>

      {/* PostgreSQL unreachable: say so plainly instead of hiding it in an icon. */}
      {status?.database.using_fallback && (
        <div role="status" className="border-b border-line-soft bg-[#FBF3D6] px-5 py-2 text-center text-[13px] text-ink-900">
          PostgreSQL is unreachable, so ALTAIR is saving to a local SQLite file for now.
        </div>
      )}

      {/* Re-keyed only when the top-level section changes, so project stages and
          their data are not remounted. */}
      <main key={pathname.split("/")[1] ?? ""}
            className="page-enter mx-auto w-full max-w-[1280px] px-5 pb-24 pt-9 md:px-8">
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
