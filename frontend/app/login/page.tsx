"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { AltairApiError, api, safeNext } from "@/lib/api";
import { AGENTS, ARRIVAL_KEY, CONSTELLATION, makeDust, pad, prefersReducedMotion } from "@/lib/constellation";

const DUST = makeDust(40, 11);

/** How long the "ignite" exit plays before navigating (see globals.css). */
const EXIT_MS = 1050;

/* --------------------------------------------------------------- the sky */

/**
 * The landing page's constellation, non-interactive. When `igniting`, a yellow
 * trace runs along the path and each agent lights up in turn, then stays lit;
 * the landing page picks the same sequence up on arrival.
 */
function SignInSky({ igniting }: { igniting: boolean }) {
  return (
    <div className="relative mx-auto w-full max-w-[620px]" style={{ aspectRatio: "6 / 4.4" }}>
      <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
        <polyline className="sky-draw" points={CONSTELLATION} fill="none" stroke="#A9ADB8" strokeWidth={1}
                  vectorEffect="non-scaling-stroke" />
        {igniting && (
          <polyline className="sky-trace" points={CONSTELLATION} fill="none" stroke="#E7BB14" strokeWidth={2}
                    vectorEffect="non-scaling-stroke" style={{ animationDuration: "1s" }} />
        )}
      </svg>
      {AGENTS.map((a, i) => {
        const size = i === AGENTS.length - 1 ? 16 : 11;
        return (
          <span key={a.name} aria-hidden className="sky-pop absolute"
                style={{ left: `${a.x}%`, top: `${a.y}%`, animationDelay: `${0.2 + i * 0.1}s` }}>
            <span className={`absolute left-0 top-0 ${igniting ? "sky-ignite-hold" : ""}`}
                  style={{ width: size, height: size, transform: "translate(-50%,-50%) rotate(45deg)",
                           background: i === 0 ? "#E7BB14" : "#F7F6F4",
                           animationDelay: igniting ? `${0.1 + i * 0.09}s` : undefined }} />
            <span className="absolute left-0 top-3 -translate-x-1/2 font-mono text-[11px] text-[#A9ADB8]">{pad(i + 1)}</span>
          </span>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------- the form */

function SignIn() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.login(email, password);
    } catch (err) {
      setError(err instanceof AltairApiError
        ? `${err.message}${err.remedy ? ` ${err.remedy}` : ""}`
        : String(err));
      setBusy(false);
      return;
    }
    // The landing page continues the transition; other destinations just load.
    if (next === "/") sessionStorage.setItem(ARRIVAL_KEY, "1");
    if (prefersReducedMotion()) {
      router.replace(next);
      return;
    }
    setLeaving(true);
    window.setTimeout(() => router.replace(next), EXIT_MS);
  }

  const field = "mt-1.5 block w-full rounded-sm border border-ink-300 bg-elevated px-3 py-2.5 text-[15px] text-ink-900 " +
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink-800";

  return (
    <div className="flex min-h-screen flex-wrap bg-surface">
      {/* ------------------------------------------------ the sky (left) */}
      <section aria-label="ALTAIR"
               className="relative flex min-h-[340px] flex-[999_1_560px] flex-col justify-between gap-8 overflow-hidden bg-ink-800 px-6 py-8 text-[#F7F6F4] md:min-h-screen md:px-14 md:py-10">
        <div aria-hidden className="sky-fade absolute inset-0">
          {DUST.map((d, i) => (
            <span key={i} className="sky-blink absolute h-0.5 w-0.5 rounded-full bg-[#F7F6F4]"
                  style={{ left: `${d.left}%`, top: `${d.top}%`, animationDelay: `${d.delay}s` }} />
          ))}
        </div>
        <Link href="/" aria-label="ALTAIR home"
              className="drop-in relative self-start font-serif text-[24px] tracking-[0.18em] text-[#F7F6F4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-highlight">
          ALTAIR<span className="text-highlight">.</span>
        </Link>
        <div className="relative hidden md:block"><SignInSky igniting={leaving} /></div>
        <div className="stagger relative max-w-[470px]">
          <div className="font-mono text-[12px] uppercase tracking-[0.14em] text-[#C9CCD4]">Welcome back</div>
          <p className="mt-3 font-serif text-[30px] font-semibold leading-[1.1] md:text-[36px]">
            Your agents kept the notes. Pick up where the evidence left off.
          </p>
        </div>
      </section>

      {/* ------------------------------------------------ the form (right) */}
      <main className="flex flex-[1_1_420px] items-center justify-center px-6 py-12 md:min-h-screen md:px-10">
        <form onSubmit={submit} aria-describedby={error ? "login-error" : undefined}
              className={`page-enter w-full max-w-[360px] space-y-5 transition-[opacity,transform] duration-500 ease-[cubic-bezier(0.25,0.8,0.25,1)] motion-reduce:transition-none ${
                leaving ? "translate-x-4 opacity-0" : ""}`}>
          <h1 className="font-serif text-[36px] font-semibold text-ink-900">Sign in</h1>
          <label className="block text-[14px] font-medium text-ink-800">
            Email
            <input type="email" autoComplete="username" required value={email}
                   onChange={(e) => setEmail(e.target.value)} className={field} />
          </label>
          <label className="block text-[14px] font-medium text-ink-800">
            Password
            <input type="password" autoComplete="current-password" required value={password}
                   onChange={(e) => setPassword(e.target.value)} className={field} />
          </label>
          {error && (
            <p id="login-error" role="alert" className="bg-accent-soft px-2.5 py-1.5 text-[13px] text-accent-ink">{error}</p>
          )}
          <button type="submit" disabled={busy}
                  className="press min-h-[46px] w-full rounded-sm bg-accent text-[15px] font-semibold text-white hover:bg-accent-ink disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-800">
            {leaving ? "Signed in" : busy ? "Signing in…" : "Sign in"}
          </button>
          <p className="border-t border-ink-200 pt-4 text-[14px] leading-relaxed text-ink-500">
            No account yet? An administrator creates accounts for now; self sign-up is coming.
          </p>
        </form>
      </main>
    </div>
  );
}

export default function LoginPage() {
  // useSearchParams needs a Suspense boundary for static prerendering.
  return <Suspense fallback={null}><SignIn /></Suspense>;
}
