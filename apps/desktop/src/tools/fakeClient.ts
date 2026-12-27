import {
    CLOSE_REQUESTED_EVENT,
    type CloseRequested,
    createToolsApi,
    type EngineChoice,
    JOB_UPDATED_EVENT,
    type JobDetail,
    type JobRequest,
    type JobSummary,
    type JobUpdated,
    type LogCursor,
    type LogStream,
    type MatchSummary,
    type RunnerState,
    type StartJobArgs,
    type StopMode,
    type ToolDescribe,
    type ToolStatus,
    type ToolSummary,
    type ToolsErrorCode,
    type ToolsErrorPayload,
    type ToolsSettings,
    type ToolValues,
    type ValidateReport,
    type ValidationIssue,
} from "./api";
import { createToolsClient, type PlanOutput, type ToolsClient } from "./client";
import { normalizeDescribe } from "./describeShape";
import { activeArgs } from "./formModel";

export interface FakeJob {
    detail: JobDetail;
    stdout: string;
    stderr: string;
    /** 1 秒あたりに進める量。0 なら進まない。 */
    speed: number;
    /** ログの古い分が回されて読めない、という応答を返す。 */
    logRotated?: boolean;
    /**
     * 回された前の世代の標準出力。入っていると、世代 0 を読んでいた位置にはその残りだけを返し、
     * 続き (今の世代の `stdout`) は次の読みで返す (Rust 側と同じ分け方)。
     */
    rotatedStdout?: string;
    /** 対局評価の集計として返す値 (実物の analyze_selfplay の出力の代わり)。 */
    matchSummary?: MatchSummary;
}

export interface FakeFile {
    bytes: number;
    records: number | null;
}

export interface FakeToolsOptions {
    now: Date;
    descriptions: Record<string, ToolDescribe>;
    jobs?: FakeJob[];
    /** 既にあるファイル。入力の大きさと、出力の上書きの判定に使う。 */
    files?: Record<string, FakeFile>;
    settings?: ToolsSettings;
    keepsRunningAfterExit?: boolean;
    /** 検証の結果に足す注意と見積もり (見本と試験で場面を作るため)。 */
    adjustValidation?: (response: ValidateReport, values: ToolValues) => ValidateReport;
    externalTools?: ToolSummary[];
    /** `descriptions` のうち、外部の置き場にしか無いツールの名前 (同梱の一覧に入れない)。 */
    externalOnly?: string[];
    /** 対局に使えるエンジン。省くと、同梱と登録済みの 1 つ。 */
    engines?: EngineChoice[];
    /** 進みの係数のファイルを持たない評価関数の id。 */
    nnueWithoutCoeff?: string[];
    /** 指定した command を失敗させる (試験で失敗の経路を作るため)。 */
    failures?: Partial<Record<string, unknown>>;
    /** 指定した command の応答を、返した Promise が解けるまで遅らせる (応答の順が入れ替わる場面を作る)。 */
    delays?: Partial<Record<string, () => Promise<void>>>;
}

export interface FakeTools {
    client: ToolsClient;
    /** 偽物の時計を進め、動いているジョブを進める。 */
    advance(seconds: number): void;
    job(jobId: string): FakeJob | undefined;
    calls: { name: string; args: unknown }[];
    /** ジョブの更新の知らせを起こす (状態を書き換えた後に呼ぶ)。 */
    notifyUpdated(jobId: string): void;
    /** ウィンドウを閉じる要求を起こす (Rust 側の判定のまね)。 */
    requestClose(): void;
    /** ウィンドウが閉じたか。 */
    closed(): boolean;
    /** 既にあるファイルを足す (検証の後に出力ができた、という場面を作る)。 */
    addFile(path: string, file: FakeFile): void;
    /** 開始の途中 (まだ一覧に載らない) のジョブの数を変える。 */
    setStarting(count: number): void;
}

const summaryKeys = [
    "job_id",
    "title",
    "tool_id",
    "tool_name",
    "state",
    "outcome",
    "error",
    "progress",
    "phase",
    "current",
    "created_at",
    "started_at",
    "finished_at",
    "seen",
    "resumable",
] as const satisfies readonly (keyof JobSummary)[];

function toSummary(detail: JobDetail): JobSummary {
    const summary: Partial<Record<keyof JobSummary, unknown>> = {};
    for (const key of summaryKeys) summary[key] = detail[key];
    return summary as unknown as JobSummary;
}

const clone = <T>(value: T): T => structuredClone(value);

/** 偽物のジョブの `request.json`。試験と見本は、使う所だけを指定する。 */
export function fakeRequest(overrides: Partial<JobRequest> = {}): JobRequest {
    return {
        schema: 1,
        job_id: "fake",
        created_at: "2026-12-16T04:43:00Z",
        created_mono_ms: null,
        title: "",
        tool: {
            id: "bundled:shuffle_psv",
            name: "shuffle_psv",
            program: "/app-data/tools/dist/0123456789abcdef/shuffle_psv",
            sha256: "0".repeat(64),
            bundle_id: "0123456789abcdef",
            rshogi_commit: null,
        },
        argv: [],
        cwd: "/app-data/tools/jobs/fake",
        env: {},
        values: {},
        plan: null,
        resources: { writes: [], read_roots: [], nnue_ids: [], engine_ids: [] },
        parent_job_id: null,
        ...overrides,
    };
}

export function fakeRunnerState(
    phase: RunnerState["phase"],
    stop: StopMode | null,
    updatedAt: string,
): RunnerState {
    return {
        schema: 1,
        phase,
        runner_pid: 4100,
        tool_pid: 4101,
        tool_started_at: updatedAt,
        tool_start_id: null,
        started_at: updatedAt,
        updated_at: updatedAt,
        stop,
        log_generations: { stdout: 0, stderr: 0 },
    };
}

export function fakeStatus(
    overrides: Partial<ToolStatus> & Pick<ToolStatus, "updated_at">,
): ToolStatus {
    return {
        schema: 1,
        seq: 1,
        tool: "shuffle_psv",
        pid: 4101,
        state: "running",
        outcome: null,
        error: null,
        phase: null,
        progress: null,
        current: null,
        message: null,
        metrics: {},
        artifacts: [],
        resumable: false,
        ...overrides,
    };
}

function asList(value: ToolValues[string] | undefined): string[] {
    if (value === undefined || typeof value === "boolean") return [];
    return Array.isArray(value) ? value : [value];
}

function fakeValidate(
    description: ToolDescribe,
    values: ToolValues,
    files: Record<string, FakeFile>,
): ValidateReport {
    const args = activeArgs(description);
    const errors: ValidationIssue[] = [];
    const inputs: { path: string; bytes: number; records: number | null }[] = [];
    const outputs: PlanOutput[] = [];
    const tempDirs: string[] = [];
    const argv: string[] = [];
    for (const arg of args) {
        const value = values[arg.id];
        if (value === undefined) {
            const excused = arg.required_unless.some((id) => values[id] !== undefined);
            const required = arg.required || arg.required_unless.length > 0;
            if (required && !excused) {
                errors.push({
                    code: "missing",
                    args: [arg.id],
                    message: `${arg.long ? `--${arg.long}` : arg.id} is required`,
                });
            }
            continue;
        }
        for (const other of arg.conflicts_with) {
            if (values[other] !== undefined && arg.id < other) {
                errors.push({
                    code: "conflict",
                    args: [arg.id, other],
                    message: `${arg.id} and ${other} cannot be used together`,
                });
            }
        }
        const flag = arg.long ? `--${arg.long}` : "";
        if (typeof value === "boolean") {
            if (arg.value.kind === "flag") {
                if (value) argv.push(flag);
            } else argv.push(`${flag}=${value}`);
            continue;
        }
        if (!arg.positional) for (const item of asList(value)) argv.push(`${flag}=${item}`);
        else argv.push(...asList(value));
        // 複数の入力を 1 つの文字列で受ける引数は、ツールが自前でカンマで分ける。
        const items =
            arg.ui.role === "input_list"
                ? asList(value).flatMap((item) => item.split(","))
                : asList(value);
        for (const item of items) {
            const malformed =
                arg.value.kind === "int"
                    ? !/^-?\d+$/.test(item)
                    : arg.value.kind === "float" && !/^-?\d+(\.\d+)?$/.test(item);
            if (malformed) {
                errors.push({
                    code: "invalid_value",
                    args: [arg.id],
                    message: `invalid value '${item}' for ${flag}`,
                });
            }
            switch (arg.ui.role) {
                case "input_file":
                case "startpos_file":
                case "input_path":
                case "input_list":
                case "input_dir": {
                    const file = files[item];
                    if (!file && arg.ui.role !== "input_dir") {
                        errors.push({
                            code: "input_not_found",
                            args: [arg.id],
                            message: `input not found: ${item}`,
                        });
                    }
                    inputs.push({
                        path: item,
                        // 実物のツールは、大きさを取れない入力 (見つからないファイル) の `bytes` を null で出す。
                        bytes: file ? file.bytes : (null as unknown as number),
                        records: file?.records ?? null,
                    });
                    break;
                }
                case "output_file":
                case "output_dir":
                case "output_prefix":
                    outputs.push({
                        path: item,
                        kind:
                            arg.ui.role === "output_file"
                                ? "file"
                                : arg.ui.role === "output_dir"
                                  ? "dir"
                                  : "prefix",
                        exists: item in files,
                        on_existing: arg.ui.dangers.includes("overwrites_output")
                            ? "overwrite"
                            : description.capabilities.resume.mode === "none"
                              ? "refuse"
                              : description.capabilities.resume.mode === "rerun"
                                ? "skip"
                                : "resume",
                    });
                    break;
                case "temp_dir":
                    tempDirs.push(item);
                    break;
                default:
                    break;
            }
        }
    }
    const inputBytes = inputs.reduce((sum, input) => sum + input.bytes, 0);
    return {
        validation: {
            schema: 1,
            ok: errors.length === 0,
            errors,
            warnings: [],
            deferred_checks: [],
            plan: {
                inputs,
                inputs_truncated: false,
                outputs,
                temp_dirs: tempDirs,
                estimated_memory_bytes: null,
                estimated_output_bytes:
                    inputBytes > 0 && outputs.some((output) => output.kind === "file")
                        ? inputBytes
                        : null,
                estimated_temp_bytes: null,
            },
        },
        argv: [description.tool, ...argv],
        conflicts: [],
        free_space: [],
    };
}

/** メモリの中でジョブが進む `ToolsClient`。試験と、見本の描画に使う。 */
export function createFakeToolsClient(options: FakeToolsOptions): FakeTools {
    let now = options.now.getTime();
    const jobs = new Map<string, FakeJob>(
        (options.jobs ?? []).map((job) => [job.detail.job_id, clone(job)]),
    );
    const files = { ...(options.files ?? {}) };
    let settings: ToolsSettings = options.settings ?? {
        external_tools_dir: null,
        prefer_external: [],
        on_close: "ask",
    };
    const listeners = new Set<(update: JobUpdated) => void>();
    const calls: FakeTools["calls"] = [];
    let nextId = 1;
    let closed = false;
    let closeHandlerReady = false;
    let starting = 0;
    const closeListeners = new Set<(request: CloseRequested) => void>();
    const failures = options.failures ?? {};
    const failIfAsked = (name: string) => {
        if (name in failures) throw failures[name];
    };
    const commandError = (
        code: ToolsErrorCode,
        message: string,
        detail: string | null = null,
    ): ToolsErrorPayload => ({ code, message, detail });
    const keepsRunning = options.keepsRunningAfterExit ?? true;
    const closeBlockers = () =>
        [...jobs.values()]
            .map((job) => job.detail)
            .filter((detail) =>
                ["launching", "running", "stopping", "orphaned"].includes(detail.state),
            );

    const iso = () => new Date(now).toISOString();
    const emit = (jobId: string) => {
        for (const listener of listeners) listener({ job_id: jobId });
    };
    const record = (name: string, args: unknown) => calls.push({ name, args: clone(args) });
    const requireJob = (jobId: string): FakeJob => {
        const job = jobs.get(jobId);
        if (!job) throw new Error(`job not found: ${jobId}`);
        return job;
    };
    const rawDescribe = (toolId: string): ToolDescribe => {
        const description = options.descriptions[toolId.replace(/^[a-z]+:/, "")];
        if (!description) throw new Error(`tool not found: ${toolId}`);
        return description;
    };
    // 偽物の中の検証・再開の計画は、Rust 側と同じく欠けを埋めた形で引数定義を読む。
    const describe = (toolId: string): ToolDescribe => normalizeDescribe(rawDescribe(toolId));

    const finish = (job: FakeJob, outcome: "completed" | "stopped" | "killed") => {
        const detail = job.detail;
        detail.state = "finished";
        detail.outcome = outcome;
        detail.finished_at = iso();
        detail.seen = false;
        detail.artifacts = detail.artifacts.map((artifact) => ({
            ...artifact,
            complete: outcome === "completed",
        }));
        if (detail.progress) detail.progress = { ...detail.progress, rate: null, eta_secs: null };
        detail.runner_state = fakeRunnerState("finished", detail.runner_state?.stop ?? null, iso());
        job.speed = 0;
    };

    const advance = (seconds: number) => {
        now += seconds * 1000;
        for (const job of jobs.values()) {
            const detail = job.detail;
            if (detail.state === "launching") {
                detail.state = "running";
                detail.started_at = iso();
                emit(detail.job_id);
                continue;
            }
            if (detail.state === "stopping") {
                finish(job, "stopped");
                emit(detail.job_id);
                continue;
            }
            if (detail.state !== "running" || !detail.progress || job.speed <= 0) continue;
            const total = detail.progress.total;
            const completed = Math.min(
                total ?? Number.POSITIVE_INFINITY,
                detail.progress.completed + job.speed * seconds,
            );
            detail.progress = {
                ...detail.progress,
                completed,
                rate: job.speed,
                eta_secs: total === null ? null : (total - completed) / job.speed,
            };
            job.stdout += `[${iso().slice(11, 19)}] ${Math.round(completed)} ${detail.progress.unit}\n`;
            if (total !== null && completed >= total) finish(job, "completed");
            emit(detail.job_id);
        }
    };

    const stop = (jobId: string, mode: StopMode) => {
        const job = requireJob(jobId);
        if (job.detail.state === "orphaned" && mode !== "force") {
            throw commandError("stopFailed", "Failed to stop", "the runner is gone");
        }
        if (mode === "force") finish(job, "killed");
        else if (job.detail.state === "running" || job.detail.state === "launching") {
            job.detail.state = "stopping";
            job.detail.runner_state = fakeRunnerState("stopping", "graceful", iso());
        }
        emit(jobId);
    };

    const commands = {
        listTools(): ToolSummary[] {
            const externalOnly = new Set(options.externalOnly ?? []);
            const bundled = Object.values(options.descriptions)
                .map(normalizeDescribe)
                .filter((description) => !externalOnly.has(description.tool))
                .map(
                    (description): ToolSummary => ({
                        id: `bundled:${description.tool}`,
                        name: description.tool,
                        source: "bundled",
                        available: true,
                        unavailable_reason: null,
                        about: description.command.about,
                        capabilities: description.capabilities,
                        rshogi_commit: description.build.commit,
                        features: description.build.features,
                    }),
                );
            return [...bundled, ...(options.externalTools ?? [])];
        },
        describeTool({ toolId }: { toolId: string }) {
            return rawDescribe(toolId);
        },
        validate(args: { toolId: string; values: ToolValues }) {
            const response = fakeValidate(describe(args.toolId), args.values, files);
            return options.adjustValidation?.(response, args.values) ?? response;
        },
        startJob(request: StartJobArgs) {
            const description = describe(request.toolId);
            const response = fakeValidate(description, request.values, files);
            const adjusted = options.adjustValidation?.(response, request.values) ?? response;
            if (!adjusted.validation.ok) {
                throw commandError("validationFailed", "validation failed");
            }
            const overwrites = (adjusted.validation.plan?.outputs ?? []).filter(
                (output) => output.exists && output.on_existing === "overwrite",
            );
            const unconfirmed = overwrites.find(
                (output) => !request.confirmedOverwrites.includes(output.path),
            );
            if (unconfirmed) {
                throw commandError(
                    "overwriteNotConfirmed",
                    "overwrite is not confirmed",
                    unconfirmed.path,
                );
            }
            const jobId = `fake-${nextId++}`;
            const artifacts = (adjusted.validation.plan?.outputs ?? []).map((output) => ({
                role: "output",
                path: output.path,
                complete: false,
            }));
            jobs.set(jobId, {
                stdout: "",
                stderr: "",
                speed: 10,
                detail: {
                    job_id: jobId,
                    title: request.title,
                    tool_id: request.toolId,
                    tool_name: description.tool,
                    state: "launching",
                    outcome: null,
                    error: null,
                    progress: null,
                    phase: null,
                    current: null,
                    created_at: iso(),
                    started_at: null,
                    finished_at: null,
                    seen: false,
                    resumable: false,
                    request: fakeRequest({
                        job_id: jobId,
                        created_at: iso(),
                        title: request.title,
                        values: clone(request.values),
                        plan: adjusted.validation.plan,
                        argv: adjusted.argv,
                        resources: {
                            writes: (adjusted.validation.plan?.outputs ?? []).map(
                                (output) => output.path,
                            ),
                            read_roots: [],
                            nnue_ids: [...request.uses.nnueIds],
                            engine_ids: [],
                        },
                        parent_job_id: request.parentJobId,
                        ...(request.uses.savedEngineOptions && {
                            saved_engine_options: clone(request.uses.savedEngineOptions),
                        }),
                    }),
                    runner_state: null,
                    status: null,
                    result: null,
                    artifacts,
                    log_sizes: { stdout: 0, stderr: 0 },
                },
            });
            emit(jobId);
            return { job_id: jobId };
        },
        restartPlan({ jobId }: { jobId: string }) {
            const { detail } = requireJob(jobId);
            const values = clone(detail.request.values);
            const resume = describe(detail.tool_id).capabilities.resume;
            const resumeValues = { ...values };
            for (const id of resume.args) resumeValues[id] = true;
            return {
                resume: detail.resumable
                    ? {
                          available: true,
                          reason: null,
                          values: resumeValues,
                          // 強制停止・失敗・中断で終わった生成は、出力先に印を残している。
                          unlocks:
                              detail.tool_name === "gensfen" &&
                              (detail.state === "interrupted" ||
                                  detail.outcome === "killed" ||
                                  detail.outcome === "failed"),
                      }
                    : { available: false, reason: "not_resumable", values: null, unlocks: false },
                rerun: { available: true, reason: null, values, unlocks: false },
            };
        },
        listJobs({ limit, before }: { limit: number; before: string | null }) {
            const sorted = [...jobs.values()]
                .map((job) => toSummary(job.detail))
                .sort((a, b) => b.created_at.localeCompare(a.created_at));
            const start = before ? sorted.findIndex((job) => job.job_id === before) + 1 : 0;
            return {
                jobs: sorted.slice(start, start + limit),
                has_more: sorted.length > start + limit,
            };
        },
        getJob({ jobId }: { jobId: string }) {
            return requireJob(jobId).detail;
        },
        readLog(args: {
            jobId: string;
            stream: LogStream;
            cursor: LogCursor | null;
            maxBytes: number;
        }) {
            const job = requireJob(args.jobId);
            const rotated = args.stream === "stdout" ? job.rotatedStdout : undefined;
            if (rotated !== undefined && args.cursor?.generation === 0) {
                const rest = rotated.slice(args.cursor.offset, args.cursor.offset + args.maxBytes);
                return {
                    text: rest,
                    next_cursor:
                        rest === ""
                            ? { generation: 1, offset: 0 }
                            : { generation: 0, offset: args.cursor.offset + rest.length },
                    truncated: false,
                };
            }
            const text = job[args.stream];
            const from = args.cursor
                ? Math.min(args.cursor.offset, text.length)
                : Math.max(0, text.length - args.maxBytes);
            const chunk = text.slice(from, from + args.maxBytes);
            return {
                text: chunk,
                next_cursor: {
                    generation: args.cursor?.generation ?? (rotated === undefined ? 0 : 1),
                    offset: from + chunk.length,
                },
                truncated: Boolean(job.logRotated) && args.cursor === null,
            };
        },
        stopJob(args: { jobId: string; mode: StopMode }) {
            stop(args.jobId, args.mode);
        },
        markSeen(args: { jobIds: string[] }) {
            for (const jobId of args.jobIds) {
                const job = jobs.get(jobId);
                if (job) job.detail.seen = true;
            }
        },
        removeJob(args: { jobId: string }) {
            jobs.delete(args.jobId);
        },
        revealPath() {},
        engineChoices(): EngineChoice[] {
            return (
                options.engines ?? [
                    { id: "bundled", display_name: "rshogi", available: true },
                    { id: "reg-suisho", display_name: "Suisho5", available: true },
                ]
            );
        },
        matchSummary({ jobId }: { jobId: string }): MatchSummary {
            return requireJob(jobId).matchSummary ?? { analysis: null, partial: true, error: null };
        },
        getSettings() {
            return settings;
        },
        nnuePaths({ nnueId }: { nnueId: string }) {
            return {
                nnue_path: `/app-data/nnue/${nnueId}.nnue`,
                progress_coeff_path: options.nnueWithoutCoeff?.includes(nnueId)
                    ? null
                    : `/app-data/nnue/${nnueId}.progress`,
            };
        },
        setSettings(args: { settings: ToolsSettings }) {
            settings = clone(args.settings);
            return settings;
        },
        platform() {
            return { keeps_running_after_exit: keepsRunning };
        },
        closeHandlerReady({ ready }: { ready: boolean }) {
            closeHandlerReady = ready;
        },
        stopAllForClose(args: { mode: StopMode }) {
            const ids = closeBlockers().map((detail) => detail.job_id);
            const failed: string[] = [];
            for (const id of ids) {
                try {
                    stop(id, args.mode);
                } catch {
                    failed.push(id);
                }
            }
            if (failed.length > 0) {
                throw commandError(
                    "stopFailed",
                    "Some jobs could not be asked to stop",
                    JSON.stringify(failed),
                );
            }
            return ids;
        },
        proceedClose() {
            if (starting > 0 || (!keepsRunning && closeBlockers().length > 0)) {
                throw commandError("jobsStillRunning", "jobs are still running");
            }
            closed = true;
        },
    };

    // 呼び出しの記録と失敗の指定は、`ToolsApi` の関数の名前で持つ。
    const COMMAND_METHODS: Record<string, keyof typeof commands> = {
        tools_list: "listTools",
        tools_describe: "describeTool",
        tools_validate: "validate",
        tools_job_start: "startJob",
        tools_job_restart_plan: "restartPlan",
        tools_job_list: "listJobs",
        tools_job_get: "getJob",
        tools_job_log: "readLog",
        tools_job_stop: "stopJob",
        tools_job_mark_seen: "markSeen",
        tools_job_remove: "removeJob",
        tools_reveal_path: "revealPath",
        tools_engine_choices: "engineChoices",
        tools_nnue_paths: "nnuePaths",
        tools_match_summary: "matchSummary",
        tools_settings_get: "getSettings",
        tools_settings_set: "setSettings",
        tools_platform: "platform",
        tools_close_handler_ready: "closeHandlerReady",
        tools_close_stop_all: "stopAllForClose",
        tools_close_proceed: "proceedClose",
    };

    const client: ToolsClient = createToolsClient(
        createToolsApi({
            invoke: async <T>(command: string, args?: unknown): Promise<T> => {
                const method = COMMAND_METHODS[command];
                if (!method) throw new Error(`unknown command: ${command}`);
                record(method, args ?? null);
                failIfAsked(method);
                const handler = commands[method] as (args: unknown) => unknown;
                // 応答の中身は呼ばれた時点のもの (遅れて届く古い応答のまね)。
                const result = clone(handler(args)) as T;
                await options.delays?.[method]?.();
                return result;
            },
            listen: async <T>(event: string, handler: (event: { payload: T }) => void) => {
                const deliver = (payload: unknown) => handler({ payload: clone(payload) as T });
                const target: Set<(payload: never) => void> | null =
                    event === JOB_UPDATED_EVENT
                        ? listeners
                        : event === CLOSE_REQUESTED_EVENT
                          ? closeListeners
                          : null;
                if (!target) throw new Error(`unknown event: ${event}`);
                target.add(deliver);
                return () => {
                    target.delete(deliver);
                };
            },
        }),
    );

    const requestClose = () => {
        const blockers = closeBlockers();
        if (blockers.length + starting === 0) {
            closed = true;
            return;
        }
        if (!closeHandlerReady) {
            if (!keepsRunning) {
                for (const detail of blockers) {
                    if (detail.state !== "orphaned") stop(detail.job_id, "graceful");
                }
            }
            closed = true;
            return;
        }
        if (settings.on_close === "keep_running" && keepsRunning) {
            closed = true;
            return;
        }
        const request: CloseRequested = {
            job_ids: blockers.map((detail) => detail.job_id),
            on_close: settings.on_close,
            keeps_running_after_exit: keepsRunning,
        };
        for (const listener of closeListeners) listener(request);
    };

    return {
        client,
        advance,
        job: (jobId) => jobs.get(jobId),
        calls,
        notifyUpdated: emit,
        requestClose,
        closed: () => closed,
        addFile: (path, file) => {
            files[path] = file;
        },
        setStarting: (count) => {
            starting = count;
        },
    };
}
