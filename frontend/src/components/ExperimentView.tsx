"use client";

import { useState } from "react";
import type { Experiment, ExperimentModel } from "@/lib/types";
import { ModelComparisonChart, PredictionScatter, RocCurveChart } from "./charts";
import { Card, Disclosure, Figure, Label, Pill, ProgressBar, SectionHeader, Table, TableCaption, Td, Th, statusTone } from "./ui";
import { count, formatMetricValue, metric, percent, seconds, titleCase } from "@/lib/format";

const CLASSIFICATION_METRICS = ["accuracy", "precision_macro", "recall_macro", "f1_macro", "roc_auc"];
const REGRESSION_METRICS = ["mae", "mse", "rmse", "r2"];

function metricColumns(experiment: Experiment): string[] {
  const isRegression = experiment.task_type === "regression";
  const wanted = isRegression ? REGRESSION_METRICS : CLASSIFICATION_METRICS;
  const present = new Set<string>();
  experiment.models.forEach((m) => Object.keys(m.metrics || {}).forEach((k) => present.add(k)));
  const ordered = wanted.filter((m) => present.has(m));
  // Always show the selection metric even if it is outside the usual set.
  if (!ordered.includes(experiment.primary_metric) && present.has(experiment.primary_metric)) {
    ordered.unshift(experiment.primary_metric);
  }
  return ordered;
}

export function ExperimentView({ experiment, compact = false }: { experiment: Experiment; compact?: boolean }) {
  const [selected, setSelected] = useState<string | null>(null);
  const completed = experiment.models.filter((m) => m.status === "complete");
  const incomplete = experiment.models.filter((m) => m.status !== "complete");
  const columns = metricColumns(experiment);
  const winner = completed.find((m) => m.rank === 1);
  const detailModel = experiment.models.find((m) => m.id === selected);

  return (
    <div className="space-y-6">
      <Card>
        <SectionHeader
          title={experiment.name}
          description={
            <>
              {titleCase(experiment.task_type)} · {experiment.models.length} model
              {experiment.models.length === 1 ? "" : "s"} · seed {experiment.random_seed} ·{" "}
              {experiment.cv_folds}-fold cross-validation
              {experiment.n_train_rows != null && <> · {count(experiment.n_train_rows)} train / {count(experiment.n_test_rows)} test rows</>}
            </>
          }
          action={<Pill tone={statusTone(experiment.status)}>{experiment.status}</Pill>}
        />

        {(experiment.status === "running" || experiment.status === "queued") && (
          <div className="mb-4">
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="text-ink-700">{experiment.stage}</span>
              <span className="tabular text-ink-500">{percent(experiment.progress, 0)}</span>
            </div>
            <ProgressBar value={experiment.progress} indeterminate={experiment.status === "queued"} />
          </div>
        )}

        {experiment.error && (
          <div role="alert" className="mb-4 rounded-sm border border-line border-l-4 border-l-accent bg-elevated px-3 py-2">
            <p className="text-[13px] leading-relaxed text-accent-ink">{experiment.error}</p>
          </div>
        )}

        {/* The choice of selection metric is a research decision, so it is stated
            rather than assumed. */}
        <div className="rule-top rule-bottom py-3.5">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <Label>Selection metric</Label>
            <span className="text-[14px] font-semibold text-ink-900">{experiment.primary_metric_label}</span>
            <span className="text-xs text-ink-500">
              ({experiment.selection_basis === "cross_validation" ? "cross-validated mean" : "held-out split"},
              {experiment.higher_is_better ? " higher is better" : " lower is better"})
            </span>
          </div>
          <details className="group mt-1">
            <summary className="cursor-pointer list-none text-[13px] text-ink-700 underline underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-ink-800 [&::-webkit-details-marker]:hidden">
              <span className="group-open:hidden">Why this metric?</span><span className="hidden group-open:inline">Hide</span>
            </summary>
            <p className="mt-1.5 font-serif text-[15px] leading-relaxed text-ink-700">{experiment.primary_metric_reason}</p>
          </details>
          {experiment.ranking_agreement && !experiment.ranking_agreement.agree && (
            <p className="mt-2 border-t border-line-soft pt-2 text-[13px] leading-relaxed text-ink-800">
              <span className="mr-1.5 bg-highlight px-1 font-mono text-[11px] uppercase tracking-[0.08em] text-ink-900">Caution</span>
              Cross-validation and the held-out split disagree on the winner (CV: {experiment.ranking_agreement.cv_winner},
              held-out: {experiment.ranking_agreement.holdout_winner}). ALTAIR selects on the cross-validated
              estimate; the disagreement is recorded as a limitation.
            </p>
          )}
        </div>
      </Card>

      {completed.length > 0 && (
        <section className="space-y-6">
          <Figure number={1} title="Model comparison"
                  caption={`${experiment.primary_metric_label} by model, ranked. Error bars show the fold-to-fold standard deviation — differences smaller than these are not evidence. The selected model is marked in red.`}>
          <ModelComparisonChart
            metricName={experiment.primary_metric}
            metricLabel={experiment.primary_metric_label}
            higherIsBetter={experiment.higher_is_better}
            models={completed.map((m) => ({
              name: m.name, score: m.primary_score ?? 0, std: m.cv_std,
              holdout: m.holdout_score, selected: m.rank === 1,
            }))}
          />
          </Figure>

          <div>
            <TableCaption number={1}>
              Model comparison. Metric columns show held-out test performance; the CV column is what the ranking uses.
              Select a model to inspect it.
            </TableCaption>
            <Table>
              <thead>
                <tr>
                  <Th>#</Th>
                  <Th>Model</Th>
                  <Th>Library</Th>
                  {columns.map((column) => (
                    <Th key={column} align="right">{experiment.metric_labels[column] ?? column}</Th>
                  ))}
                  <Th align="right">CV mean ± std</Th>
                  <Th align="right">Train</Th>
                </tr>
              </thead>
              <tbody>
                {completed.map((model) => (
                  <tr key={model.id}
                      onClick={() => setSelected(selected === model.id ? null : model.id)}
                      className={`cursor-pointer transition-colors ${model.rank === 1 ? "bg-elevated font-bold" : "hover:bg-ink-50"}`}>
                    <Td mono>{model.rank}</Td>
                    <Td>
                      <button type="button" aria-expanded={selected === model.id}
                              onClick={(e) => { e.stopPropagation(); setSelected(selected === model.id ? null : model.id); }}
                              className="rounded-sm text-left text-ink-900 underline-offset-2 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink-800">
                        {model.name}
                      </button>
                      {model.rank === 1 && <Pill tone="critical" className="ml-2">best</Pill>}
                    </Td>
                    <Td><span className="font-normal text-ink-600">{model.library}</span></Td>
                    {columns.map((column) => (
                      <Td key={column} align="right" mono
                          className={column === experiment.primary_metric ? "font-bold text-ink-900" : ""}>
                        {formatMetricValue(column, model.metrics?.[column])}
                      </Td>
                    ))}
                    <Td align="right" mono>
                      {model.cv_mean != null ? `${metric(model.cv_mean)} ± ${metric(model.cv_std, 3)}` : "—"}
                    </Td>
                    <Td align="right" mono>{seconds(model.train_seconds)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        </section>
      )}

      {incomplete.length > 0 && (
        <Card>
          <SectionHeader title="Models that did not produce a score" level={3}
                         description="Reported rather than dropped: an untested candidate has not been ruled out on evidence." />
          <div className="border-y border-ink-800">
            {incomplete.map((model) => (
              <div key={model.id} className="flex gap-3 border-b border-ink-800 py-2.5 last:border-b-0">
                <Pill tone={model.status === "failed" ? "critical" : "caution"} className="mt-0.5 shrink-0">
                  {model.status}
                </Pill>
                <div className="min-w-0">
                  <div className="text-[14px] font-semibold text-ink-900">{model.name}</div>
                  <p className="mt-0.5 break-words text-[13px] leading-relaxed text-accent-ink">
                    {model.error ?? "No reason recorded."}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {!compact && detailModel && <ModelDetail experiment={experiment} model={detailModel} firstFigure={completed.length > 0 ? 2 : 1} />}

      {!compact && (
        <div className="border-t border-ink-800">
        <Disclosure summary="Methodology"
                    meta={<span className="font-mono text-[12px] text-ink-500">seed {experiment.random_seed} · {experiment.cv_folds}-fold CV</span>}>
          <p className="mb-3 font-serif text-[16px] leading-relaxed text-ink-800">
            {titleCase(experiment.task_type)} models were trained with random seed {experiment.random_seed} and
            evaluated by {experiment.cv_folds}-fold cross-validation
            {experiment.n_train_rows != null && <> on {count(experiment.n_train_rows)} training rows, with {count(experiment.n_test_rows)} rows held out for testing</>}.
            Models were ranked by {experiment.primary_metric_label}.
          </p>
          <dl className="grid gap-x-8 gap-y-2 text-[13px] sm:grid-cols-2">
            <Detail label="Random seed" value={String(experiment.random_seed)} />
            <Detail label="Cross-validation" value={`${experiment.cv_folds}-fold${experiment.task_type !== "regression" ? ", stratified" : ""}`} />
            <Detail label="Training rows" value={count(experiment.n_train_rows)} />
            <Detail label="Held-out rows" value={count(experiment.n_test_rows)} />
            <Detail label="Duration" value={experiment.duration_ms ? `${(experiment.duration_ms / 1000).toFixed(1)}s` : "—"} />
            <Detail label="Tracking" value={experiment.mlflow_run_id ? `MLflow ${experiment.mlflow_run_id.slice(0, 8)}` : "ALTAIR database"} />
          </dl>
          {experiment.preprocessing && Object.keys(experiment.preprocessing).length > 0 && (
            <div className="mt-4 border-t border-line-soft pt-3">
              <Label>Preprocessing</Label>
              <p className="mt-1.5 font-serif text-[15px] leading-relaxed text-ink-800">
                {String((experiment.preprocessing as any).strategy ?? "")}
              </p>
              <dl className="mt-2 grid gap-x-8 gap-y-1 text-xs sm:grid-cols-2">
                <Detail label="Numeric features" value={String((experiment.preprocessing as any).numeric_features ?? "—")} />
                <Detail label="Categorical features" value={String((experiment.preprocessing as any).categorical_features ?? "—")} />
              </dl>
              {(experiment.preprocessing as any).dropped && (
                <div className="mt-2 space-y-1">
                  {Object.entries((experiment.preprocessing as any).dropped as Record<string, string[]>).map(([reason, cols]) => (
                    <p key={reason} className="text-xs text-ink-600">
                      <span className="font-semibold text-ink-800">Dropped ({reason}): </span>
                      <span className="font-mono text-[11.5px]">{cols.join(", ")}</span>
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}
        </Disclosure>
        </div>
      )}
    </div>
  );
}

function ModelDetail({
  experiment, model, firstFigure,
}: { experiment: Experiment; model: ExperimentModel; firstFigure: number }) {
  const extras = (model.extras ?? {}) as Record<string, any>;
  const roc = extras.roc_curve as { fpr: number; tpr: number }[] | undefined;
  const residuals = extras.residual_sample as { actual: number; predicted: number }[] | undefined;
  const confusion = extras.confusion_matrix as number[][] | undefined;
  const labels = (extras.class_labels as string[] | undefined) ?? [];
  const importance = extras.feature_importance as { feature: string; value: number; share: number; kind: string }[] | undefined;
  let figure = firstFigure - 1;

  return (
    <Card>
      <SectionHeader title={`${model.name} — detail`}
                     description={`${model.library} · trained in ${seconds(model.train_seconds)}`} />
      <div className="grid gap-6 lg:grid-cols-2">
        {roc && roc.length > 0 && (
          <Figure number={++figure} title="ROC curve"
                  caption={<>Receiver operating characteristic for {model.name}{model.metrics?.roc_auc != null && <> (AUC <span className="font-mono">{metric(model.metrics.roc_auc, 3)}</span>)</>}. The dashed diagonal is the no-skill baseline.</>}>
            <RocCurveChart points={roc} auc={model.metrics?.roc_auc} />
          </Figure>
        )}
        {residuals && residuals.length > 0 && (
          <Figure number={++figure} title="Predicted vs actual"
                  caption={`Held-out predictions for ${model.name}. Points on the dashed line are exact.`}>
            <PredictionScatter points={residuals} />
          </Figure>
        )}
        {confusion && confusion.length > 0 && (
          <div>
            <Label>Confusion matrix</Label>
            <div className="mt-2 overflow-x-auto">
              <table className="border-collapse text-[12px]">
                <thead>
                  <tr>
                    <th className="px-2 py-1 text-left text-xs font-normal text-ink-500">actual \ predicted</th>
                    {labels.map((label) => (
                      <th key={label} className="px-2.5 py-1 font-mono text-xs font-normal text-ink-600">{label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {confusion.map((row, i) => (
                    <tr key={i}>
                      <td className="px-2 py-1 font-mono text-xs text-ink-600">{labels[i] ?? i}</td>
                      {row.map((value, j) => (
                        <td key={j}
                            className={`tabular border border-line-soft px-2.5 py-1 text-center ${
                              i === j ? "bg-ink-100 font-bold text-ink-900" : "text-ink-700"}`}>
                          {value}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {importance && importance.length > 0 && (
          <div>
            <Label>Feature importance ({importance[0].kind.replace(/_/g, " ")})</Label>
            <div className="mt-2 space-y-1.5">
              {importance.slice(0, 10).map((item) => (
                <div key={item.feature}>
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <span className="truncate font-mono text-[11.5px] text-ink-800">{item.feature}</span>
                    <span className="tabular shrink-0 text-ink-600">{percent(item.share, 1)}</span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden bg-ink-100">
                    <div className="h-full bg-ink-800"
                         style={{ width: `${Math.min(100, item.share * 100)}%` }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="mt-5 border-t border-line-soft pt-3">
        <Label>Hyperparameters</Label>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {Object.entries(model.hyperparameters ?? {}).map(([key, value]) => (
            <span key={key} className="rounded-sm border border-line bg-elevated px-2 py-0.5 font-mono text-[11px] text-ink-700">
              {key}={String(value)}
            </span>
          ))}
          {Object.keys(model.hyperparameters ?? {}).length === 0 && (
            <span className="text-xs text-ink-500">Library defaults.</span>
          )}
        </div>
      </div>
    </Card>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-b border-line-soft py-1">
      <dt className="font-mono text-[12px] text-ink-600">{label}</dt>
      <dd className="text-ink-900">{value}</dd>
    </div>
  );
}
