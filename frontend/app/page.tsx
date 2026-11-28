"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, AltairApiError } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { AccountMenu, BrandStar, Wordmark } from "@/components/Shell";
import { StatusDot, buttonClass } from "@/components/ui";
import { Reveal } from "@/components/motion";
import { AGENTS, ARRIVAL_KEY, CONSTELLATION, makeDust, pad, prefersReducedMotion } from "@/lib/constellation";

/* One step per agent, in the same order as the constellation above. */
const PIPELINE = [
  { name: "Upload & profile", agent: "Dataset Analyst", detail: "Your CSV is stored as untrusted input, never executed, then profiled: types, missingness, cardinality, correlation, outliers and leakage risks, all measured deterministically." },
  { name: "Identify task", agent: "Task Classifier", detail: "Binary, multiclass or regression, with a confidence and the reason behind it." },
  { name: "Candidates", agent: "Algorithm Selection", detail: "Algorithms scored against the data profile by explicit rules, with a justification for each." },
  { name: "Research", agent: "Research Agent", detail: "Strengths, weaknesses, preprocessing needs and the right library for every candidate." },
  { name: "Challenge", agent: "Skeptic", detail: "An adversarial agent attacks the leading recommendation and can reject it outright." },
  { name: "Experiment", agent: "Experiment Agent", detail: "Every candidate trained on the same splits and seed, cross-validated, then tested on held-out data." },
  { name: "Reflect", agent: "Self-Reflection", detail: "Was the recommendation actually supported? If not, ALTAIR revises it and runs again." },
];

const DUST = makeDust(28, 7);

const TOUR_MS = 2800;
const ARRIVAL_MS = 3400;

export default function LandingPage() {
  const router = useRouter();
  const { data: status } = useApi(() => api.getStatus(), []);
  // The landing page is public: a 401 here just means "show Sign in".
  const { data: session, error: sessionError } = useApi(() => api.me(), []);
  const signedOut = sessionError?.status === 401;
  const [demoState, setDemoState] = useState<"idle" | "loading" | "error">("idle");
  const [demoError, setDemoError] = useState<string>("");
  // One index drives both the constellation and the pipeline: step n is agent n.
  const [active, setActive] = useState(0);
  const [touring, setTouring] = useState(true);
  // True for a few seconds right after signing in: the constellation replays the
  // sign-in page's "ignite" (yellow trace, agents lighting 01 → 07) and the
  // caption welcomes the user. Read once; the flag is set by /login.
  const [arrival, setArrival] = useState(false);
  // Stays true after the arrival so the line's entrance draw does not replay.
  const [fromSignIn, setFromSignIn] = useState(false);

  // Self-running tour of the pipeline; off for reduced motion, pausable, and
  // stopped as soon as someone picks a step.
  useEffect(() => {
    if (prefersReducedMotion()) setTouring(false);
    if (sessionStorage.getItem(ARRIVAL_KEY)) {
      sessionStorage.removeItem(ARRIVAL_KEY);
      if (!prefersReducedMotion()) {
        setFromSignIn(true);
        setArrival(true);
      }
    }
  }, []);
  // Its own effect so React's dev double-invoke cannot strand `arrival` on.
  useEffect(() => {
    if (!arrival) return;
    const id = window.setTimeout(() => setArrival(false), ARRIVAL_MS);
    return () => window.clearTimeout(id);
  }, [arrival]);
  useEffect(() => {
    if (!touring || arrival) return;
    const id = setInterval(() => setActive((s) => (s + 1) % PIPELINE.length), TOUR_MS);
    return () => clearInterval(id);
  }, [touring, arrival]);

  async function openDemo() {
    setDemoState("loading");
    setDemoError("");
    try {
      const project = await api.createDemo();
      router.push(`/projects/${project.id}/agents`);
    } catch (err) {
      // The landing page is public; the demo belongs to a signed-in user.
      if (err instanceof AltairApiError && err.status === 401) {
        router.push("/login?next=/");
        return;
      }
      setDemoState("error");
      setDemoError(err instanceof AltairApiError
        ? `${err.message}${err.remedy ? ` — ${err.remedy}` : ""}`
        : String(err));
    }
  }

  const pick = (i: number) => { setActive(i); setTouring(false); };
  const agent = AGENTS[active];
  const current = PIPELINE[active];

  return (
    <div className="min-h-screen bg-surface">
      {/* ================================================ act 1: the sky */}
      <section className="relative overflow-hidden bg-ink-800 text-[#F7F6F4]">
        <div aria-hidden className="sky-fade absolute inset-0">
          {DUST.map((d, i) => (
            <span key={i} className="sky-blink absolute h-0.5 w-0.5 rounded-full bg-[#F7F6F4]"
                  style={{ left: `${d.left}%`, top: `${d.top}%`, animationDelay: `${d.delay}s` }} />
          ))}
        </div>

        <header className="drop-in relative z-20 mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-4 border-b border-[#F7F6F4]/20 px-5 py-4 md:px-10">
          <Link href="/" aria-label="ALTAIR home"
                className="font-serif text-[24px] tracking-[0.18em] text-[#F7F6F4] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-highlight">
            ALTAIR<span className="text-highlight">.</span>
          </Link>
          <nav aria-label="Main" className="flex items-center gap-4">
            {/* Option A: signed in, the star opens the account menu (same
                component as the app header, dark variant); signed out, Sign in. */}
            {signedOut && (
              <Link href="/login?next=/" className="press inline-flex min-h-[44px] items-center rounded-sm border border-[#F7F6F4] px-4 text-[15px] font-medium text-[#F7F6F4] hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight">
                Sign in
              </Link>
            )}
            <Link href="/dashboard" className={`${buttonClass("primary")} text-[15px]`}>Get started</Link>
            {session && <AccountMenu user={session.user} tone="dark" />}
          </nav>
        </header>

        <div className="relative mx-auto flex max-w-[1280px] flex-wrap items-center gap-12 px-5 pb-20 pt-16 md:px-10 md:pb-24">
          <div className="stagger min-w-0 flex-[1_1_420px]">
            <div className="font-mono text-[13px] uppercase tracking-[0.14em] text-[#C9CCD4]">Seven agents · one decision</div>
            <h1 className="mt-4 font-serif text-[40px] font-semibold leading-[1.05] tracking-[-0.015em] md:text-[64px]">
              Navigate model selection by evidence, not by guesswork.
            </h1>
            <p className="mt-6 max-w-[520px] text-[18px] leading-relaxed text-[#C9CCD4]">
              ALTAIR’s agents profile your data, argue about candidates, train them, and change their mind
              when the measurements say so.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link href="/dashboard" className={`${buttonClass("primary")} min-h-12 px-6 text-[16px]`}>Get started</Link>
              <button onClick={openDemo} disabled={demoState === "loading"}
                      className="press inline-flex min-h-12 items-center rounded-sm border border-[#F7F6F4] px-6 text-[16px] font-medium text-[#F7F6F4] hover:bg-white/10 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight">
                {demoState === "loading" ? "Preparing demo…" : "View example project"}
              </button>
              <a href="#how" className="px-2 py-3 text-[15px] text-[#C9CCD4] underline underline-offset-4 hover:text-white">
                See how it works ↓
              </a>
            </div>
            {demoState === "error" && (
              <p role="alert" className="mt-3 max-w-lg bg-[#F7F6F4] px-2 py-1 text-[13px] text-accent-ink">{demoError}</p>
            )}
          </div>

          {/* Constellation: each agent is a star you can select. */}
          <div className="min-w-0 flex-[1_1_520px]">
            <div className="relative w-full" style={{ aspectRatio: "6 / 4.4" }}>
              <svg aria-hidden viewBox="0 0 100 100" preserveAspectRatio="none"
                   className="absolute inset-0 h-full w-full overflow-visible">
                <polyline className={fromSignIn ? "" : "sky-draw delay-1"} points={CONSTELLATION} fill="none"
                          stroke="#A9ADB8" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                {arrival && (
                  <polyline className="sky-trace" points={CONSTELLATION} fill="none" stroke="#E7BB14"
                            strokeWidth={2} vectorEffect="non-scaling-stroke" style={{ animationDelay: ".35s" }} />
                )}
              </svg>
              {AGENTS.map((a, i) => {
                const on = i === active;
                const size = i === AGENTS.length - 1 ? 16 : 11;
                return (
                  <button key={a.name} onClick={() => pick(i)} aria-pressed={on}
                          aria-label={`Agent ${i + 1}: ${a.name}`}
                          className="sky-pop absolute h-11 w-11 -translate-x-1/2 -translate-y-1/2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-highlight"
                          style={{ left: `${a.x}%`, top: `${a.y}%`, animationDelay: `${0.3 + i * 0.12}s` }}>
                    {on && <span className="sky-ring absolute left-1/2 top-1/2 h-[22px] w-[22px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-highlight" />}
                    <span className={`absolute left-1/2 top-1/2 transition-colors duration-300 ${arrival ? "sky-ignite" : ""}`}
                          style={{ width: size, height: size, transform: "translate(-50%,-50%) rotate(45deg)",
                                   background: on ? "#E7BB14" : "#F7F6F4",
                                   animationDelay: arrival ? `${0.45 + i * 0.2}s` : undefined }} />
                    <span className={`absolute left-1/2 top-full -translate-x-1/2 font-mono text-[11px] ${on ? "text-[#F7F6F4]" : "text-[#A9ADB8]"}`}>
                      {pad(i + 1)}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="page-enter mt-5 min-h-[80px] border-t border-[#F7F6F4]/25 pt-3.5" style={{ animationDelay: "1.1s" }}>
              <div className="font-mono text-[12px] uppercase tracking-[0.1em] text-[#C9CCD4]">
                {arrival && session
                  ? <span key="welcome" className="page-enter inline-block text-highlight">
                      Welcome back, {(session.user.display_name || session.user.email).split(" ")[0]}
                    </span>
                  : <>Agent {pad(active + 1)} of 07</>}
              </div>
              <div key={active} className="page-enter">
                <div className="mt-1 font-serif text-[24px] font-semibold">{agent.name}</div>
                <div className="mt-0.5 text-[15px] text-[#C9CCD4]">{agent.role}</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ============================================ act 2: the pipeline */}
      <Reveal as="section" id="how" className="mx-auto max-w-[1280px] scroll-mt-6 px-5 pt-24 md:px-10">
        <div className="flex flex-wrap items-end justify-between gap-x-10 gap-y-4">
          <div className="max-w-[640px]">
            <div className="kicker">How it works</div>
            <h2 className="mt-2.5 font-serif text-[32px] font-semibold leading-[1.1] text-ink-900 md:text-[40px]">
              Seven agents, seven steps, from raw CSV to a recommendation you can defend.
            </h2>
          </div>
          <button onClick={() => setTouring((t) => !t)} className={buttonClass("secondary")}>
            {touring ? "Pause tour" : "Play tour"}
          </button>
        </div>

        <figure className="mt-7">
          <div className="rounded-sm border border-line bg-elevated px-4 pb-7 pt-4 md:px-8">
            <div className="scroll-thin overflow-x-auto">
              <div className="min-w-[640px] pt-6">
                {/* progress rail */}
                <div className="relative mx-[7.14%] h-0.5 bg-line-soft">
                  <div className="absolute left-0 top-0 h-0.5 bg-accent transition-[width] duration-700 ease-[cubic-bezier(.6,0,.3,1)]"
                       style={{ width: `${(active / (PIPELINE.length - 1)) * 100}%` }} />
                </div>
                <div role="group" aria-label="Pipeline steps" className="stagger-in -mt-[10px] grid grid-cols-7 gap-1.5">
                  {PIPELINE.map((s, i) => {
                    const on = i === active;
                    const done = i < active;
                    const reflect = i === PIPELINE.length - 1;
                    return (
                      <button key={s.name} aria-pressed={on}
                              onClick={() => pick(i)}
                              className={`flex min-h-11 flex-col items-center gap-2 border-b-2 px-1 pb-3 transition-colors duration-300 hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-800 ${
                                on ? "border-accent text-ink-900" : "border-transparent text-ink-500"}`}>
                        <span className="relative block h-[18px] w-[18px]">
                          {reflect ? (
                            <>
                              {/* Reflect echoes the Self-Reflection star: a glowing yellow diamond. */}
                              <span className="sky-ring absolute left-1/2 top-1/2 h-[22px] w-[22px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-highlight" />
                              <span className="absolute left-1/2 top-1/2 h-3.5 w-3.5 bg-highlight transition-transform duration-300"
                                    style={{ transform: `translate(-50%,-50%) rotate(45deg) scale(${on ? 1.25 : 1})` }} />
                            </>
                          ) : (
                            <span className={`absolute inset-0 border-2 transition-all duration-300 ${
                              on ? "scale-125 border-accent bg-accent" : done ? "border-ink-800 bg-ink-800" : "border-ink-800 bg-elevated"}`} />
                          )}
                        </span>
                        <span className="font-mono text-[12px] font-bold">{pad(i + 1)}</span>
                        <span className="text-center text-[14px] font-semibold">{s.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div key={active} className="page-enter mt-6 grid gap-x-8 gap-y-2 border-t border-line-soft pt-5 md:grid-cols-[200px_1fr] md:items-baseline">
              <div>
                <div className="kicker text-[12px]">Step {pad(active + 1)} · {current.agent}</div>
                <div className="mt-1 font-serif text-[26px] font-semibold text-ink-900">{current.name}</div>
              </div>
              <p className="font-serif text-[19px] leading-relaxed text-ink-700">{current.detail}</p>
            </div>
          </div>
          <figcaption className="mt-2.5 text-[14px] text-ink-700">
            <span className="font-mono font-bold text-ink-900">Fig. 1.</span> The ALTAIR pipeline: one step per agent. If self-reflection
            finds the recommendation unsupported, the run goes back to the agents and tries again.
          </figcaption>
        </figure>
      </Reveal>

      {/* ================================================== act 3: the ask */}
      <Reveal as="section" className="mx-auto max-w-[1280px] px-5 pt-24 md:px-10">
        <div className="flex flex-wrap items-center justify-between gap-6 rounded-sm border border-line border-t-4 border-t-highlight bg-elevated px-6 py-8 md:px-10">
          <div className="flex items-center gap-5">
            <BrandStar size={48} />
            <p className="font-serif text-[24px] font-semibold text-ink-900 md:text-[28px]">
              Bring a CSV. Leave with a defensible model choice.
            </p>
          </div>
          <Link href="/projects/new" className={`${buttonClass("primary")} min-h-12 px-6 text-[16px]`}>Start a project</Link>
        </div>
      </Reveal>

      <footer className="mx-auto mt-20 flex max-w-[1280px] flex-wrap items-center justify-between gap-4 border-t border-ink-800 px-5 pb-12 pt-7 md:px-10">
        <div>
          <Wordmark height={18} />
          <p className="mt-2 font-mono text-[12px] text-ink-600">
            Autonomous Learning, Testing, and Adaptive Intelligence with Reflection
          </p>
        </div>
        <div className="text-right font-mono text-[11px] text-ink-600">
          <div className="flex items-center justify-end gap-1.5 uppercase tracking-[0.08em]">
            <StatusDot tone={status ? "positive" : "critical"} />
            {status ? "API connected" : "API unreachable"}
          </div>
          {status && (
            <p className="mt-1">{status.libraries.filter((l) => l.available).map((l) => l.name).join(" · ")}</p>
          )}
        </div>
      </footer>
    </div>
  );
}
