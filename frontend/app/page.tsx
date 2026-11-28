"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, AltairApiError } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { AccountMenu, Wordmark } from "@/components/Shell";
import { StatusDot, buttonClass } from "@/components/ui";
import { ARRIVAL_KEY } from "@/lib/constellation";

/* The eight study stages, in pipeline order: seven agents, then the decision. */
const STAGES = [
  { name: "Data", agent: "Dataset Analyst", detail: "Your CSV is stored as untrusted input, never executed, then profiled: types, missing values, distinct values, correlations, outliers and leakage risks, all measured by code." },
  { name: "Task", agent: "Task Classifier", detail: "Yes/no, several classes, or a number? ALTAIR decides, says how sure it is, and shows why." },
  { name: "Candidates", agent: "Algorithm Selection", detail: "Algorithms are scored against the data profile by explicit rules, each with a written justification." },
  { name: "Research", agent: "Research Agent", detail: "Strengths, weaknesses, preprocessing needs and the right library for every candidate." },
  { name: "Challenge", agent: "Skeptic", detail: "An adversarial agent looks for reasons the leading pick could be wrong, and can send the study back." },
  { name: "Experiment", agent: "Experiment Agent", detail: "Every candidate is trained on the same splits and seed, cross-validated, then tested on held-out data." },
  { name: "Reflect", agent: "Self-Reflection", detail: "Did the measurements support the prediction? If not, ALTAIR revises its pick and runs again." },
  { name: "Decide", agent: "Scoring", detail: "The final pick is a weighted score of recorded evidence. The language model explains it; it does not choose it." },
];

const OUTCOMES = [
  { title: "A recommendation with its reasons", body: "One model, a confidence, and the parts that make up the score, each linked to what was measured." },
  { title: "Every challenge on the record", body: "What the Skeptic raised, the evidence it used, and what changed because of it. Nothing is hidden behind a spinner." },
  { title: "A report you can hand in", body: "A written account of the study, generated from the recorded runs only, ready to export as Markdown." },
];

export default function LandingPage() {
  const router = useRouter();
  const { data: status } = useApi(() => api.getStatus(), []);
  // The landing page is public: a 401 here just means "show Sign in".
  const { data: session, error: sessionError } = useApi(() => api.me(), []);
  const signedOut = sessionError?.status === 401;
  const [demoState, setDemoState] = useState<"idle" | "loading" | "error">("idle");
  const [demoError, setDemoError] = useState("");
  const [stage, setStage] = useState(0);
  // Set by /login just before it sends someone here; read once.
  const [welcome, setWelcome] = useState(false);

  useEffect(() => {
    if (sessionStorage.getItem(ARRIVAL_KEY)) {
      sessionStorage.removeItem(ARRIVAL_KEY);
      setWelcome(true);
    }
  }, []);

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
        ? `${err.message}${err.remedy ? ` ${err.remedy}` : ""}`
        : String(err));
    }
  }

  const current = STAGES[stage];
  const firstName = session ? (session.user.display_name || session.user.email).split(/[\s@]/)[0] : "";

  return (
    <div className="min-h-screen bg-surface text-ink-900">
      <header className="border-b border-line-soft bg-elevated">
        <div className="mx-auto flex min-h-[64px] max-w-[1280px] flex-wrap items-center gap-x-8 gap-y-2 px-5 md:px-8">
          <Link href="/" aria-label="ALTAIR home"
                className="text-ink-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink-800">
            <Wordmark height={19} />
          </Link>
          <nav aria-label="Page" className="flex flex-1 gap-6 text-[15px] text-ink-600">
            <a href="#how" className="flex min-h-11 items-center hover:text-ink-900">How it works</a>
            <a href="#outcomes" className="flex min-h-11 items-center hover:text-ink-900">What you get</a>
          </nav>
          <div className="flex items-center gap-3">
            {signedOut && (
              <Link href="/login?next=/" className={`${buttonClass("secondary")} !min-h-10`}>Sign in</Link>
            )}
            <Link href="/dashboard" className={`${buttonClass("primary")} !min-h-10`}>
              {session ? "Open dashboard" : "Get started"}
            </Link>
            {session && <AccountMenu user={session.user} status={status} />}
          </div>
        </div>
      </header>

      {/* ------------------------------------------------------------ hero */}
      <section className="mx-auto flex max-w-[1280px] flex-wrap items-start gap-x-16 gap-y-12 px-5 pb-20 pt-16 md:px-8 md:pt-20">
        <div className="page-enter min-w-0 flex-[1_1_440px]">
          {welcome && session ? (
            <p className="mb-4 font-mono text-[13px] text-ink-600">
              <span className="mark">Welcome back{firstName ? `, ${firstName}` : ""}.</span>
            </p>
          ) : (
            <p className="mb-4 font-mono text-[13px] text-ink-600">Model selection for tabular data</p>
          )}
          <h1 className="max-w-[600px] font-serif text-[42px] font-semibold leading-[1.06] tracking-[-0.02em] md:text-[56px]">
            Pick a model by evidence, not by guesswork.
          </h1>
          <p className="mt-6 max-w-[540px] text-[18px] leading-relaxed text-ink-700">
            Upload a CSV. ALTAIR&rsquo;s agents profile the data, argue about candidates, train them, and change
            their mind when the measurements say so. Every step is recorded so you can check it.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link href="/dashboard" className={`${buttonClass("primary")} min-h-12 px-6 text-[16px]`}>Get started</Link>
            <button onClick={openDemo} disabled={demoState === "loading"}
                    className={`${buttonClass("secondary")} min-h-12 px-6 text-[16px]`}>
              {demoState === "loading" ? "Preparing example…" : "View example project"}
            </button>
          </div>
          {demoState === "error" && (
            <p role="alert" className="mt-3 max-w-lg rounded-sm bg-accent-soft px-2.5 py-1.5 text-[13px] text-accent-ink">{demoError}</p>
          )}
          <p className="mt-5 text-[14px] text-ink-500">
            The example uses synthetic churn data. The profiling, agents and training are real.
          </p>
        </div>

        {/* The eight stages: pick one to read what happens there. */}
        <div className="min-w-0 flex-[1_1_460px] rounded-md bg-ink-800 p-6 text-[#F7F6F4] md:p-8">
          <h2 className="font-mono text-[12px] uppercase tracking-[0.06em] text-[#B9BDC8]">Eight stages, every study</h2>
          <ol role="list" className="mt-4 grid grid-cols-2 gap-x-6">
            {STAGES.map((s, i) => {
              const on = i === stage;
              return (
                <li key={s.name}>
                  <button type="button" onClick={() => setStage(i)} aria-pressed={on}
                          className={`flex min-h-11 w-full items-baseline gap-3 border-t py-2.5 text-left text-[15px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-highlight ${
                            on ? "border-highlight font-semibold text-white" : "border-[#39446A] text-[#E8E7E4] hover:text-white"}`}>
                    <span className={`font-mono text-[12px] ${on ? "text-highlight" : i === 4 ? "text-[#F29D90]" : "text-[#B9BDC8]"}`}>
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    {s.name}
                  </button>
                </li>
              );
            })}
          </ol>
          <div key={stage} className="page-enter mt-5 min-h-[120px] border-t border-[#39446A] pt-4" aria-live="polite">
            <p className="font-mono text-[12px] text-[#B9BDC8]">{String(stage + 1).padStart(2, "0")} · {current.agent}</p>
            <p className="mt-2 text-[16px] leading-relaxed text-[#F1F0EE]">{current.detail}</p>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------- how it works */}
      <section id="how" className="scroll-mt-6 border-t border-line-soft bg-elevated">
        <div className="mx-auto max-w-[1280px] px-5 py-20 md:px-8">
          <div className="max-w-[680px]">
            <p className="kicker">How it works</p>
            <h2 className="mt-2.5 font-serif text-[32px] font-semibold leading-[1.12] tracking-[-0.015em] md:text-[38px]">
              From a raw CSV to a recommendation you can defend
            </h2>
            <p className="mt-3 text-[16px] leading-relaxed text-ink-700">
              Seven agents work in order, then the decision is scored. If self-reflection finds the pick unsupported,
              the study goes back through the agents and tries again.
            </p>
          </div>
          <ol className="mt-10 grid gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
            {STAGES.map((s, i) => (
              <li key={s.name} className="border-t-[3px] border-ink-800 pt-3.5">
                <p className="font-mono text-[12px] text-ink-500">{String(i + 1).padStart(2, "0")} · {s.agent}</p>
                <h3 className="mt-1 font-serif text-[20px] font-semibold">{s.name}</h3>
                <p className="mt-1.5 text-[15px] leading-relaxed text-ink-700">{s.detail}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* --------------------------------------------------- what you get */}
      <section id="outcomes" className="mx-auto max-w-[1280px] scroll-mt-6 px-5 py-20 md:px-8">
        <h2 className="font-serif text-[32px] font-semibold tracking-[-0.015em]">What you get</h2>
        <div className="mt-8 grid gap-x-10 gap-y-8 md:grid-cols-3">
          {OUTCOMES.map((o) => (
            <div key={o.title} className="border-t border-line pt-4">
              <h3 className="text-[17px] font-semibold">{o.title}</h3>
              <p className="mt-1.5 text-[15px] leading-relaxed text-ink-700">{o.body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* -------------------------------------------------------- the ask */}
      <section className="mx-auto max-w-[1280px] px-5 md:px-8">
        <div className="flex flex-wrap items-center justify-between gap-6 rounded-md bg-ink-800 px-6 py-9 text-[#F7F6F4] md:px-10">
          <p className="max-w-[620px] font-serif text-[26px] font-semibold leading-snug md:text-[30px]">
            Bring a CSV. Leave with a model choice you can explain.
          </p>
          <Link href="/projects/new" className={`${buttonClass("primary")} min-h-12 px-6 text-[16px]`}>Start a study</Link>
        </div>
      </section>

      <footer className="mx-auto mt-16 flex max-w-[1280px] flex-wrap items-start justify-between gap-4 border-t border-line-soft px-5 pb-12 pt-7 md:px-8">
        <div>
          <Wordmark height={17} />
          <p className="mt-2 text-[13px] text-ink-600">
            Autonomous Learning, Testing, and Adaptive Intelligence with Reflection
          </p>
        </div>
        <div className="text-right text-[13px] text-ink-600">
          <div className="flex items-center justify-end gap-2">
            <StatusDot tone={status ? "positive" : "critical"} />
            {status ? "API connected" : "API unreachable"}
          </div>
          {status && (
            <p className="mt-1 font-mono text-[12px]">{status.libraries.filter((l) => l.available).map((l) => l.name).join(" · ")}</p>
          )}
        </div>
      </footer>
    </div>
  );
}
