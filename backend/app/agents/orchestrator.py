"""Agent Orchestrator.

Coordinates the specialist agents, persists every run as it happens (so the
Agent Activity view is live rather than a single loading screen), and implements
the self-reflective loop:

    dataset analysis -> task identification -> candidate generation ->
    algorithm research -> adversarial verification -> experimentation ->
    self-reflection -> [revise and repeat] -> final recommendation

Two things can send the pipeline back to multi-agent analysis: an adversarial
REJECT (before any experiment runs) and a self-reflection verdict that the
original recommendation was not supported (after the evidence is in).
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone

from sqlalchemy.orm import Session

from ..config import settings
from ..core import scoring
from ..llm.provider import get_llm
from ..mcp import ToolContext, registry
from ..models import Agent, AgentRun, Project, Recommendation, ReflectionRun
from .algorithm_selector import AlgorithmSelectionAgent
from .base import AgentContext, AgentOutput, BaseAgent
from .dataset_analyst import DatasetAnalystAgent
from .experiment import ExperimentAgent
from .reflection import SelfReflectionAgent
from .research import ResearchAgent
from .skeptic import SkepticAgent
from .task_classifier import TaskClassifierAgent

log = logging.getLogger("altair.orchestrator")

AGENT_CLASSES: list[type[BaseAgent]] = [
    DatasetAnalystAgent,
    TaskClassifierAgent,
    AlgorithmSelectionAgent,
    ResearchAgent,
    SkepticAgent,
    ExperimentAgent,
    SelfReflectionAgent,
]

AGENT_REGISTRY: dict[str, type[BaseAgent]] = {cls.key: cls for cls in AGENT_CLASSES}


def seed_agents(db: Session) -> None:
    """Ensure the agent registry table matches the code. Idempotent."""
    existing = {a.key: a for a in db.query(Agent).all()}
    for index, cls in enumerate(AGENT_CLASSES):
        row = existing.get(cls.key)
        if row is None:
            db.add(Agent(key=cls.key, name=cls.name, role=cls.role, description=cls.description,
                         order_index=index, tools=list(cls.tools)))
        else:
            row.name, row.role, row.description = cls.name, cls.role, cls.description
            row.order_index, row.tools = index, list(cls.tools)
    db.commit()


def _now() -> datetime:
    return datetime.now(timezone.utc)


class AgentOrchestrator:
    def __init__(self, db: Session, project: Project, tool_context: ToolContext,
                 profile: dict, columns: list[dict]):
        self.db = db
        self.project = project
        self.tool_context = tool_context
        self.profile = profile
        self.columns = columns
        self.llm = get_llm()
        self.agent_ids = {a.key: a.id for a in db.query(Agent).all()}
        self.state: dict = {}
        self.feedback: list[str] = []
        self.max_iterations = max(1, settings.max_reflection_iterations)
        # Algorithms that have already been carried into an experiment as the
        # leading recommendation. Re-proposing one of these is not new
        # information, so it terminates the loop instead of restarting it.
        self.attempted: set[str] = set()

    # ------------------------------------------------------------------ #
    def _set_status(self, status: str, detail: str) -> None:
        self.project.status = status
        self.project.status_detail = detail
        self.db.commit()

    def _run_agent(self, cls: type[BaseAgent], iteration: int) -> AgentOutput:
        agent = cls()
        run = AgentRun(
            project_id=self.project.id,
            agent_id=self.agent_ids.get(cls.key),
            agent_key=cls.key,
            iteration=iteration,
            status="running",
            current_task=cls.role,
            started_at=_now(),
        )
        self.db.add(run)
        self.db.commit()

        ctx = AgentContext(
            project_id=self.project.id,
            iteration=iteration,
            profile=self.profile,
            columns=self.columns,
            tool_context=self.tool_context,
            state=self.state,
            llm=self.llm,
            feedback=list(self.feedback),
        )
        try:
            output, duration_ms = agent.execute(ctx)
            run.status = "complete"
            run.summary = output.summary
            run.current_task = output.current_task or cls.role
            run.rationale = output.rationale
            run.evidence = output.evidence
            run.findings = output.findings
            run.output = output.output
            run.tool_calls = output.tool_calls
            run.reasoning_source = output.reasoning_source
            run.llm_model = output.llm_model
            run.duration_ms = duration_ms
        except Exception as exc:  # noqa: BLE001 - one agent failing must not lose the run record
            log.exception("Agent %s failed", cls.key)
            output = AgentOutput(summary=f"{cls.name} failed: {exc}")
            run.status = "failed"
            run.error = f"{exc.__class__.__name__}: {exc}"
            run.summary = output.summary
            run.tool_calls = agent.drain_calls()
        finally:
            run.finished_at = _now()
            self.db.commit()
        return output

    def _record_recommendation(self, payload: dict, iteration: int, stage: str) -> Recommendation:
        existing = (
            self.db.query(Recommendation)
            .filter_by(project_id=self.project.id, iteration=iteration, stage=stage)
            .one_or_none()
        )
        row = existing or Recommendation(project_id=self.project.id, iteration=iteration, stage=stage)
        row.algorithm_key = payload.get("algorithm") or "none"
        row.algorithm_name = payload.get("algorithm_name") or "None"
        row.library = payload.get("library") or "none"
        row.library_reason = payload.get("library_reason") or ""
        row.confidence = float(payload.get("confidence") or 0.0)
        row.score_breakdown = payload.get("score_breakdown") or {}
        row.justifications = payload.get("justifications") or []
        row.candidates = payload.get("candidates") or []
        row.alternatives = payload.get("alternatives") or []
        row.adversarial_verdict = payload.get("adversarial_verdict")
        row.adversarial_findings = payload.get("adversarial_findings") or []
        if existing is None:
            self.db.add(row)
        self.db.commit()
        return row

    # ------------------------------------------------------------------ #
    def run(self) -> dict:
        """Execute the full self-reflective pipeline. Returns a run summary."""
        iterations: list[dict] = []
        final_payload: dict | None = None
        stop_reason = "completed"
        experiment_error: str | None = None

        for iteration in range(1, self.max_iterations + 1):
            self.project.current_iteration = iteration
            self.db.commit()

            if iteration == 1:
                self._set_status("analyzing", "Dataset Analyst is characterising the dataset")
                analysis = self._run_agent(DatasetAnalystAgent, iteration)
                self.state["dataset_analysis"] = analysis.output

                self._set_status("analyzing", "Task Classifier is identifying the learning task")
                task_output = self._run_agent(TaskClassifierAgent, iteration)
                self.state["task"] = task_output.output
                self.project.detected_task = task_output.output.get("task")
                self.project.task_confidence = task_output.output.get("confidence")
                self.db.commit()

                if not task_output.output.get("supported", False):
                    self._set_status(
                        "failed",
                        task_output.output.get("reason")
                        or "The detected task is not supported by the experimentation engine.",
                    )
                    return {"status": "unsupported_task", "iterations": iterations,
                            "reason": task_output.output.get("reason")}

            self._set_status("analyzing",
                             f"Iteration {iteration}: Algorithm Selection Agent generating candidates")
            selection = self._run_agent(AlgorithmSelectionAgent, iteration)
            self.state["candidates"] = selection.output
            if not selection.output.get("candidates"):
                self._set_status("failed", "No candidate algorithms could be generated for this dataset.")
                return {"status": "no_candidates", "iterations": iterations}

            self._set_status("analyzing", f"Iteration {iteration}: Research Agent analysing candidates")
            research = self._run_agent(ResearchAgent, iteration)
            self.state["research"] = research.output

            directive = self.state.get("revision_directive") or {}
            initial_payload = scoring.build_recommendation(
                profile=self.profile,
                candidates=self.state["candidates"]["candidates"],
                research=self.state["research"].get("analyses"),
                adversarial=None,
                preferred=directive.get("preferred"),
                promotion_reason=(
                    "{promoted} was promoted ahead of {displaced} because a previous iteration "
                    "measured it as the better choice; that empirical evidence outranks the "
                    "pre-experiment heuristic ordering."
                ) if directive.get("preferred") else None,
                stage="initial",
            )
            # The agents downstream must challenge and audit the recommendation
            # that was actually issued, not the selector's raw first candidate.
            self.state["proposed"] = {
                "algorithm": initial_payload.get("algorithm"),
                "name": initial_payload.get("algorithm_name"),
                "library": initial_payload.get("library"),
                "confidence": initial_payload.get("confidence"),
            }
            self._record_recommendation(initial_payload, iteration, "initial")

            self._set_status("analyzing",
                             f"Iteration {iteration}: Skeptic Agent challenging the recommendation")
            skeptic = self._run_agent(SkepticAgent, iteration)
            self.state["adversarial"] = skeptic.output

            initial_payload = scoring.build_recommendation(
                profile=self.profile,
                candidates=self.state["candidates"]["candidates"],
                research=self.state["research"].get("analyses"),
                adversarial=self.state["adversarial"],
                # Pin the proposal that was actually challenged. Adversarial
                # findings change how confident ALTAIR is in it (and can reject
                # it outright); they do not quietly nominate a different model.
                preferred=(self.state.get("proposed") or {}).get("algorithm"),
                stage="initial",
            )
            self._record_recommendation(initial_payload, iteration, "initial")

            iteration_record = {
                "iteration": iteration,
                "recommendation": initial_payload.get("algorithm_name"),
                "adversarial_verdict": skeptic.output.get("verdict"),
                "blocking_challenges": [c["challenge"] for c in
                                        (skeptic.output.get("blocking_challenges") or [])],
            }

            if skeptic.output.get("verdict") == "REJECT" and iteration < self.max_iterations:
                rejected = initial_payload.get("algorithm")
                blocking = skeptic.output.get("blocking_challenges") or []
                self.feedback.extend(
                    f"Iteration {iteration}: {initial_payload.get('algorithm_name')} was rejected by "
                    f"adversarial verification - {c['challenge']} ({c['recommendation']})"
                    for c in blocking[:3]
                )
                self.state["revision_directive"] = {
                    "preferred": None,
                    "demote": [rejected] if rejected else [],
                    "reason": f"Adversarial verification rejected {initial_payload.get('algorithm_name')}: "
                              + "; ".join(c["challenge"] for c in blocking[:2]),
                }
                iteration_record["outcome"] = "adversarial_rejection"
                iterations.append(iteration_record)
                self._mark_superseded(iteration)
                self._set_status("analyzing",
                                 f"Adversarial rejection: returning to multi-agent analysis "
                                 f"(iteration {iteration + 1})")
                continue

            self._set_status("experimenting",
                             f"Iteration {iteration}: Experiment Agent training candidate models")
            experiment = self._run_agent(ExperimentAgent, iteration)
            self.state["experiment"] = experiment.output
            if not experiment.output.get("ran"):
                iteration_record["outcome"] = "experiment_failed"
                iterations.append(iteration_record)
                stop_reason = "experiment_failed"
                experiment_error = experiment.output.get("error") or experiment.summary
                final_payload = initial_payload
                break

            self._set_status("reflecting",
                             f"Iteration {iteration}: Self-Reflection Agent auditing the recommendation")
            reflection = self._run_agent(SelfReflectionAgent, iteration)
            self.state["reflection"] = reflection.output
            self._record_reflection(reflection.output, iteration, experiment.output.get("experiment_id"))

            iteration_record.update({
                "outcome": "reflection_revised" if reflection.output.get("should_change") else "validated",
                "empirical_winner": reflection.output.get("empirical_winner"),
                "reflection_verdict": reflection.output.get("verdict"),
            })
            iterations.append(iteration_record)

            self.attempted.add((self.state.get("proposed") or {}).get("algorithm", ""))

            should_change = bool(reflection.output.get("should_change"))
            preferred = reflection.output.get("preferred_algorithm")
            already_tried = bool(preferred and preferred in self.attempted)

            if should_change and iteration < self.max_iterations and not already_tried:
                failure = reflection.output.get("failure_mode") or "unsupported_recommendation"
                self.feedback.append(
                    f"Iteration {iteration}: {reflection.output.get('original_algorithm')} was not "
                    f"supported by the experimental evidence ({failure}). "
                    f"{reflection.output.get('explanation', '')}"
                )
                self.state["revision_directive"] = {
                    "preferred": preferred,
                    "demote": [reflection.output.get("original_algorithm_key")] if failure in
                              ("original_candidate_failed", "outperformed_by_alternative") else [],
                    "reason": f"Self-reflection found the previous recommendation unsupported "
                              f"({_FAILURE_SHORT.get(failure, failure)}).",
                }
                self._mark_superseded(iteration)
                self._set_status("analyzing",
                                 f"Self-reflection rejected the recommendation: returning to multi-agent "
                                 f"analysis (iteration {iteration + 1})")
                continue

            final_payload = scoring.build_recommendation(
                profile=self.profile,
                candidates=self._reflection_ordered_candidates(reflection.output),
                research=self.state["research"].get("analyses"),
                adversarial=self.state["adversarial"],
                experiment_outcome=self.state.get("experiment_outcome"),
                reflection=reflection.output,
                stage="final",
            )
            self._record_recommendation(final_payload, iteration, "final")
            if not should_change:
                stop_reason = "validated"
            elif already_tried:
                # The revision points back at a candidate that has already been
                # measured, so another iteration would re-derive the same
                # evidence. The revised ranking is adopted and the loop stops.
                stop_reason = "converged_on_revision"
            else:
                stop_reason = "iteration_budget_exhausted"
            break

        if final_payload is None:
            # The loop exhausted its budget without converging. Build the best
            # recommendation available from whatever evidence exists and say so.
            final_payload = scoring.build_recommendation(
                profile=self.profile,
                candidates=self._reflection_ordered_candidates(self.state.get("reflection") or {}),
                research=(self.state.get("research") or {}).get("analyses"),
                adversarial=self.state.get("adversarial"),
                experiment_outcome=self.state.get("experiment_outcome"),
                reflection=self.state.get("reflection"),
                stage="final",
            )
            self._record_recommendation(final_payload, self.project.current_iteration, "final")
            stop_reason = "iteration_budget_exhausted"

        if stop_reason == "experiment_failed":
            # No model was ever measured. Reporting this as a completed analysis
            # would present an untested heuristic as a validated result.
            self._set_status(
                "failed",
                f"No experiment could be run, so the recommendation is unvalidated. {experiment_error} "
                f"The provisional choice ({final_payload.get('algorithm_name')}) rests on dataset "
                "characteristics and agent reasoning only.",
            )
        else:
            self._set_status("complete",
                             f"Final recommendation: {final_payload.get('algorithm_name')} "
                             f"({float(final_payload.get('confidence') or 0):.0%} confidence)")
        return {
            "status": "complete",
            "stop_reason": stop_reason,
            "iterations": iterations,
            "final": final_payload,
            "llm_mode": "llm_augmented" if self.llm else "deterministic",
        }

    # ------------------------------------------------------------------ #
    def _reflection_ordered_candidates(self, reflection: dict) -> list[dict]:
        """Apply the reflection agent's revised ranking to the candidate list."""
        candidates = list((self.state.get("candidates") or {}).get("candidates", []))
        ranking = reflection.get("revised_ranking") or []
        if not ranking:
            return candidates
        order = {row["algorithm"]: row["rank"] for row in ranking}
        return sorted(candidates, key=lambda c: order.get(c["algorithm"], 999))

    def _mark_superseded(self, iteration: int) -> None:
        for row in (self.db.query(Recommendation)
                    .filter_by(project_id=self.project.id, iteration=iteration).all()):
            row.superseded = True
        self.db.commit()

    def _record_reflection(self, output: dict, iteration: int, experiment_id: str | None) -> None:
        row = ReflectionRun(
            project_id=self.project.id,
            experiment_id=experiment_id,
            iteration=iteration,
            original_algorithm=output.get("original_algorithm") or "",
            supported=bool(output.get("supported")),
            should_change=bool(output.get("should_change")),
            revised_algorithm=output.get("revised_algorithm"),
            failure_mode=output.get("failure_mode"),
            verdict=output.get("verdict") or "validated",
            explanation=output.get("explanation") or "",
            evidence=output.get("evidence") or [],
            revised_ranking=output.get("revised_ranking") or [],
            triggered_new_iteration=bool(output.get("should_change")
                                         and iteration < self.max_iterations),
        )
        self.db.add(row)
        self.db.commit()


def tool_catalog() -> dict:
    return registry.catalog()


_FAILURE_SHORT = {
    "original_candidate_failed": "it produced no measurable result",
    "outperformed_by_alternative": "a different candidate measurably outperformed it",
    "unjustified_complexity": "a simpler model matched it within noise",
    "no_results": "no candidate produced usable metrics",
}
