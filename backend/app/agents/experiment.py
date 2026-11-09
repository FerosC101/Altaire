"""Experiment Agent - turns recommendations into executed experiments."""
from __future__ import annotations

from ..core import experiments as exp
from .base import AgentContext, AgentOutput, BaseAgent


class ExperimentAgent(BaseAgent):
    key = "experiment_agent"
    name = "Experiment Agent"
    role = "Executes and measures the candidate comparison"
    description = (
        "Converts the candidate shortlist into an executable experiment: preprocessing, train/test split, "
        "stratified cross-validation, training, evaluation and metric recording. It reports measured "
        "numbers only - it never estimates a score."
    )
    tools = ("create_experiment", "run_experiment", "track_experiment", "compare_models")

    def run(self, ctx: AgentContext) -> AgentOutput:
        candidates = (ctx.state.get("candidates") or {}).get("candidates", [])
        if not candidates:
            return AgentOutput(
                summary="No experiment run: there were no candidates to test.",
                current_task="Experiment execution",
                rationale=["The candidate shortlist was empty."],
                output={"ran": False},
            )
        if not ctx.profile.get("task_supported"):
            return AgentOutput(
                summary="No experiment run: the detected task is outside the supported set.",
                current_task="Experiment execution",
                rationale=[ctx.profile.get("task_reason", "Unsupported task.")],
                findings=[self.finding("Experiment skipped", ctx.profile.get("task_reason", ""),
                                       severity="high")],
                output={"ran": False},
            )

        keys = [c["algorithm"] for c in candidates]
        created = self.call_tool(
            ctx, "create_experiment", candidates=keys,
            name=f"Iteration {ctx.iteration} candidate comparison",
        )
        experiment_id = created.get("experiment_id")
        if not experiment_id:
            return AgentOutput(
                summary="The experiment could not be created.",
                current_task="Experiment execution",
                rationale=["The experiment service did not return an identifier."],
                findings=[self.finding("Experiment creation failed",
                                       created.get("error", "Unknown error."), severity="high")],
                output={"ran": False},
            )

        run = self.call_tool(ctx, "run_experiment", experiment_id=experiment_id)
        outcome = ctx.state.get("experiment_outcome")
        if not outcome:
            reason = (run.get("error")
                      or self.last_tool_error("run_experiment")
                      or "The experiment engine returned no results.")
            return AgentOutput(
                summary=f"The experiment could not run: {reason}",
                current_task="Experiment execution",
                rationale=[
                    reason,
                    "Without measured results the recommendation cannot be validated empirically, so it "
                    "remains provisional.",
                ],
                findings=[self.finding("Experiment failed", reason, severity="high")],
                output={"ran": False, "experiment_id": experiment_id, "error": reason},
            )

        self.call_tool(ctx, "track_experiment", experiment_id=experiment_id)
        comparison = self.call_tool(ctx, "compare_models")

        metric = outcome["primary_metric"]
        results = outcome["results"]
        completed = [r for r in results if r.status == "complete"]
        failed = [r for r in results if r.status == "failed"]
        skipped = [r for r in results if r.status == "skipped"]

        rationale = [
            f"Trained {len(completed)} of {len(results)} candidates on "
            f"{outcome['n_train_rows']:,} training rows and evaluated them on "
            f"{outcome['n_test_rows']:,} held-out rows, with {outcome['cv_folds']}-fold "
            "cross-validation on the training split only.",
            f"Selection metric: {exp.METRIC_LABELS.get(metric, metric)}. {outcome['primary_metric_reason']}",
            "Preprocessing was fitted inside each model's pipeline on training folds only, so no test-set "
            "statistics reached any model.",
        ]
        if failed:
            rationale.append(
                f"{len(failed)} candidate(s) failed to train and are reported as failures rather than "
                "being silently dropped: "
                + "; ".join(f"{r.algorithm_name} - {(r.error or '')[:100]}" for r in failed[:3])
            )
        if skipped:
            rationale.append(
                f"{len(skipped)} candidate(s) were skipped because their library is unavailable: "
                + ", ".join(r.algorithm_name for r in skipped)
            )
        if outcome.get("sampled_from"):
            rationale.append(
                f"The dataset was subsampled from {outcome['sampled_from']:,} to "
                f"{outcome['n_train_rows'] + outcome['n_test_rows']:,} rows to stay inside the configured "
                "training budget; this is recorded in the report's limitations."
            )

        ranking = comparison.get("ranking", [])
        findings = [
            self.finding(
                f"#{i + 1} {row['name']}",
                f"{exp.METRIC_LABELS.get(metric, metric)} {row['primary_score']:.4f}, "
                f"cross-validation {row['cv_mean']:.4f} +/- {row['cv_std']:.4f}, "
                f"trained in {row['train_seconds']:.2f}s.",
                severity="info", category="result",
                algorithm=row["algorithm"], primary_score=row["primary_score"],
            )
            for i, row in enumerate(ranking)
        ]
        for r in failed:
            findings.append(self.finding(f"{r.algorithm_name} failed", r.error or "Unknown error.",
                                         severity="medium", category="failure", algorithm=r.algorithm_key))
        separation = comparison.get("separation")
        if separation:
            findings.append(self.finding(
                "Separation between the top two models",
                separation["interpretation"],
                severity="info" if separation["statistically_separated"] else "medium",
                category="separation",
            ))

        return AgentOutput(
            summary=(f"{len(completed)} model(s) evaluated; "
                     f"{ranking[0]['name']} leads on {exp.METRIC_LABELS.get(metric, metric)} "
                     f"({ranking[0]['primary_score']:.4f})." if ranking
                     else "No model produced a usable score."),
            current_task="Model training, cross-validation and evaluation",
            rationale=rationale,
            evidence=[
                self.evidence_item(f"{row['algorithm']}.{metric}", round(row["primary_score"], 6),
                                   "held_out_test_split",
                                   note=f"CV {row['cv_mean']:.4f} +/- {row['cv_std']:.4f}")
                for row in ranking
            ],
            findings=findings,
            output={
                "ran": True,
                "experiment_id": experiment_id,
                "primary_metric": metric,
                "primary_metric_reason": outcome["primary_metric_reason"],
                "ranking": ranking,
                "separation": separation,
                "failed": [{"algorithm": r.algorithm_key, "name": r.algorithm_name, "error": r.error}
                           for r in failed],
                "skipped": [{"algorithm": r.algorithm_key, "name": r.algorithm_name, "reason": r.error}
                            for r in skipped],
                "n_train_rows": outcome["n_train_rows"],
                "n_test_rows": outcome["n_test_rows"],
                "cv_folds": outcome["cv_folds"],
            },
        )
