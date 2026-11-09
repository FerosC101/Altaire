/** Shapes returned by the ALTAIR API. Kept close to the backend serialisers. */

export type ProjectStatus =
  | "created" | "profiling" | "profiled" | "analyzing"
  | "experimenting" | "reflecting" | "complete" | "failed";

export interface DatasetSummary {
  rows: number;
  columns: number;
  numerical_features: number;
  categorical_features: number;
  datetime_features: number;
  text_features: number;
  missing_ratio: number;
  duplicate_rows: number;
  detected_task: string | null;
  task_confidence: number | null;
  task_reason: string;
  imbalance_ratio: number | null;
}

export interface Dataset {
  id: string;
  project_id: string;
  name: string;
  original_filename: string;
  size_bytes: number;
  file_format: string;
  n_rows: number | null;
  n_columns: number | null;
  target_column: string | null;
  target_source: "user" | "inferred" | "pending";
  profiling_status: "pending" | "profiling" | "profiled" | "failed";
  profiling_error: string | null;
  created_at: string | null;
  summary?: DatasetSummary;
  project_name?: string | null;
}

export interface ColumnProfile {
  name: string;
  kind: string;
  dtype: string;
  missing: number;
  missing_ratio: number;
  unique: number;
  cardinality_ratio: number;
  is_constant: boolean;
  is_near_constant: boolean;
  is_id_like: boolean;
  dominant_value_ratio: number | null;
  sample_values: string[];
  stats: Record<string, number | string | null>;
  top_values: { value: string; count: number; ratio: number }[];
  histogram: { bin_start: number; bin_end: number; count: number }[];
  outliers: { method: string; count: number; ratio: number; z_score_gt_3: number } | null;
  notes: string[];
}

export interface ProfileWarning {
  code: string;
  severity: "high" | "medium" | "low" | "info";
  message: string;
  feature?: string;
}

export interface DatasetProfile {
  rows: number;
  features: number;
  source_rows: number;
  sampled: boolean;
  numerical_features: number;
  categorical_features: number;
  datetime_features: number;
  text_features: number;
  constant_features: string[];
  id_like_features: string[];
  high_cardinality_features: string[];
  usable_feature_count: number;
  missing_cells: number;
  missing_ratio: number;
  columns_with_missing: number;
  duplicate_rows: number;
  duplicate_ratio: number;
  target: string | null;
  target_source: string;
  target_kind: string | null;
  task: string;
  task_confidence: number;
  task_reason: string;
  task_supported: boolean;
  n_classes: number | null;
  class_distribution: { label: string; count: number; ratio: number }[];
  imbalance: {
    ratio: number; majority_class: string; minority_class: string;
    minority_ratio: number; min_class_count: number; n_classes: number;
  } | null;
  target_stats: {
    stats: Record<string, number | null>;
    outliers: { count: number; ratio: number } | null;
    histogram: { bin_start: number; bin_end: number; count: number }[];
  } | null;
  samples_per_feature: number;
  dimensionality: string;
  strong_feature_pairs: { a: string; b: string; correlation: number }[];
  target_relationships: { feature: string; statistic: string; value: number; strength: number }[];
  top_predictors: string[];
  leakage_risks: { feature: string; severity: string; reason: string }[];
  warnings: ProfileWarning[];
  target_detection: { target: string | null; confidence: number; reasons: string[] } | null;
}

export interface DatasetDetail extends Dataset {
  profile?: DatasetProfile | null;
  columns?: ColumnProfile[];
  correlations?: { columns: string[]; matrix: (number | null)[][]; strong_pairs: unknown[] };
  warnings?: ProfileWarning[];
  message?: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  status: ProjectStatus;
  status_detail: string;
  detected_task: string | null;
  task_confidence: number | null;
  current_iteration: number;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
  dataset: Dataset | null;
  experiment_count: number;
  agent_run_count: number;
  recommendation: {
    algorithm: string; algorithm_name: string; library: string;
    confidence: number; stage: string;
  } | null;
}

export interface AgentActivityEntry {
  agent: string;
  name: string;
  role: string;
  description: string;
  tools: string[];
  order: number;
  status: "pending" | "running" | "complete" | "failed" | "skipped";
  current_task: string;
  summary: string;
  iteration: number | null;
  reasoning_source: string | null;
  llm_model: string | null;
  duration_ms: number | null;
  started_at: string | null;
  finished_at: string | null;
  error: string | null;
  run_count: number;
  detail: {
    rationale: string[];
    evidence: { metric: string; value: unknown; source: string; note: string }[];
    findings: {
      title: string; detail: string; severity: string; category?: string;
      code?: string; blocking?: boolean; evidence?: string; recommendation?: string;
    }[];
    tool_calls: { tool: string; status: string; duration_ms: number; summary: string; error: string | null }[];
    output: Record<string, unknown>;
  } | null;
  history: { iteration: number; status: string; summary: string; duration_ms: number | null }[];
}

export interface AnalysisState {
  project_id: string;
  status: ProjectStatus;
  status_detail: string;
  running: boolean;
  iteration: number;
  detected_task: string | null;
  task_confidence: number | null;
  progress: number;
  agents_completed: string[];
  agents_expected: string[];
  dataset_status: string | null;
}

export interface ExperimentModel {
  id: string;
  algorithm: string;
  name: string;
  library: string;
  status: "queued" | "running" | "complete" | "failed" | "skipped";
  rank: number | null;
  hyperparameters: Record<string, unknown>;
  metrics: Record<string, number>;
  cv_mean: number | null;
  cv_std: number | null;
  train_seconds: number | null;
  predict_seconds: number | null;
  primary_score: number | null;
  holdout_score: number | null;
  error: string | null;
  extras?: Record<string, unknown>;
}

export interface Experiment {
  id: string;
  project_id: string;
  project_name?: string | null;
  sequence: number;
  iteration: number;
  name: string;
  status: "queued" | "running" | "complete" | "failed" | "partial";
  progress: number;
  stage: string;
  task_type: string;
  primary_metric: string;
  primary_metric_label: string;
  primary_metric_reason: string;
  higher_is_better: boolean;
  metric_labels: Record<string, string>;
  metric_directions: Record<string, boolean>;
  cv_folds: number;
  random_seed: number;
  n_train_rows: number | null;
  n_test_rows: number | null;
  preprocessing: Record<string, unknown>;
  selection_basis: string;
  ranking_agreement: { cv_winner: string; holdout_winner: string; agree: boolean } | null;
  duration_ms: number | null;
  error: string | null;
  mlflow_run_id: string | null;
  created_at: string | null;
  finished_at: string | null;
  models: ExperimentModel[];
  comparison?: {
    metric: string; metric_label: string; higher_is_better: boolean;
    ranking: ExperimentModel[]; winner: ExperimentModel | null; incomplete: ExperimentModel[];
  };
}

export interface Recommendation {
  id: string;
  iteration: number;
  stage: "initial" | "final";
  algorithm: string;
  algorithm_name: string;
  library: string;
  library_reason: string;
  confidence: number;
  score_breakdown: {
    components: Record<string, number>;
    weights: Record<string, number>;
    explanation: string;
    selection_metric: string | null;
    selection_metric_label: string | null;
    promotion_note?: string | null;
  };
  justifications: string[];
  alternatives: {
    algorithm: string; name: string; library: string; confidence: number;
    untested: boolean; measured: Record<string, unknown> | null;
  }[];
  candidates: Record<string, unknown>[];
  adversarial_verdict: string | null;
  superseded: boolean;
  created_at: string | null;
}

export interface RecommendationResponse {
  project_id: string;
  status: string;
  is_final: boolean;
  iteration: number;
  initial: Recommendation | null;
  final: Recommendation | null;
  current: Recommendation | null;
  decision_changed: boolean;
  history: Recommendation[];
}

export interface TimelineEvent {
  type: "recommendation" | "adversarial" | "experiment" | "reflection";
  iteration: number;
  stage: string;
  title: string;
  detail: string;
  timestamp: string | null;
  superseded?: boolean;
  triggered_new_iteration?: boolean;
  experiment_id?: string;
}

export interface ProjectHistory {
  project_id: string;
  iterations: number;
  timeline: TimelineEvent[];
  recommendations: Recommendation[];
  reflections: {
    iteration: number; verdict: string; supported: boolean; should_change: boolean;
    original_algorithm: string; revised_algorithm: string | null; failure_mode: string | null;
    explanation: string; evidence: { metric: string; value: unknown; note: string }[];
    triggered_new_iteration: boolean; created_at: string | null;
  }[];
}

export interface ReportSection {
  key: string;
  title: string;
  body: string;
  data: Record<string, any>;
}

export interface Report {
  id: string;
  title: string;
  version: number;
  summary: Record<string, any>;
  sections: ReportSection[];
  markdown: string;
  initial_recommendation: string | null;
  final_recommendation: string | null;
  decision_changed: boolean;
  created_at: string | null;
}

export interface SystemStatus {
  app: string;
  environment: string;
  database: { engine: string; url: string; using_fallback: boolean; note: string };
  llm: {
    configured: boolean; provider: string; model: string | null;
    supported_providers: string[]; mode: string; note: string;
  };
  tracking: { backend: string; mlflow_installed: boolean; tracking_uri_configured: boolean; note: string };
  libraries: { key: string; name: string; available: boolean; unavailable_reason: string; rationale: string; homepage: string }[];
  limits: Record<string, number>;
}

export interface ToolCatalog {
  protocol: string;
  tool_count: number;
  categories: Record<string, { name: string; description: string; annotations: { category: string; readOnlyHint: boolean } }[]>;
}

export interface ApiError {
  code: string;
  message: string;
  remedy: string;
  details: Record<string, unknown>;
}
