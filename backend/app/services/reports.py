"""Research report generation.

The report is assembled from persisted artefacts only - profiles, agent runs,
experiments, metrics and reflection records. Nothing is regenerated or
re-inferred at render time, so the report is a faithful account of what
happened, including the cases where ALTAIR changed its mind.
"""
from __future__ import annotations

from sqlalchemy import func
from sqlalchemy.orm import Session

from ..core import algorithms as algo
from ..core.experiments import METRIC_LABELS
from ..errors import NotFoundError
from ..llm.provider import provider_status
from ..models import AgentRun, Experiment, Project, Recommendation, ReflectionRun, Report
from ..tracking import mlflow_tracking
from .experiments import serialize_experiment


def _section(key: str, title: str, body: str, **data) -> dict:
    return {"key": key, "title": title, "body": body, "data": data}


def _fmt(value, digits: int = 4) -> str:
    if value is None:
        return "n/a"
    if isinstance(value, float):
        return f"{value:.{digits}f}"
    return str(value)


def build_report_payload(db: Session, project: Project) -> dict:
    dataset = project.active_dataset
    profile_row = dataset.profile if dataset else None
    profile = profile_row.profile if profile_row else {}

    recommendations = sorted(project.recommendations, key=lambda r: (r.iteration, r.stage))
    initial = next((r for r in recommendations if r.stage == "initial"), None)
    final = next((r for r in reversed(recommendations) if r.stage == "final"), None)
    experiments = sorted(project.experiments, key=lambda e: e.sequence)
    reflections = sorted(project.reflection_runs, key=lambda r: r.iteration)
    agent_runs = sorted(project.agent_runs, key=lambda r: (r.iteration, r.started_at))

    sections: list[dict] = []

    # --- Dataset Overview ---
    if profile:
        sections.append(_section(
            "dataset_overview", "Dataset Overview",
            f"The dataset '{dataset.name}' contains {profile['rows']:,} rows and {profile['features']} "
            f"columns: {profile['numerical_features']} numerical, {profile['categorical_features']} "
            f"categorical, {profile['datetime_features']} datetime and {profile['text_features']} "
            f"free-text. {profile['missing_ratio']:.2%} of cells are missing and "
            f"{profile['duplicate_rows']:,} rows are exact duplicates. "
            + (f"Profiling used a {profile['rows']:,}-row sample of a larger file."
               if profile.get("sampled") else ""),
            rows=profile["rows"], columns=profile["features"],
            numerical=profile["numerical_features"], categorical=profile["categorical_features"],
            missing_ratio=profile["missing_ratio"], duplicates=profile["duplicate_rows"],
            sampled=profile.get("sampled", False),
        ))

        # --- Problem Identification ---
        sections.append(_section(
            "problem_identification", "Problem Identification",
            f"ALTAIR identified the task as {profile['task'].replace('_', ' ')} at "
            f"{float(profile.get('task_confidence') or 0):.0%} confidence. {profile.get('task_reason', '')} "
            f"The target column is '{profile.get('target')}', "
            + ("selected by the researcher." if profile.get("target_source") == "user"
               else "inferred automatically by ALTAIR; the researcher can override it."),
            task=profile["task"], confidence=profile.get("task_confidence"),
            reason=profile.get("task_reason"), target=profile.get("target"),
            target_source=profile.get("target_source"), n_classes=profile.get("n_classes"),
        ))

        # --- Dataset Characteristics ---
        warnings = profile.get("warnings") or []
        sections.append(_section(
            "dataset_characteristics", "Dataset Characteristics",
            f"There are {profile['usable_feature_count']} usable predictors after excluding "
            f"{len(profile.get('id_like_features') or [])} identifier-like and "
            f"{len(profile.get('constant_features') or [])} constant/near-constant column(s), giving "
            f"{profile.get('samples_per_feature')} rows per feature. "
            + (f"Class imbalance is {profile['imbalance']['ratio']:.1f}:1. " if profile.get("imbalance") else "")
            + (f"{len(warnings)} data-quality warning(s) were raised." if warnings else
               "No data-quality warnings were raised."),
            usable_features=profile["usable_feature_count"],
            samples_per_feature=profile.get("samples_per_feature"),
            imbalance=profile.get("imbalance"), class_distribution=profile.get("class_distribution"),
            warnings=warnings, top_predictors=profile.get("top_predictors"),
            target_relationships=(profile.get("target_relationships") or [])[:10],
            leakage_risks=profile.get("leakage_risks"),
        ))

    # --- Candidate Algorithms ---
    selection_runs = [r for r in agent_runs if r.agent_key == "algorithm_selector"]
    latest_selection = selection_runs[-1] if selection_runs else None
    candidates = (latest_selection.output or {}).get("candidates", []) if latest_selection else []
    if candidates:
        sections.append(_section(
            "candidate_algorithms", "Candidate Algorithms",
            f"{len(candidates)} candidates were shortlisted across "
            f"{len({c.get('family') for c in candidates})} model families, scored against the Dataset "
            "Profile by ALTAIR's deterministic suitability model. Candidates whose implementation library "
            "is unavailable in this deployment are listed as excluded rather than silently dropped.",
            candidates=candidates,
            excluded=(latest_selection.output or {}).get("excluded", []),
        ))

    # --- Agent Analysis ---
    if agent_runs:
        by_agent: dict[str, dict] = {}
        for run in agent_runs:
            by_agent[run.agent_key] = {
                "agent": run.agent_key, "iteration": run.iteration, "status": run.status,
                "summary": run.summary, "rationale": run.rationale, "evidence": run.evidence,
                "findings": run.findings, "reasoning_source": run.reasoning_source,
                "tool_calls": [c["tool"] for c in (run.tool_calls or [])],
            }
        sources = {r.reasoning_source for r in agent_runs}
        sections.append(_section(
            "agent_analysis", "Agent Analysis",
            f"{len(agent_runs)} agent run(s) were executed across {project.current_iteration} "
            f"iteration(s). Reasoning source: "
            + ("LLM-augmented on top of deterministic analysis." if "llm_augmented" in sources
               else "fully deterministic - no LLM provider was configured, so every conclusion comes from "
                    "ALTAIR's rule-based engines.")
            + " Deterministic components computed all measurements; the language model, when present, only "
              "interpreted and articulated them.",
            agents=list(by_agent.values()), reasoning_sources=sorted(sources),
            llm=provider_status(),
        ))

    # --- Adversarial Verification ---
    skeptic_runs = [r for r in agent_runs if r.agent_key == "skeptic_agent"]
    if skeptic_runs:
        all_challenges = []
        for run in skeptic_runs:
            for challenge in (run.output or {}).get("challenges", []):
                all_challenges.append({**challenge, "iteration": run.iteration})
        verdicts = [(r.iteration, (r.output or {}).get("verdict")) for r in skeptic_runs]
        rejections = [i for i, v in verdicts if v == "REJECT"]
        sections.append(_section(
            "adversarial_verification", "Adversarial Verification",
            f"The Skeptic Agent ran {len(skeptic_runs)} time(s) and raised {len(all_challenges)} "
            f"challenge(s). "
            + (f"It returned REJECT on iteration(s) {', '.join(map(str, rejections))}, which returned the "
               "pipeline to multi-agent analysis." if rejections
               else "No iteration was rejected outright; the remaining challenges are recorded as caveats."),
            challenges=all_challenges, verdicts=[{"iteration": i, "verdict": v} for i, v in verdicts],
            checks=(skeptic_runs[-1].output or {}).get("checks_performed", []),
        ))

    # --- Experimental Methodology ---
    if experiments:
        last = experiments[-1]
        sections.append(_section(
            "experimental_methodology", "Experimental Methodology",
            f"Each candidate was trained on {last.n_train_rows:,} rows and evaluated on "
            f"{last.n_test_rows:,} held-out rows, with {last.cv_folds}-fold cross-validation on the "
            f"training split only (random seed {last.random_seed}, identical for every model). "
            f"Selection metric: {METRIC_LABELS.get(last.primary_metric, last.primary_metric)}. "
            f"{last.primary_metric_reason} "
            "Preprocessing was fitted inside each model's pipeline on training folds only, so no test-set "
            "statistics reached any model.",
            random_seed=last.random_seed, cv_folds=last.cv_folds,
            n_train_rows=last.n_train_rows, n_test_rows=last.n_test_rows,
            primary_metric=last.primary_metric, primary_metric_reason=last.primary_metric_reason,
            preprocessing=last.preprocessing, tracking=mlflow_tracking.status(),
        ))

        # --- Model Comparison ---
        serialized = [serialize_experiment(e) for e in experiments]
        sections.append(_section(
            "model_comparison", "Model Comparison",
            "Measured performance for every candidate. Models that failed or were skipped are shown with "
            "their reason and no score - ALTAIR does not fill gaps with estimates.",
            experiments=serialized,
        ))

    # --- Self-Reflection ---
    if reflections:
        changed = [r for r in reflections if r.should_change]
        sections.append(_section(
            "self_reflection", "Self-Reflection",
            f"Self-reflection ran {len(reflections)} time(s). "
            + (f"On {len(changed)} occasion(s) it found the original recommendation unsupported and "
               "revised it." if changed
               else "It found the original recommendation supported by the experimental evidence on every "
                    "occasion."),
            reflections=[{
                "iteration": r.iteration, "supported": r.supported, "should_change": r.should_change,
                "verdict": r.verdict, "failure_mode": r.failure_mode,
                "original_algorithm": r.original_algorithm, "revised_algorithm": r.revised_algorithm,
                "explanation": r.explanation, "evidence": r.evidence,
                "triggered_new_iteration": r.triggered_new_iteration,
            } for r in reflections],
        ))

    # --- Final Recommendation (with the initial one alongside) ---
    decision_changed = bool(
        initial and final and initial.algorithm_key != final.algorithm_key
    )
    if final or initial:
        chosen = final or initial
        body = (
            f"Initial recommendation (before any experiment): "
            f"{initial.algorithm_name if initial else 'n/a'}"
            + (f" at {initial.confidence:.0%} confidence. " if initial else ". ")
            + f"Final recommendation: {chosen.algorithm_name} using "
              f"{algo.LIBRARIES[chosen.library].name if chosen.library in algo.LIBRARIES else chosen.library} "
              f"at {chosen.confidence:.0%} confidence. "
            + ("ALTAIR changed its decision during the process; the reason is recorded in the "
               "Self-Reflection and Adversarial Verification sections."
               if decision_changed else
               "ALTAIR's initial and final recommendations agree, and the final confidence additionally "
               "reflects measured performance.")
        )
        sections.append(_section(
            "final_recommendation", "Final Recommendation", body,
            initial=serialize_recommendation(initial) if initial else None,
            final=serialize_recommendation(chosen),
            decision_changed=decision_changed,
        ))

    # --- Limitations ---
    limitations = _limitations(profile, experiments, project, reflections)
    sections.append(_section(
        "limitations", "Limitations",
        "The following constrain how far these results generalise.",
        limitations=limitations,
    ))

    # --- Experiment History ---
    sections.append(_section(
        "experiment_history", "Experiment History",
        f"{project.current_iteration} iteration(s) of the self-reflective loop were executed.",
        timeline=build_timeline(project),
    ))

    summary = {
        "project": project.name,
        "task": project.detected_task,
        "initial_recommendation": initial.algorithm_name if initial else None,
        "final_recommendation": (final or initial).algorithm_name if (final or initial) else None,
        "decision_changed": decision_changed,
        "iterations": project.current_iteration,
        "experiments": len(experiments),
        "agent_runs": len(agent_runs),
    }
    return {"sections": sections, "summary": summary, "initial": initial, "final": final,
            "decision_changed": decision_changed}


def serialize_recommendation(row: Recommendation | None) -> dict | None:
    if row is None:
        return None
    return {
        "id": row.id, "iteration": row.iteration, "stage": row.stage,
        "algorithm": row.algorithm_key, "algorithm_name": row.algorithm_name,
        "library": row.library, "library_reason": row.library_reason,
        "confidence": row.confidence, "score_breakdown": row.score_breakdown,
        "justifications": row.justifications, "alternatives": row.alternatives,
        "candidates": row.candidates, "adversarial_verdict": row.adversarial_verdict,
        "superseded": row.superseded,
        "created_at": row.created_at.isoformat() if row.created_at else None,
    }


def _limitations(profile: dict, experiments: list[Experiment], project: Project,
                 reflections: list[ReflectionRun]) -> list[str]:
    out: list[str] = []
    if profile:
        if profile.get("sampled"):
            out.append(f"Profiling used a {profile['rows']:,}-row sample of a larger file; statistics are "
                       "estimates over that sample.")
        for warning in profile.get("warnings") or []:
            if warning["severity"] in ("high", "medium"):
                out.append(warning["message"])
    if experiments:
        last = experiments[-1]
        out.append(f"Models were evaluated with default hyperparameters at a fixed random seed "
                   f"({last.random_seed}); no hyperparameter search was performed, so the ranking reflects "
                   "out-of-the-box behaviour rather than tuned potential.")
        out.append(f"Held-out performance was measured on a single {last.n_test_rows:,}-row test split; "
                   "the cross-validation standard deviation is the appropriate uncertainty estimate.")
        failed = [m for e in experiments for m in e.models if m.status in ("failed", "skipped")]
        if failed:
            out.append(f"{len(failed)} candidate run(s) did not complete "
                       f"({', '.join(sorted({m.algorithm_name for m in failed}))}), so those algorithms "
                       "were not ruled out on evidence.")
    else:
        out.append("No experiments were executed, so the recommendation rests on dataset characteristics "
                   "and agent reasoning alone.")
    unavailable = [lib["name"] for lib in algo.library_status() if not lib["available"]]
    if unavailable:
        out.append(f"The following libraries were unavailable in this deployment and their algorithms "
                   f"could not be evaluated: {', '.join(unavailable)}.")
    if reflections and reflections[-1].should_change:
        out.append("The final iteration's self-reflection still recommended a change, but the iteration "
                   "budget was exhausted; treat the final recommendation as provisional.")
    if not provider_status()["configured"]:
        out.append("No LLM provider was configured, so agent narratives come from ALTAIR's deterministic "
                   "rule engines. Measurements and the final decision are unaffected.")
    return out


def build_timeline(project: Project) -> list[dict]:
    """Chronological decision trail for the project history view."""
    events: list[dict] = []
    for rec in sorted(project.recommendations, key=lambda r: (r.iteration, r.stage != "initial")):
        events.append({
            "type": "recommendation", "iteration": rec.iteration, "stage": rec.stage,
            "title": f"{'Initial' if rec.stage == 'initial' else 'Final'} recommendation",
            "detail": f"{rec.algorithm_name} ({rec.confidence:.0%} confidence)",
            "algorithm": rec.algorithm_name, "superseded": rec.superseded,
            "timestamp": rec.created_at.isoformat() if rec.created_at else None,
        })
    for run in project.agent_runs:
        if run.agent_key == "skeptic_agent" and (run.output or {}).get("verdict"):
            verdict = run.output["verdict"]
            events.append({
                "type": "adversarial", "iteration": run.iteration, "stage": verdict,
                "title": f"Adversarial verification: {verdict}",
                "detail": run.summary,
                "timestamp": run.finished_at.isoformat() if run.finished_at else None,
            })
    for experiment in project.experiments:
        events.append({
            "type": "experiment", "iteration": experiment.iteration, "stage": experiment.status,
            "title": f"{experiment.name}",
            "detail": f"{len([m for m in experiment.models if m.status == 'complete'])} model(s) "
                      f"evaluated on {METRIC_LABELS.get(experiment.primary_metric, experiment.primary_metric)}",
            "experiment_id": experiment.id,
            "timestamp": experiment.finished_at.isoformat() if experiment.finished_at else None,
        })
    for reflection in project.reflection_runs:
        events.append({
            "type": "reflection", "iteration": reflection.iteration, "stage": reflection.verdict,
            "title": f"Self-reflection: {reflection.verdict}",
            "detail": reflection.explanation[:400],
            "triggered_new_iteration": reflection.triggered_new_iteration,
            "timestamp": reflection.created_at.isoformat() if reflection.created_at else None,
        })
    events.sort(key=lambda e: (e["iteration"], e["timestamp"] or ""))
    return events


def render_markdown(project: Project, payload: dict) -> str:
    lines = [f"# ALTAIR Research Report - {project.name}", ""]
    summary = payload["summary"]
    lines += [
        f"**Task:** {summary['task']}  ",
        f"**Initial recommendation:** {summary['initial_recommendation']}  ",
        f"**Final recommendation:** {summary['final_recommendation']}  ",
        f"**Decision changed:** {'Yes' if summary['decision_changed'] else 'No'}  ",
        f"**Iterations:** {summary['iterations']}  |  **Experiments:** {summary['experiments']}  |  "
        f"**Agent runs:** {summary['agent_runs']}",
        "",
    ]
    for section in payload["sections"]:
        lines += [f"## {section['title']}", "", section["body"], ""]
        data = section.get("data") or {}
        if section["key"] == "model_comparison":
            for experiment in data.get("experiments", []):
                label = experiment["primary_metric_label"]
                lines.append(f"### {experiment['name']} ({experiment['status']})")
                lines.append("")
                lines.append(f"| Model | Library | {label} | CV mean | CV std | Train (s) |")
                lines.append("| --- | --- | --- | --- | --- | --- |")
                for model in experiment["models"]:
                    if model["status"] != "complete":
                        lines.append(f"| {model['name']} | {model['library']} | "
                                     f"{model['status']}: {(model['error'] or '')[:60]} | - | - | - |")
                        continue
                    lines.append(
                        f"| {model['name']} | {model['library']} | {_fmt(model['primary_score'])} | "
                        f"{_fmt(model['cv_mean'])} | {_fmt(model['cv_std'])} | "
                        f"{_fmt(model['train_seconds'], 2)} |"
                    )
                lines.append("")
        elif section["key"] == "adversarial_verification":
            for challenge in data.get("challenges", []):
                lines += [
                    f"**Challenge (iteration {challenge.get('iteration')}):** {challenge['challenge']}",
                    "", f"- **Risk:** {challenge['risk']}",
                    f"- **Severity:** {challenge['severity'].upper()}",
                    f"- **Evidence:** {challenge['evidence']}",
                    f"- **Recommendation:** {challenge['recommendation']}", "",
                ]
        elif section["key"] == "final_recommendation":
            final = data.get("final") or {}
            for justification in final.get("justifications", []):
                lines.append(f"- {justification}")
            lines.append("")
            if final.get("alternatives"):
                lines += ["**Alternatives**", "", "| Model | Confidence |", "| --- | --- |"]
                for alt in final["alternatives"]:
                    lines.append(f"| {alt['name']} | {alt['confidence']:.0%} |")
                lines.append("")
        elif section["key"] == "limitations":
            for item in data.get("limitations", []):
                lines.append(f"- {item}")
            lines.append("")
        elif section["key"] == "experiment_history":
            for event in data.get("timeline", []):
                lines.append(f"- **Iteration {event['iteration']} - {event['title']}**: {event['detail']}")
            lines.append("")
    return "\n".join(lines)


def generate_report(db: Session, project: Project) -> Report:
    payload = build_report_payload(db, project)
    version = int(
        db.query(func.coalesce(func.max(Report.version), 0))
        .filter(Report.project_id == project.id).scalar() or 0
    ) + 1
    report = Report(
        project_id=project.id,
        title=f"ALTAIR Research Report - {project.name}",
        version=version,
        sections=payload["sections"],
        summary=payload["summary"],
        markdown=render_markdown(project, payload),
        initial_recommendation=payload["summary"]["initial_recommendation"],
        final_recommendation=payload["summary"]["final_recommendation"],
        decision_changed=payload["decision_changed"],
    )
    # Append through the relationship so a caller holding this Project sees the
    # new report without an explicit refresh.
    project.reports.append(report)
    db.add(report)
    db.commit()
    return report


def latest_report(db: Session, project: Project) -> Report:
    if not project.reports:
        raise NotFoundError(
            "No report has been generated for this project yet.",
            remedy="Run the analysis first; a report is generated automatically when it completes.",
        )
    return sorted(project.reports, key=lambda r: r.version)[-1]
