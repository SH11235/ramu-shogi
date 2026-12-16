/**
 * ツールの画面が Rust 側と受け渡す値の形。鍵は取り決めどおり snake_case のまま持つ
 * (Tauri が変換するのは command の引数の最上位だけ)。
 */

export type ArgValueKind = "flag" | "bool" | "int" | "float" | "string" | "path" | "enum";

export type ArgRole =
    | "plain"
    | "input_file"
    | "input_dir"
    | "input_path"
    | "input_list"
    | "output_file"
    | "output_dir"
    | "output_prefix"
    | "temp_dir"
    | "engine_executable"
    | "engine_args"
    | "nnue_file"
    | "progress_coeff_file"
    | "startpos_file"
    | "params_file"
    | "onnx_model"
    | "usi_option"
    | "indexed_usi_option"
    | "indexed_path"
    | "indexed_value";

export type ArgGui = "allowed" | "blocked" | "internal";

export interface ArgPossibleValue {
    name: string;
    help: string | null;
}

export interface ArgValueSpec {
    /** 知らない値が来ることがある (その引数は画面から使えなくする)。 */
    kind: ArgValueKind | (string & {});
    min_values: number;
    max_values: number | null;
    repeatable: boolean;
    default_missing: string | null;
    delimiter: string | null;
    possible_values: ArgPossibleValue[];
    range: { min: number | null; max: number | null } | null;
}

export interface ArgUi {
    role: ArgRole | (string & {});
    file_kinds: string[];
    format_hint: string | null;
    unit: string | null;
    section: string;
    dangers: string[];
    gui: ArgGui | (string & {});
}

export interface ToolArg {
    id: string;
    long: string | null;
    short: string | null;
    positional: boolean;
    index: number | null;
    help: string | null;
    long_help: string | null;
    value: ArgValueSpec;
    required: boolean;
    default: string[] | null;
    conflicts_with: string[];
    requires: string[];
    required_unless: string[];
    hidden: boolean;
    available: boolean;
    unavailable_reason: string | null;
    ui: ArgUi;
}

export interface ToolCommand {
    name: string;
    about: string | null;
    long_about: string | null;
    args: ToolArg[];
    subcommands: ToolCommand[];
    subcommand_required: boolean;
}

export type ResumeMode = "none" | "flag" | "rerun";

export interface ToolCapabilities {
    validate_only: boolean;
    job_status_file: boolean;
    job_stop_file: boolean;
    resume: { mode: ResumeMode | (string & {}); args: string[] };
}

export interface ToolDescription {
    schema: number;
    tool: string;
    package_version: string;
    build: { commit: string | null; features: string[] };
    capabilities: ToolCapabilities;
    command: ToolCommand;
}

export interface ToolSummary {
    id: string;
    name: string;
    source: "bundled" | "external" | (string & {});
    available: boolean;
    unavailable_reason: string | null;
    about: string | null;
    /** 定義を取れなかったツール (使えない版) では null。 */
    capabilities: ToolCapabilities | null;
    rshogi_commit: string | null;
    features: string[];
}

/** 鍵が無い引数は「未指定」。鍵があれば、既定値と同じ値でも明示として渡る。 */
export type ToolValue = string | string[] | boolean;
export type ToolValues = Record<string, ToolValue>;

export interface ValidationIssue {
    code: string;
    args: string[];
    message: string;
}

export interface PlanInput {
    path: string;
    bytes: number | null;
    records: number | null;
}

export interface PlanOutput {
    path: string;
    kind: "file" | "dir" | "prefix" | (string & {});
    exists: boolean;
    on_existing: "overwrite" | "refuse" | "resume" | "skip" | (string & {});
}

export interface ValidationPlan {
    inputs: PlanInput[];
    inputs_truncated: boolean;
    outputs: PlanOutput[];
    temp_dirs: string[];
    estimated_memory_bytes: number | null;
    estimated_output_bytes: number | null;
    estimated_temp_bytes: number | null;
}

export interface ValidationResult {
    schema: number;
    ok: boolean;
    errors: ValidationIssue[];
    warnings: ValidationIssue[];
    deferred_checks: { code: string; message: string }[];
    plan: ValidationPlan | null;
}

export interface JobConflict {
    job_id: string;
    title: string;
    path: string;
}

export interface ValidateResponse {
    validation: ValidationResult;
    argv: string[];
    conflicts: JobConflict[];
    free_space: { path: string; available_bytes: number | null }[];
}

export type JobState =
    | "launching"
    | "running"
    | "stopping"
    | "finished"
    | "orphaned"
    | "interrupted"
    | "unknown";

export type JobOutcome = "completed" | "stopped" | "failed" | "killed";

export interface JobProgress {
    completed: number;
    total: number | null;
    skipped: number;
    unit: string;
    rate: number | null;
    eta_secs: number | null;
}

export interface JobPhase {
    id: string;
    label: string;
    index: number;
    count: number | null;
}

export interface JobArtifact {
    role: string;
    path: string;
    complete: boolean;
}

export interface JobSummary {
    job_id: string;
    title: string;
    tool_id: string;
    tool_name: string;
    state: JobState | (string & {});
    outcome: JobOutcome | (string & {}) | null;
    error: string | null;
    progress: JobProgress | null;
    phase: JobPhase | null;
    current: string | null;
    created_at: string;
    started_at: string | null;
    finished_at: string | null;
    seen: boolean;
    resumable: boolean;
}

export interface JobStatusFile {
    state: string;
    outcome: string | null;
    error: string | null;
    phase: JobPhase | null;
    progress: JobProgress | null;
    current: string | null;
    message: string | null;
    metrics: Record<string, number>;
    artifacts: JobArtifact[];
    resumable: boolean;
    updated_at: string;
}

export interface JobRequest {
    values: ToolValues;
    plan: ValidationPlan | null;
    argv: string[];
    parent_job_id: string | null;
}

export interface JobRunnerState {
    phase: string;
    stop: "graceful" | "force" | null;
    updated_at: string;
    /** ログを回した回数。`tools_job_log` の `cursor.generation` と同じ数え方。 */
    log_generations?: { stdout: number; stderr: number };
}

export interface JobResultFile {
    outcome: string;
    exit_code: number | null;
    error: string | null;
    leftover_processes: number[];
    artifacts: JobArtifact[];
    resumable: boolean;
    started_at: string | null;
    finished_at: string | null;
}

export interface JobDetail extends JobSummary {
    request: JobRequest | null;
    runner_state: JobRunnerState | null;
    status: JobStatusFile | null;
    result: JobResultFile | null;
    artifacts: JobArtifact[];
    log_sizes: { stdout: number; stderr: number } | null;
}

export type LogStream = "stdout" | "stderr";

export interface LogCursor {
    generation: number;
    offset: number;
}

export interface LogChunk {
    text: string;
    next_cursor: LogCursor;
    truncated: boolean;
}

export type RestartRefusal =
    | "not_supported"
    | "not_resumable"
    | "job_active"
    | "tool_missing"
    | "tool_changed";

export interface RestartOption {
    available: boolean;
    reason: RestartRefusal | (string & {}) | null;
    values: ToolValues | null;
}

export interface RestartPlan {
    resume: RestartOption;
    rerun: RestartOption;
}

export type OnCloseSetting = "ask" | "keep_running" | "stop";

export interface ToolsSettings {
    external_tools_dir: string | null;
    prefer_external: string[];
    on_close: OnCloseSetting;
}

/** 閉じる要求を Rust 側が止めたときに届く値。 */
export interface CloseRequest {
    job_ids: string[];
    on_close: OnCloseSetting;
    keeps_running_after_exit: boolean;
}

export interface ToolsPlatform {
    keeps_running_after_exit: boolean;
}

export interface EngineChoice {
    id: string;
    display_name: string;
    available: boolean;
}

export interface NnuePaths {
    nnue_path: string;
    progress_coeff_path: string | null;
}
