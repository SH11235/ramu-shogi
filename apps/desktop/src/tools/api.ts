/**
 * rshogi のツールをジョブとして動かす、ネイティブ側の command とイベントの型と呼び出し。
 *
 * 型の正本は Rust 側の serde の型。`src-tauri/tests/fixtures/toolsContract.ts` (Rust の試験が生成する
 * 見本) をこのファイルの型で検査して、食い違いを型検査で見つける。
 */

import { type InvokeArgs, invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

// ---- ツールが出す形 (引数定義・検証の結果・状態ファイル) ----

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

export type ArgDanger =
    | "deletes_input"
    | "deletes_recovery_data"
    | "overwrites_output"
    | "truncates_output"
    | "removes_lock"
    | "skips_memory_check"
    | "memory_grows_with_input"
    | "loads_all_into_memory";

export type ArgGui = "allowed" | "blocked" | "internal";

/**
 * ツールは新しい値を足し得るので、列挙は「知っている値か、知らない文字列」で受ける。
 * `value.kind`・`ui.role`・`ui.dangers`・`ui.gui` に知らない値がある引数は、画面から使わせない。
 */
export type Open<T extends string> = T | (string & {});

export interface ArgSpec {
    /** 値の受け渡しの鍵。 */
    id: string;
    long: string | null;
    short: string | null;
    positional: boolean;
    /** 位置引数なら 1 始まり。 */
    index: number | null;
    help: string | null;
    long_help: string | null;
    value: {
        kind: Open<ArgValueKind>;
        min_values: number;
        /** `null` は上限なし。 */
        max_values: number | null;
        repeatable: boolean;
        default_missing: string | null;
        delimiter: string | null;
        possible_values: { name: string; help: string | null }[];
        range: { min: number | null; max: number | null } | null;
    };
    required: boolean;
    default: string[] | null;
    conflicts_with: string[];
    requires: string[];
    required_unless: string[];
    hidden: boolean;
    available: boolean;
    unavailable_reason: string | null;
    ui: {
        role: Open<ArgRole>;
        file_kinds: string[];
        format_hint: string | null;
        unit: string | null;
        section: string;
        dangers: Open<ArgDanger>[];
        gui: Open<ArgGui>;
    };
}

export interface CommandSpec {
    name: string;
    about: string | null;
    long_about: string | null;
    args: ArgSpec[];
    subcommands: CommandSpec[];
    subcommand_required: boolean;
}

export interface ToolCapabilities {
    validate_only: boolean;
    job_status_file: boolean;
    job_stop_file: boolean;
    resume: { mode: Open<"none" | "flag" | "rerun">; args: string[] };
}

/** `--describe-json` の出力。 */
export interface ToolDescribe {
    schema: number;
    tool: string;
    package_version: string;
    build: { commit: string | null; features: string[] };
    capabilities: ToolCapabilities;
    command: CommandSpec;
}

export interface ValidationIssue {
    code: string;
    args: string[];
    message: string;
}

export interface ValidationPlan {
    /** `bytes` は大きさを取れない入力 (読めないファイルなど) で `null`。 */
    inputs: { path: string; bytes: number | null; records: number | null }[];
    inputs_truncated: boolean;
    outputs: {
        path: string;
        kind: Open<"file" | "dir" | "prefix">;
        exists: boolean;
        on_existing: Open<"overwrite" | "refuse" | "resume" | "skip">;
    }[];
    temp_dirs: string[];
    estimated_memory_bytes: number | null;
    estimated_output_bytes: number | null;
    estimated_temp_bytes: number | null;
}

/** `--validate-only` の出力。 */
export interface Validation {
    schema: number;
    ok: boolean;
    errors: ValidationIssue[];
    warnings: ValidationIssue[];
    deferred_checks: { code: string; message: string }[];
    /** 引数の解釈に失敗したときは `null`。 */
    plan: ValidationPlan | null;
}

export interface JobArtifact {
    role: string;
    path: string;
    complete: boolean;
}

export interface JobPhase {
    id: string;
    label: string;
    index: number;
    count: number | null;
}

export interface JobProgress {
    completed: number;
    total: number | null;
    skipped: number;
    unit: string;
    rate: number | null;
    eta_secs: number | null;
}

/** ツールが書く状態ファイル (`status.json`)。 */
export interface ToolStatus {
    schema: number;
    seq: number;
    tool: string;
    pid: number;
    state: Open<"starting" | "running" | "stopping" | "finished">;
    outcome: Open<"completed" | "stopped" | "failed"> | null;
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

// ---- アプリが持つ形 ----

/** 引数の id から値へ。鍵が無い引数は「未指定」で、コマンドラインに出ない。 */
export type ToolValues = Record<string, string | string[] | boolean>;

export interface ToolSummary {
    /** `bundled:<name>` か `external:<name>` */
    id: string;
    name: string;
    source: "bundled" | "external";
    available: boolean;
    unavailable_reason: string | null;
    about: string | null;
    capabilities: ToolCapabilities | null;
    rshogi_commit: string | null;
    features: string[];
}

export interface ValidateReport {
    validation: Validation;
    /** 表示用。状態ファイルの引数など、アプリが足す分は含まない。 */
    argv: string[];
    conflicts: { job_id: string; title: string; path: string }[];
    free_space: { path: string; available_bytes: number | null }[];
}

export interface JobStarted {
    job_id: string;
}

export type RestartRefusal =
    | "not_supported"
    | "continued"
    | "not_resumable"
    | "job_active"
    | "tool_missing"
    | "tool_changed";

export interface RestartOption {
    available: boolean;
    reason: RestartRefusal | null;
    values: ToolValues | null;
    /**
     * 前の実行が強制停止・失敗・中断で残した印 (lock) を、開始のときに Rust が外して続ける見込み。
     * 外す引数は `values` に入らず、開始のときに Rust が決め直す。
     */
    unlocks: boolean;
}

export interface RestartPlan {
    continuation_job_id?: string;
    resume: RestartOption;
    rerun: RestartOption;
}

export type JobState =
    | "launching"
    | "running"
    | "stopping"
    | "finished"
    /** runner はいないが、ツールだけが残っている。 */
    | "orphaned"
    | "interrupted"
    /** 状態を確かめられなかった。続きから・削除・同じ出力先への起動はできない。 */
    | "unknown";

export type JobOutcome = "completed" | "stopped" | "failed" | "killed";

export interface JobSummary {
    job_id: string;
    title: string;
    tool_id: string;
    tool_name: string;
    state: JobState;
    outcome: JobOutcome | null;
    /** 失敗の理由の 1 行。 */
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

export interface JobRequest {
    schema: number;
    job_id: string;
    created_at: string;
    /** 作成した時の、機械が起動してからの経過 (ミリ秒)。起動の猶予の判定用で、画面は使わない。 */
    created_mono_ms: number | null;
    title: string;
    tool: {
        id: string;
        name: string;
        program: string;
        sha256: string;
        bundle_id: string | null;
        rshogi_commit: string | null;
    };
    argv: string[];
    cwd: string;
    env: Record<string, string>;
    values: ToolValues;
    plan: ValidationPlan | null;
    resources: {
        writes: string[];
        /** 入力の一覧が途中で切られたジョブの、入力の引数が指す場所 (切られていなければ空)。 */
        read_roots: string[];
        nnue_ids: string[];
        engine_ids: string[];
    };
    parent_job_id: string | null;
    /**
     * 画面が USI オプションの引数の先頭に足した、登録済みのエンジンの保存済みのオプション (引数の id ごと)。
     * 記録していないジョブ (この欄ができる前のもの・専用の画面から始めたもの) にはない。
     */
    saved_engine_options?: Record<string, string[]>;
}

export type StopMode = "graceful" | "force";

export interface RunnerState {
    schema: number;
    phase: "starting" | "running" | "stopping" | "finished";
    runner_pid: number;
    tool_pid: number | null;
    tool_started_at: string | null;
    tool_start_id: string | null;
    started_at: string;
    updated_at: string;
    stop: StopMode | null;
    log_generations: { stdout: number; stderr: number };
}

export interface JobResult {
    schema: number;
    outcome: JobOutcome;
    exit_code: number | null;
    signal: number | null;
    /** ツール自身が最後に書いた結果。書かずに終わっていれば `null`。 */
    tool_outcome: "completed" | "stopped" | "failed" | null;
    error: string | null;
    leftover_processes: number[];
    artifacts: JobArtifact[];
    resumable: boolean;
    started_at: string | null;
    finished_at: string;
}

export interface JobDetail extends JobSummary {
    request: JobRequest;
    runner_state: RunnerState | null;
    status: ToolStatus | null;
    result: JobResult | null;
    artifacts: JobArtifact[];
    /** 今の世代のログのバイト数。 */
    log_sizes: { stdout: number; stderr: number };
}

export interface JobPage {
    jobs: JobSummary[];
    has_more: boolean;
}

export type LogStream = "stdout" | "stderr";

export interface LogCursor {
    generation: number;
    offset: number;
}

export interface LogChunk {
    text: string;
    next_cursor: LogCursor;
    /** 回されて読めなくなった分がある。 */
    truncated: boolean;
}

export interface EngineChoice {
    /** `bundled` か、登録済みの USI エンジンの id。値には `engine:<id>` の形で渡す。 */
    id: string;
    display_name: string;
    available: boolean;
}

/** 対局評価のジョブの出力先を、集計のツール (`analyze_selfplay --json`) で読んだ結果。 */
export interface MatchSummary {
    /** 集計のツールが出した JSON そのまま。出せなかったときは `null`。 */
    analysis: unknown;
    /** 途中までの対局だけの集計 (正式な採否には使えない)。 */
    partial: boolean;
    /** 集計を出せなかった理由。 */
    error: string | null;
}

export interface NnuePaths {
    nnue_path: string;
    progress_coeff_path: string | null;
}

export type OnClose = "ask" | "keep_running" | "stop";

export interface ToolsSettings {
    external_tools_dir: string | null;
    prefer_external: string[];
    on_close: OnClose;
}

export interface ToolsPlatform {
    /** false の OS では「動かしたまま閉じる」を出さない。 */
    keeps_running_after_exit: boolean;
}

export interface JobUpdated {
    job_id: string;
}

export interface CloseRequested {
    job_ids: string[];
    on_close: OnClose;
    keeps_running_after_exit: boolean;
}

export type RevealTarget = "artifact" | "log" | "job_dir";

export type ToolsErrorCode =
    | "toolNotFound"
    | "toolUnavailable"
    | "invalidValues"
    | "validationFailed"
    | "validationUnavailable"
    | "overwriteNotConfirmed"
    | "outputConflict"
    | "outputInAppData"
    | "outputNotSpecified"
    | "nnueNotFound"
    | "runnerUnavailable"
    | "jobNotFound"
    | "jobActive"
    | "resumeUnavailable"
    | "pathNotInJob"
    | "jobsStillRunning"
    | "jobRecordUnreadable"
    | "notAMatchJob"
    | "stopFailed"
    | "appClosing"
    | "io";

/** command が失敗したときに返る値。 */
export interface ToolsErrorPayload {
    code: ToolsErrorCode;
    /** 開発者向けの英語の診断。 */
    message: string;
    /** 訳さずに文へ添える値。`invalidValues` では {@link ValuesError} の JSON。 */
    detail: string | null;
}

export type ValuesErrorReason =
    | "unknown_arg"
    | "not_allowed"
    | "unavailable"
    | "wrong_type"
    | "empty_value"
    | "invalid_character"
    | "not_a_possible_value"
    | "contains_delimiter"
    | "value_count"
    | "dash_value"
    | "invalid_engine_reference"
    | "engine_unresolved"
    | "invalid_usi_option"
    | "invalid_indexed_value"
    | "not_absolute"
    | "unknown_subcommand"
    | "missing_subcommand";

export interface ValuesError {
    arg: string;
    reason: ValuesErrorReason;
    message: string;
}

export interface ToolsCommandError extends Error {
    readonly code: ToolsErrorCode;
    readonly detail: string | null;
}

function isErrorPayload(reason: unknown): reason is ToolsErrorPayload {
    return (
        typeof reason === "object" &&
        reason !== null &&
        "code" in reason &&
        typeof reason.code === "string" &&
        "message" in reason &&
        typeof reason.message === "string"
    );
}

/** command が返した失敗 (`{ code, message, detail }`) を Error にする。それ以外はそのまま返す。 */
function toToolsCommandError(reason: unknown): unknown {
    if (reason instanceof Error || !isErrorPayload(reason)) {
        return reason;
    }
    const error: ToolsCommandError = Object.assign(new Error(reason.message), {
        code: reason.code,
        detail: typeof reason.detail === "string" ? reason.detail : null,
    });
    error.name = "ToolsCommandError";
    return error;
}

export function isToolsCommandError(error: unknown): error is ToolsCommandError {
    return error instanceof Error && error.name === "ToolsCommandError" && "code" in error;
}

/** `invalidValues` の失敗から、どの引数がなぜ通らなかったかを取り出す。 */
export function valuesErrorOf(error: unknown): ValuesError | undefined {
    if (!isToolsCommandError(error) || error.code !== "invalidValues" || error.detail === null) {
        return undefined;
    }
    try {
        const parsed: unknown = JSON.parse(error.detail);
        if (
            typeof parsed === "object" &&
            parsed !== null &&
            "arg" in parsed &&
            typeof parsed.arg === "string" &&
            "reason" in parsed &&
            typeof parsed.reason === "string"
        ) {
            return parsed as ValuesError;
        }
    } catch {
        // 形の合わない detail は、引数を特定できない失敗として扱う。
    }
    return undefined;
}

export const JOB_UPDATED_EVENT = "tools://job-updated";
export const CLOSE_REQUESTED_EVENT = "tools://close-requested";

type InvokeFn = <T>(command: string, args?: InvokeArgs) => Promise<T>;
type ListenFn = <T>(event: string, handler: (event: { payload: T }) => void) => Promise<UnlistenFn>;

export interface ToolsApiOptions {
    /** IPC の実装を差し替える場合に指定 (テスト用)。 */
    invoke?: InvokeFn;
    listen?: ListenFn;
}

export interface StartJobArgs {
    toolId: string;
    values: ToolValues;
    title: string;
    /** 上書きしてよいと利用者が確かめた、既存の出力のパス (`plan.outputs[].path` のまま)。 */
    confirmedOverwrites: string[];
    /** `savedEngineOptions` は `values` に足した保存済みのオプション。ジョブの記録に残し、もう一度実行でこの分だけを外す。 */
    uses: { nnueIds: string[]; savedEngineOptions?: Record<string, string[]> };
    /** 続きから・もう一度実行の、元のジョブ。 */
    parentJobId: string | null;
}

export interface ToolsApi {
    listTools(): Promise<ToolSummary[]>;
    describeTool(toolId: string): Promise<ToolDescribe>;
    /**
     * `parentJobId` を渡すと、続きから・もう一度実行として、開始と同じ実行ファイルと同じ lock の扱いで
     * 検証する (`restartPlan` の `values` を検証するときに渡す)。
     */
    validate(
        toolId: string,
        values: ToolValues,
        parentJobId?: string | null,
    ): Promise<ValidateReport>;
    startJob(args: StartJobArgs): Promise<JobStarted>;
    restartPlan(jobId: string): Promise<RestartPlan>;
    /** 新しい順。`before` は前のページの最後のジョブの id。 */
    listJobs(limit: number, before: string | null): Promise<JobPage>;
    getJob(jobId: string): Promise<JobDetail>;
    /** `cursor` が `null` なら末尾の `maxBytes` を返す。 */
    readLog(
        jobId: string,
        stream: LogStream,
        cursor: LogCursor | null,
        maxBytes: number,
    ): Promise<LogChunk>;
    /**
     * 頼めなかったら `stopFailed` で失敗する。runner のいないジョブ (`orphaned`) に効くのは `force` だけで、
     * `graceful` は `stopFailed` になる。
     */
    stopJob(jobId: string, mode: StopMode): Promise<void>;
    markSeen(jobIds: string[]): Promise<void>;
    /** 終わった・中断されたジョブの記録を消す (成果物は消さない)。 */
    removeJob(jobId: string): Promise<void>;
    /** `log` の `path` はログのファイル名 (`stdout.log` など)、`job_dir` では `null`。 */
    revealPath(jobId: string, target: RevealTarget, path: string | null): Promise<void>;
    engineChoices(): Promise<EngineChoice[]>;
    nnuePaths(nnueId: string): Promise<NnuePaths>;
    /**
     * 対局評価 (tournament) のジョブの、今までの対局の集計。ジョブは作らない。ほかのツールのジョブには
     * `notAMatchJob` で失敗する。
     */
    matchSummary(jobId: string): Promise<MatchSummary>;
    getSettings(): Promise<ToolsSettings>;
    setSettings(settings: ToolsSettings): Promise<ToolsSettings>;
    platform(): Promise<ToolsPlatform>;
    onJobUpdated(handler: (update: JobUpdated) => void): Promise<UnlistenFn>;
    /**
     * 実行中のジョブがあるまま閉じようとしたときに呼ばれる。登録している間だけ、アプリは閉じる要求を
     * 止めて確認を待つ (登録が無ければ今までどおり閉じる)。
     */
    onCloseRequested(handler: (request: CloseRequested) => void): Promise<UnlistenFn>;
    /**
     * 実行中の全部のジョブに停止を頼み、頼んだジョブの id を返す。頼めなかったジョブがあれば、ほかの
     * ジョブには頼んだうえで `stopFailed` で失敗する (`detail` は頼めなかったジョブの id の JSON の配列)。
     */
    stopAllForClose(mode: StopMode): Promise<string[]>;
    /**
     * 確認の後でウィンドウを閉じる。開始の途中のジョブがあるとき、または `keeps_running_after_exit` が
     * false の OS で実行中のジョブが残っているときは、`jobsStillRunning` で失敗する。
     */
    proceedClose(): Promise<void>;
}

export function createToolsApi(options: ToolsApiOptions = {}): ToolsApi {
    const rawInvoke: InvokeFn = options.invoke ?? invoke;
    const listenTo: ListenFn = options.listen ?? listen;
    const call = async <T>(command: string, args?: InvokeArgs): Promise<T> => {
        try {
            return await rawInvoke<T>(command, args);
        } catch (reason) {
            throw toToolsCommandError(reason);
        }
    };
    return {
        listTools: () => call("tools_list"),
        describeTool: (toolId) => call("tools_describe", { toolId }),
        validate: (toolId, values, parentJobId) =>
            call(
                "tools_validate",
                parentJobId ? { toolId, values, parentJobId } : { toolId, values },
            ),
        startJob: (args) => call("tools_job_start", { ...args }),
        restartPlan: (jobId) => call("tools_job_restart_plan", { jobId }),
        listJobs: (limit, before) => call("tools_job_list", { limit, before }),
        getJob: (jobId) => call("tools_job_get", { jobId }),
        readLog: (jobId, stream, cursor, maxBytes) =>
            call("tools_job_log", { jobId, stream, cursor, maxBytes }),
        stopJob: (jobId, mode) => call("tools_job_stop", { jobId, mode }),
        markSeen: (jobIds) => call("tools_job_mark_seen", { jobIds }),
        removeJob: (jobId) => call("tools_job_remove", { jobId }),
        revealPath: (jobId, target, path) => call("tools_reveal_path", { jobId, target, path }),
        engineChoices: () => call("tools_engine_choices"),
        nnuePaths: (nnueId) => call("tools_nnue_paths", { nnueId }),
        matchSummary: (jobId) => call("tools_match_summary", { jobId }),
        getSettings: () => call("tools_settings_get"),
        setSettings: (settings) => call("tools_settings_set", { settings }),
        platform: () => call("tools_platform"),
        onJobUpdated: (handler) =>
            listenTo<JobUpdated>(JOB_UPDATED_EVENT, (event) => handler(event.payload)),
        onCloseRequested: async (handler) => {
            const unlisten = await listenTo<CloseRequested>(CLOSE_REQUESTED_EVENT, (event) =>
                handler(event.payload),
            );
            await call("tools_close_handler_ready", { ready: true });
            return () => {
                unlisten();
                void call("tools_close_handler_ready", { ready: false }).catch(() => {});
            };
        },
        stopAllForClose: (mode) => call("tools_close_stop_all", { mode }),
        proceedClose: () => call("tools_close_proceed"),
    };
}
