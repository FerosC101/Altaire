"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { AltairApiError, api, safeNext } from "@/lib/api";
import { ARRIVAL_KEY, prefersReducedMotion } from "@/lib/constellation";
import { STEP_NAMES } from "@/components/StepTracker";

/** How long the form fades out before navigating. */
const EXIT_MS = 320;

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

  const field = "mt-1.5 block min-h-[44px] w-full rounded-sm border border-input-line bg-elevated px-3 py-2.5 text-[15px] text-ink-900 " +
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink-800";

  return (
    <div className="flex min-h-screen flex-wrap bg-surface">
      {/* ------------------------------------------------ the form (left) */}
      <main className="flex flex-[1_1_480px] items-center justify-center px-6 py-12 md:min-h-screen md:px-10">
        <div className={`page-enter w-full max-w-[380px] transition-[opacity,transform] duration-300 ease-out motion-reduce:transition-none ${
          leaving ? "-translate-y-1 opacity-0" : ""}`}>
          <Link href="/" aria-label="ALTAIR home"
                className="font-serif text-[20px] font-bold tracking-[0.08em] text-ink-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink-800">
            ALTAIR
          </Link>
          <h1 className="mt-7 font-serif text-[30px] font-semibold tracking-[-0.015em] text-ink-900">Sign in</h1>
          <p className="mt-1.5 text-[15px] text-ink-600">Use the account your administrator created for you.</p>

          <form onSubmit={submit} aria-describedby={error ? "login-error" : undefined} className="mt-7 space-y-[18px]">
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
              <p id="login-error" role="alert" className="rounded-sm bg-accent-soft px-2.5 py-1.5 text-[13px] text-accent-ink">{error}</p>
            )}
            <button type="submit" disabled={busy}
                    className="press min-h-[44px] w-full rounded-sm bg-ink-800 text-[15px] font-semibold text-white hover:bg-ink-700 disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-800">
              {leaving ? "Signed in" : busy ? "Signing in…" : "Sign in"}
            </button>
          </form>
          <p className="mt-7 text-[14px] leading-relaxed text-ink-500">
            No account? There&rsquo;s no public sign-up. Ask whoever runs ALTAIR for your team.
          </p>
        </div>
      </main>

      {/* ------------------------------------------------ how it works (right) */}
      <aside aria-label="How ALTAIR works"
             className="flex min-h-[340px] flex-[1_1_480px] flex-col justify-center gap-7 bg-ink-800 px-8 py-12 text-[#F7F6F4] md:min-h-screen md:px-14">
        <p className="max-w-[460px] font-serif text-[26px] font-medium leading-[1.3] tracking-[-0.01em]">
          Upload a dataset. ALTAIR picks a model, then shows every step it took to get there.
        </p>
        <ol className="grid max-w-[460px] grid-cols-2 gap-x-8">
          {STEP_NAMES.map((name, i) => (
            <li key={name} className="flex items-baseline gap-3 border-t border-[#39446A] py-2.5 text-[15px]">
              <span className={`font-mono text-[12px] ${i === 4 ? "text-[#F29D90]" : i === 6 ? "text-[#F0CC4A]" : "text-[#B9BDC8]"}`}>
                {String(i + 1).padStart(2, "0")}
              </span>
              {name}
            </li>
          ))}
        </ol>
      </aside>
    </div>
  );
}

export default function LoginPage() {
  // useSearchParams needs a Suspense boundary for static prerendering.
  return <Suspense fallback={null}><SignIn /></Suspense>;
}
