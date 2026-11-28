"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api, redirectToLogin } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Pill, StatusDot, buttonClass } from "./ui";

const NAV = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/projects", label: "Projects" },
  { href: "/datasets", label: "Datasets" },
  { href: "/experiments", label: "Experiments" },
  { href: "/reports", label: "Reports" },
  { href: "/settings", label: "Settings" },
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

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { data: session, error: sessionError } = useApi(() => api.me(), []);
  const { data: status } = useApi(() => api.getStatus(), []);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    if (sessionError?.status === 401) redirectToLogin();
  }, [sessionError]);

  async function signOut() {
    setSigningOut(true);
    try {
      await api.logout();
    } finally {
      window.location.assign("/login");
    }
  }

  // The operating mode is always visible: a researcher should never have to
  // guess whether an LLM was involved in what they are reading.
  const llm = status?.llm.configured;
  const modeShort = status ? (llm ? `LLM · ${status.llm.provider}` : "Deterministic") : "…";
  const modeFull = status
    ? (llm ? `LLM-augmented reasoning: ${status.llm.provider}${status.llm.model ? ` · ${status.llm.model}` : ""}`
           : "Deterministic reasoning: rule-based agents, no LLM configured")
    : "Loading reasoning mode";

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

          <div className="star-hover ml-auto flex items-center gap-4">
            <div className="flex items-center gap-2" title={modeFull}>
              <StatusDot tone={llm ? "positive" : "neutral"} label={modeFull} />
              <span className="hidden font-mono text-[11px] uppercase tracking-[0.1em] text-ink-600 md:inline">
                {modeShort}
              </span>
              {status?.database.using_fallback && <Pill tone="caution">SQLite fallback</Pill>}
            </div>
            <Link href="/projects/new" className={`${buttonClass("primary")} text-[15px]`}>
              New project
            </Link>
            {session && (
              <div className="flex items-center gap-2">
                <span className="hidden max-w-[16ch] truncate text-[13px] text-ink-600 lg:inline"
                      title={session.user.email}>
                  {session.user.display_name || session.user.email}
                </span>
                <button type="button" onClick={signOut} disabled={signingOut}
                        className={buttonClass("ghost", "sm")}>
                  {signingOut ? "Signing out…" : "Sign out"}
                </button>
              </div>
            )}
            <BrandStar />
          </div>
        </div>
      </header>

      {/* Re-keyed only when the top-level section changes, so project tabs and
          their data are not remounted. */}
      <main key={pathname.split("/")[1] ?? ""} className="page-enter mx-auto w-full max-w-[1280px] px-5 pb-16 pt-10 md:px-10">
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
