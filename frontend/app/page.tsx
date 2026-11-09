"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, AltairApiError } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { Wordmark } from "@/components/Shell";
import { Pill, StatusDot } from "@/components/ui";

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
      <header className="sticky top-0 z-20 border-b border-line bg-surface/85 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1180px] items-center justify-between px-6">
          <Wordmark />
          <div className="flex items-center gap-4">
            <Link href="/dashboard" className="text-[13px] font-medium text-ink-600 hover:text-ink-900">
              Dashboard
            </Link>
            <Link href="/projects/new"
                  className="rounded bg-accent px-3.5 py-1.5 text-[13px] font-medium text-white hover:bg-accent-ink">
              Get Started
            </Link>
          </div>
        </div>
      </header>

      {/* ---------------------------------------------------------- hero */}
      <section className="relative overflow-hidden border-b border-line">
        <div className="grid-backdrop pointer-events-none absolute inset-0 opacity-[0.55]" />
        <div className="relative mx-auto grid max-w-[1180px] items-center gap-12 px-6 py-20 md:py-28 lg:grid-cols-[minmax(0,1fr)_400px]">
          <div className="max-w-2xl">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-line bg-elevated px-3 py-1">
              <StatusDot tone="accent" pulse />
              <span className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-500">
                Self-reflective multi-agent framework
              </span>
            </div>

            <h1 className="text-5xl font-bold tracking-[-0.03em] text-ink-900 md:text-6xl">ALTAIR</h1>
            <p className="mt-3 text-lg font-medium text-ink-600 md:text-xl">
              Autonomous intelligence for better machine-learning decisions.
            </p>
            <p className="mt-6 max-w-xl text-[15px] leading-relaxed text-ink-600">
              Upload a dataset. Let autonomous agents analyze it, challenge possible approaches, test
              models, and determine which algorithm and library best fit your data.
            </p>

            <div className="mt-9 flex flex-wrap items-center gap-3">
              <Link href="/projects/new"
                    className="rounded-md bg-accent px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-accent-ink">
                Get Started
              </Link>
              <button onClick={openDemo} disabled={demoState === "loading"}
                      className="rounded-md border border-line bg-elevated px-5 py-2.5 text-sm font-medium text-ink-700 transition-colors hover:bg-ink-50 disabled:opacity-60">
                {demoState === "loading" ? "Preparing demo…" : "View Example Project"}
              </button>
            </div>
            {demoState === "error" && (
              <p className="mt-3 max-w-lg text-[13px] text-critical">{demoError}</p>
            )}
            <p className="mt-4 max-w-lg text-xs leading-relaxed text-ink-400">
              The example runs the real pipeline on a synthetic dataset — real profiling, real agents,
              real model training. Nothing on it is mocked.
            </p>
          </div>

          {/* Live capability panel: what this deployment can actually do, read
              from the API rather than asserted in marketing copy. */}
          <aside className="hidden rounded-xl border border-line bg-elevated p-5 shadow-card lg:block">
            <div className="flex items-center justify-between">
              <span className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">
                This deployment
              </span>
              <span className="flex items-center gap-1.5 text-2xs text-ink-500">
                <StatusDot tone={status ? "positive" : "critical"} />
                {status ? "online" : "offline"}
              </span>
            </div>

            <dl className="mt-4 space-y-3 border-t border-line pt-4">
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[13px] text-ink-500">Reasoning</dt>
                <dd className="text-[13px] font-medium text-ink-900">
                  {status?.llm.configured ? `${status.llm.provider} · ${status.llm.model}` : "Deterministic"}
                </dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[13px] text-ink-500">Database</dt>
                <dd className="text-[13px] font-medium text-ink-900">{status?.database.engine ?? "—"}</dd>
              </div>
              <div className="flex items-baseline justify-between gap-3">
                <dt className="text-[13px] text-ink-500">Tracking</dt>
                <dd className="text-[13px] font-medium text-ink-900">{status?.tracking.backend ?? "—"}</dd>
              </div>
            </dl>

            <div className="mt-4 border-t border-line pt-4">
              <div className="text-2xs font-semibold uppercase tracking-[0.09em] text-ink-400">
                ML libraries
              </div>
              <div className="mt-2.5 space-y-2">
                {status?.libraries.map((library) => (
                  <div key={library.key} className="flex items-center justify-between gap-3">
                    <span className="text-[13px] text-ink-700">{library.name}</span>
                    <Pill tone={library.available ? "positive" : "caution"}>
                      {library.available ? "ready" : "unavailable"}
                    </Pill>
                  </div>
                ))}
                {!status && <div className="text-xs text-ink-400">Checking…</div>}
              </div>
            </div>

            <p className="mt-4 border-t border-line pt-3 text-[11px] leading-relaxed text-ink-400">
              A library that cannot be imported is reported as unavailable — its algorithms are skipped,
              never scored from assumption.
            </p>
          </aside>
        </div>
      </section>

      {/* ------------------------------------------------------- principle */}
      <section className="border-b border-line bg-sunken">
        <div className="mx-auto max-w-[1180px] px-6 py-16">
          <div className="grid gap-10 md:grid-cols-[minmax(0,340px)_1fr]">
            <div>
              <h2 className="text-xl font-semibold tracking-tight text-ink-900">
                Not a prompt. A method.
              </h2>
              <p className="mt-3 text-[14px] leading-relaxed text-ink-600">
                Asking a language model &ldquo;which algorithm should I use?&rdquo; produces an opinion.
                ALTAIR produces evidence. Deterministic software measures the data and trains the models;
                the language model only interprets and articulates what was measured — and never sets a
                number or the final decision.
              </p>
              <p className="mt-3 text-[14px] leading-relaxed text-ink-600">
                With no LLM configured at all, ALTAIR still runs end to end on its rule-based engines,
                and says so on every agent output.
              </p>
            </div>

            <div className="grid items-start gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-[color-mix(in_srgb,var(--critical)_28%,var(--line))] bg-elevated p-5">
                <Pill tone="critical">Not this</Pill>
                <pre className="mt-4 whitespace-pre-wrap font-mono text-[12px] leading-6 text-ink-500">{`Dataset
   ↓
  LLM
   ↓
Random Forest`}</pre>
                <p className="mt-4 text-[13px] leading-relaxed text-ink-500">
                  An unfalsifiable answer with no measurement behind it.
                </p>
              </div>
              <div className="rounded-lg border border-[color-mix(in_srgb,var(--positive)_28%,var(--line))] bg-elevated p-5">
                <Pill tone="positive">This</Pill>
                <pre className="mt-4 whitespace-pre-wrap font-mono text-[12px] leading-6 text-ink-600">{`Dataset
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
      <section className="border-b border-line">
        <div className="mx-auto max-w-[1180px] px-6 py-16">
          <h2 className="text-xl font-semibold tracking-tight text-ink-900">The workflow</h2>
          <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-ink-600">
            Every stage is visible while it happens. You always know what ALTAIR is doing, why, what it
            found, and whether it changed its mind.
          </p>
          <ol className="mt-8 grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-2 lg:grid-cols-4">
            {PIPELINE.map(({ step, detail }, index) => (
              <li key={step} className="bg-elevated p-5">
                <div className="font-mono text-2xs font-semibold text-accent">
                  {String(index + 1).padStart(2, "0")}
                </div>
                <div className="mt-2 text-[14px] font-semibold text-ink-900">{step}</div>
                <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-500">{detail}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* ---------------------------------------------------------- agents */}
      <section className="border-b border-line bg-sunken">
        <div className="mx-auto max-w-[1180px] px-6 py-16">
          <h2 className="text-xl font-semibold tracking-tight text-ink-900">Seven specialists</h2>
          <p className="mt-2 max-w-2xl text-[14px] leading-relaxed text-ink-600">
            Each agent has one job and shows its work: decision rationale, the evidence it used, and the
            findings it produced.
          </p>
          <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {AGENTS.map(({ name, role }) => (
              <div key={name} className="rounded-lg border border-line bg-elevated p-4">
                <div className="text-[13.5px] font-semibold text-ink-900">{name}</div>
                <p className="mt-1 text-[12.5px] leading-relaxed text-ink-500">{role}</p>
              </div>
            ))}
            <div className="rounded-lg border border-dashed border-line p-4">
              <div className="text-[13.5px] font-semibold text-ink-500">Extensible</div>
              <p className="mt-1 text-[12.5px] leading-relaxed text-ink-400">
                Agents and MCP-compatible tools are registered modules — add one without touching the
                orchestrator.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* --------------------------------------------------------- footer */}
      <footer className="mx-auto max-w-[1180px] px-6 py-10">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Wordmark />
            <p className="mt-2 max-w-xl text-xs leading-relaxed text-ink-400">
              Autonomous Learning, Testing, and Adaptive Intelligence with Reflection — a self-reflective
              multi-agent framework for autonomous ML algorithm selection and adversarial model validation.
            </p>
          </div>
          <div className="text-right text-xs text-ink-400">
            <div className="flex items-center justify-end gap-1.5">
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
