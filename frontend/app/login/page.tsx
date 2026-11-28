"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState, type FormEvent } from "react";
import { Wordmark } from "@/components/Shell";
import { buttonClass } from "@/components/ui";
import { AltairApiError, api, safeNext } from "@/lib/api";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api.login(email, password);
      router.replace(next);
    } catch (err) {
      setError(err instanceof AltairApiError
        ? `${err.message}${err.remedy ? ` ${err.remedy}` : ""}`
        : String(err));
      setBusy(false);
    }
  }

  const field = "mt-1 block w-full rounded-sm border border-ink-300 bg-elevated px-3 py-2 text-[15px] text-ink-900 " +
    "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink-800";

  return (
    <form onSubmit={submit} className="w-full max-w-sm space-y-5" aria-describedby={error ? "login-error" : undefined}>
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
        <p id="login-error" role="alert" className="bg-[#F7F6F4] px-2 py-1 text-[13px] text-accent-ink">{error}</p>
      )}
      <button type="submit" disabled={busy} className={`${buttonClass("primary")} w-full`}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
      <p className="text-[13px] leading-relaxed text-ink-500">
        Accounts are created by an administrator. There is no public sign-up.
      </p>
    </form>
  );
}

export default function LoginPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-8 bg-surface px-5">
      <Link href="/" aria-label="ALTAIR home"><Wordmark height={24} /></Link>
      <h1 className="font-serif text-[28px] font-semibold text-ink-900">Sign in</h1>
      {/* useSearchParams needs a Suspense boundary for static prerendering. */}
      <Suspense fallback={null}><LoginForm /></Suspense>
    </div>
  );
}
