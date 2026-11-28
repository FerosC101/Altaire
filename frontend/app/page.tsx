"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, AltairApiError } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { BrandStar, Wordmark } from "@/components/Shell";
import { Label, Pill, StatusDot, Table, Td, Th, buttonClass } from "@/components/ui";

const PIPELINE = [
  { step: "Upload", detail: "A CSV enters the system as untrusted input and is stored content-addressed." },
  { step: "Profile", detail: "Deterministic analysis: types, missingness, cardinality, correlation, outliers, leakage." },
  { step: "Identify task", detail: "Binary, multiclass or regression — with a confidence and the reason behind it." },
  { step: "Generate candidates", detail: "Algorithms scored against the profile by explicit rules, not vibes." },
  { step: "Research", detail: "Strengths, weaknesses, requirements and the right implementation library per candidate." },
  { step: "Challenge", detail: "An adversarial agent attacks the recommendation and can reject it outright." },
  { step: "Experiment", detail: "Real training, cross-validation and evaluation on a held-out split." },
  { step: "Reflect", detail: "Was the recommendation actually supported? If not, revise and go back." },
];

const AGENTS = [
  { name: "Dataset Analyst", role: "Characterises the data and surfaces quality risks" },
  { name: "Task Classifier", role: "Determines the learning task and its confidence" },
  { name: "Algorithm Selection", role: "Generates and justifies the candidate shortlist" },
  { name: "Research Agent", role: "Analyses each candidate and picks its library" },
  { name: "Adversarial / Skeptic", role: "Challenges the recommendation — PASS or REJECT" },
  { name: "Experiment Agent", role: "Trains, cross-validates and measures every candidate" },
  { name: "Self-Reflection", role: "Audits the decision against the evidence, and revises it" },
];

export default function LandingPage() {
  const router = useRouter();
  const { data: status } = useApi(() => api.getStatus(), []);
  const [demoState, setDemoState] = useState<"idle" | "loading" | "error">("idle");
  const [demoError, setDemoError] = useState<string>("");

  async function openDemo() {
    setDemoState("loading");
    setDemoError("");
    try {
      const project = await api.createDemo();
      router.push(`/projects/${project.id}/agents`);
    } catch (err) {
      setDemoState("error");
      setDemoError(err instanceof AltairApiError
        ? `${err.message}${err.remedy ? ` — ${err.remedy}` : ""}`
        : String(err));
    }
  }

  return (
    <div className="min-h-screen bg-surface">
      <header className="sticky top-0 z-20 border-b-2 border-ink-800 bg-elevated">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-2.5 md:px-10">
          <Link href="/" aria-label="ALTAIR home"
                className="focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink-800">
            <Wordmark height={20} />
          </Link>
          <div className="flex items-center gap-4">
            <Link href="/dashboard"
                  className="px-2 py-3 text-[15px] text-ink-500 hover:text-ink-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-800">
              Dashboard
            </Link>
            <Link href="/projects/new" className={`${buttonClass("primary")} text-[15px]`}>Get started</Link>
            <BrandStar />
          </div>
        </div>
      </header>

      {/* ---------------------------------------------------------- hero */}
      <section className="border-b border-ink-800">
        <div className="mx-auto grid max-w-[1280px] items-start gap-12 px-5 py-16 md:px-10 md:py-24 lg:grid-cols-[minmax(0,1fr)_400px]">
          <div className="stagger max-w-2xl">
            <div className="kicker">Self-reflective multi-agent framework</div>
            <h1 className="mt-4 font-serif text-[40px] font-semibold leading-[1.1] tracking-[-0.01em] text-ink-900 md:text-[56px]">
              Autonomous intelligence for better machine-learning decisions.
            </h1>
            <p className="mt-6 max-w-xl text-[17px] leading-relaxed text-ink-600">
              Upload a dataset. Let autonomous agents analyze it, challenge possible approaches, test
              models, and determine which algorithm and library best fit your data.
            </p>

            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Link href="/projects/new" className={buttonClass("primary")}>Get started</Link>
              <button onClick={openDemo} disabled={demoState === "loading"} className={buttonClass("secondary")}>
                {demoState === "loading" ? "Preparing demo…" : "View example project"}
              </button>
            </div>
            {demoState === "error" && (
              <p role="alert" className="mt-3 max-w-lg text-[13px] text-accent-ink">{demoError}</p>
            )}
            <p className="mt-4 max-w-lg text-[13px] leading-relaxed text-ink-500">
              The example runs the real pipeline on a synthetic dataset — real profiling, real agents,
              real model training. Nothing on it is mocked.
            </p>
          </div>

          {/* Live capability panel: what this deployment can actually do, read
              from the API rather than asserted in marketing copy. */}
          <aside aria-label="This deployment" className="page-enter hidden rounded-sm border border-line bg-elevated p-5 lg:block">
            <div className="flex items-center justify-between">
              <Label className="font-bold text-ink-900">This deployment</Label>
              <span className="flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-ink-600">
                <StatusDot tone={status ? "positive" : "critical"} />
                {status ? "online" : "offline"}
              </span>
            </div>

            <dl className="mt-4 space-y-2 border-t border-line-soft pt-4">
              {[
                ["Reasoning", status?.llm.configured ? `${status.llm.provider} · ${status.llm.model}` : "Deterministic"],
                ["Database", status?.database.engine ?? "—"],
                ["Tracking", status?.tracking.backend ?? "—"],
              ].map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-3">
                  <dt className="font-mono text-[12px] text-ink-600">{label}</dt>
                  <dd className="text-[13px] text-ink-900">{value}</dd>
                </div>
              ))}
            </dl>

            <div className="mt-4 border-t border-line-soft pt-4">
              <Label>ML libraries</Label>
              <div className="mt-2.5 space-y-2">
                {status?.libraries.map((library) => (
                  <div key={library.key} className="flex items-center justify-between gap-3">
                    <span className="text-[13px] text-ink-800">{library.name}</span>
                    <Pill tone={library.available ? "positive" : "caution"}>
                      {library.available ? "ready" : "unavailable"}
                    </Pill>
                  </div>
                ))}
                {!status && <div className="text-xs text-ink-500">Checking…</div>}
              </div>
            </div>

            <p className="mt-4 border-t border-line-soft pt-3 text-xs leading-relaxed text-ink-500">
              A library that cannot be imported is reported as unavailable — its algorithms are skipped,
              never scored from assumption.
            </p>
          </aside>
        </div>
      </section>

      {/* ------------------------------------------------------- principle */}
      <section className="border-b border-ink-800">
        <div className="mx-auto max-w-[1280px] px-5 py-16 md:px-10">
          <div className="grid gap-10 md:grid-cols-[minmax(0,380px)_1fr]">
            <div>
              <div className="kicker">§ 1 · Principle</div>
              <h2 className="mt-2 font-serif text-[28px] font-semibold text-ink-900">
                Not a prompt. A method.
              </h2>
              <p className="mt-3 font-serif text-[17px] leading-relaxed text-ink-800">
                Asking a language model &ldquo;which algorithm should I use?&rdquo; produces an opinion.
                ALTAIR produces evidence. Deterministic software measures the data and trains the models;
                the language model only interprets and articulates what was measured — and never sets a
                number or the final decision.
              </p>
              <p className="mt-3 font-serif text-[17px] leading-relaxed text-ink-800">
                With no LLM configured at all, ALTAIR still runs end to end on its rule-based engines,
                and says so on every agent output.
              </p>
            </div>

            <div className="grid items-start gap-4 sm:grid-cols-2">
              <div className="rounded-sm border border-line bg-elevated p-5">
                <Pill tone="critical">Not this</Pill>
                <pre className="mt-4 whitespace-pre-wrap font-mono text-[12px] leading-6 text-ink-600">{`Dataset
   ↓
  LLM
   ↓
Random Forest`}</pre>
                <p className="mt-4 text-[13px] leading-relaxed text-ink-600">
                  An unfalsifiable answer with no measurement behind it.
                </p>
              </div>
              <div className="rounded-sm border border-line border-t-4 border-t-highlight bg-elevated p-5">
                <Pill tone="positive">This</Pill>
                <pre className="mt-4 whitespace-pre-wrap font-mono text-[12px] leading-6 text-ink-800">{`Dataset
   ↓
Dataset Profile
   ↓
Multi-Agent Analysis
   ↓
Candidate Algorithms
   ↓
Adversarial Verification
   ↓
Empirical Experimentation
   ↓
Self-Reflection
   ↓
Revision if necessary
   ↓
Final Recommendation`}</pre>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* -------------------------------------------------------- pipeline */}
      <section className="border-b border-ink-800">
        <div className="mx-auto max-w-[1280px] px-5 py-16 md:px-10">
          <div className="kicker">§ 2 · Pipeline</div>
          <h2 className="mt-2 font-serif text-[28px] font-semibold text-ink-900">The workflow</h2>
          <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-ink-600">
            Every stage is visible while it happens. You always know what ALTAIR is doing, why, what it
            found, and whether it changed its mind.
          </p>
          <ol className="stagger reveal mt-8 grid gap-x-12 border-t border-ink-800 sm:grid-cols-2">
            {PIPELINE.map(({ step, detail }, index) => (
              <li key={step} className="grid grid-cols-[40px_1fr] gap-x-3 border-b border-ink-800 py-4">
                <span className="font-mono text-[14px] font-bold text-ink-900">{String(index + 1).padStart(2, "0")}</span>
                <div>
                  <div className="text-[15px] font-semibold text-ink-900">{step}</div>
                  <p className="mt-1 text-[14px] leading-relaxed text-ink-600">{detail}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ---------------------------------------------------------- agents */}
      <section className="border-b border-ink-800">
        <div className="mx-auto max-w-[1280px] px-5 py-16 md:px-10">
          <div className="kicker">§ 3 · Agents</div>
          <h2 className="mt-2 font-serif text-[28px] font-semibold text-ink-900">Seven specialists</h2>
          <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-ink-600">
            Each agent has one job and shows its work: decision rationale, the evidence it used, and the
            findings it produced.
          </p>
          <div className="mt-8 max-w-3xl">
            <Table>
              <thead><tr><Th>#</Th><Th>Agent</Th><Th>Role</Th></tr></thead>
              <tbody>
                {AGENTS.map(({ name, role }, index) => (
                  <tr key={name}>
                    <Td mono className="w-10 text-ink-600">{String(index + 1).padStart(2, "0")}</Td>
                    <Td className="whitespace-nowrap font-semibold text-ink-900">{name}</Td>
                    <Td className="text-[14px] text-ink-700">{role}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
            <p className="mt-3 text-[13px] leading-relaxed text-ink-600">
              <span className="font-semibold text-ink-900">Extensible.</span> Agents and MCP-compatible tools
              are registered modules — add one without touching the orchestrator.
            </p>
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------- footer */}
      <footer className="mx-auto max-w-[1280px] px-5 py-10 md:px-10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Wordmark height={18} />
            <p className="mt-2 max-w-xl text-xs leading-relaxed text-ink-500">
              Autonomous Learning, Testing, and Adaptive Intelligence with Reflection — a self-reflective
              multi-agent framework for autonomous ML algorithm selection and adversarial model validation.
            </p>
          </div>
          <div className="text-right font-mono text-[11px] text-ink-600">
            <div className="flex items-center justify-end gap-1.5 uppercase tracking-[0.08em]">
              <StatusDot tone={status ? "positive" : "critical"} />
              {status ? "API connected" : "API unreachable"}
            </div>
            {status && (
              <p className="mt-1">
                {status.libraries.filter((l) => l.available).map((l) => l.name).join(" · ")}
              </p>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
