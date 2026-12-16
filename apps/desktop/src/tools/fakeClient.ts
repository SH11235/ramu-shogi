import type { JobStartRequest, ToolsClient } from "./client";
import { activeArgs } from "./formModel";
import type {
    CloseRequest,
    EngineChoice,
    JobDetail,
    JobSummary,
    LogStream,
    MatchSummary,
    PlanOutput,
    ToolDescription,
    ToolSummary,
    ToolsSettings,
    ToolValues,
    ValidateResponse,
    ValidationIssue,
} from "./types";

export interface FakeJob {
    detail: JobDetail;
    stdout: string;
    stderr: string;
    /** 1 秒あたりに進める量。0 なら進まない。 */
    speed: number;
    /** ログの古い分が回されて読めない、という応答を返す。 */
    logRotated?: boolean;
    /** 対局評価の集計として返す値 (実物の analyze_selfplay の出力の代わり)。 */
    matchSummary?: MatchSummary;
}

export interface FakeFile {
    bytes: number;
    records: number | null;
}

export interface FakeToolsOptions {
    now: Date;
    descriptions: Record<string, ToolDescription>;
    jobs?: FakeJob[];
    /** 既にあるファイル。入力の大きさと、出力の上書きの判定に使う。 */
    files?: Record<string, FakeFile>;
    settings?: ToolsSettings;
    keepsRunningAfterExit?: boolean;
    /** 検証の結果に足す注意と見積もり (見本と試験で場面を作るため)。 */
    adjustValidation?: (response: ValidateResponse, values: ToolValues) => ValidateResponse;
    externalTools?: ToolSummary[];
    /** 進みの係数のファイルを持たない評価関数の id。 */
    nnueWithoutCoeff?: string[];
    /** 指定した command を失敗させる (試験で失敗の経路を作るため)。 */
    failures?: Partial<Record<string, unknown>>;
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

function asList(value: ToolValues[string] | undefined): string[] {
    if (value === undefined || typeof value === "boolean") return [];
    return Array.isArray(value) ? value : [value];
}

function fakeValidate(
    description: ToolDescription,
    values: ToolValues,
    files: Record<string, FakeFile>,
): ValidateResponse {
    const args = activeArgs(description);
    const errors: ValidationIssue[] = [];
    const inputs: { path: string; bytes: number | null; records: number | null }[] = [];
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
            if (arg.value.kind === "int" && !/^-?\d+$/.test(item)) {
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
                        bytes: file?.bytes ?? null,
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
    const inputBytes = inputs.reduce((sum, input) => sum + (input.bytes ?? 0), 0);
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
    const listeners = new Set<(jobId: string) => void>();
    const calls: FakeTools["calls"] = [];
    let nextId = 1;
    let closed = false;
    const closeListeners = new Set<(request: CloseRequest) => void>();
    const failures = options.failures ?? {};
    const failIfAsked = (name: string) => {
        if (name in failures) throw failures[name];
    };
    const commandError = (code: string, message: string) =>
        Object.assign(new Error(message), { code, detail: null });
    const keepsRunning = options.keepsRunningAfterExit ?? true;
    const closeBlockers = () =>
        [...jobs.values()]
            .map((job) => job.detail)
            .filter((detail) =>
                ["launching", "running", "stopping", "orphaned"].includes(detail.state),
            );

    const iso = () => new Date(now).toISOString();
    const emit = (jobId: string) => {
        for (const listener of listeners) listener(jobId);
    };
    const record = (name: string, args: unknown) => calls.push({ name, args: clone(args) });
    const requireJob = (jobId: string): FakeJob => {
        const job = jobs.get(jobId);
        if (!job) throw new Error(`job not found: ${jobId}`);
        return job;
    };
    const describe = (toolId: string): ToolDescription => {
        const description = options.descriptions[toolId.replace(/^[a-z]+:/, "")];
        if (!description) throw new Error(`tool not found: ${toolId}`);
        return description;
    };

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
        detail.runner_state = {
            phase: "finished",
            stop: detail.runner_state?.stop ?? null,
            updated_at: iso(),
        };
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

    const stop = (jobId: string, mode: "graceful" | "force") => {
        const job = requireJob(jobId);
        if (mode === "force") finish(job, "killed");
        else if (job.detail.state === "running" || job.detail.state === "launching") {
            job.detail.state = "stopping";
            job.detail.runner_state = { phase: "stopping", stop: "graceful", updated_at: iso() };
        }
        emit(jobId);
    };

    const client: ToolsClient = {
        async tools_list() {
            const bundled = Object.values(options.descriptions).map(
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
            return clone([...bundled, ...(options.externalTools ?? [])]);
        },
        async tools_describe({ toolId }) {
            return clone(describe(toolId));
        },
        async tools_validate(args) {
            record("tools_validate", args);
            const response = fakeValidate(describe(args.toolId), args.values, files);
            return clone(options.adjustValidation?.(response, args.values) ?? response);
        },
        async tools_job_start(request: JobStartRequest) {
            record("tools_job_start", request);
            const description = describe(request.toolId);
            const response = fakeValidate(description, request.values, files);
            const adjusted = options.adjustValidation?.(response, request.values) ?? response;
            failIfAsked("tools_job_start");
            if (!adjusted.validation.ok) {
                throw commandError("validationFailed", "validation failed");
            }
            const overwrites = (adjusted.validation.plan?.outputs ?? []).filter(
                (output) => output.exists && output.on_existing === "overwrite",
            );
            if (overwrites.some((output) => !request.confirmedOverwrites.includes(output.path))) {
                throw commandError("overwriteNotConfirmed", "overwrite is not confirmed");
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
                    request: {
                        values: clone(request.values),
                        plan: adjusted.validation.plan,
                        argv: adjusted.argv,
                        parent_job_id: request.parentJobId,
                    },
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
        async tools_job_restart_plan({ jobId }) {
            const { detail } = requireJob(jobId);
            const values = clone(detail.request?.values ?? {});
            const resume = describe(detail.tool_id).capabilities.resume;
            const resumeValues = { ...values };
            for (const id of resume.args) resumeValues[id] = true;
            return {
                resume: detail.resumable
                    ? { available: true, reason: null, values: resumeValues }
                    : { available: false, reason: null, values: null },
                rerun: { available: true, reason: null, values },
            };
        },
        async tools_job_list({ limit, before }) {
            const sorted = [...jobs.values()]
                .map((job) => toSummary(job.detail))
                .sort((a, b) => b.created_at.localeCompare(a.created_at));
            const start = before ? sorted.findIndex((job) => job.job_id === before) + 1 : 0;
            return clone({
                jobs: sorted.slice(start, start + limit),
                has_more: sorted.length > start + limit,
            });
        },
        async tools_job_get({ jobId }) {
            return clone(requireJob(jobId).detail);
        },
        async tools_job_log({ jobId, stream, cursor, maxBytes }) {
            const job = requireJob(jobId);
            const text = job[stream satisfies LogStream];
            const from = cursor
                ? Math.min(cursor.offset, text.length)
                : Math.max(0, text.length - maxBytes);
            const chunk = text.slice(from, from + maxBytes);
            return {
                text: chunk,
                next_cursor: { generation: cursor?.generation ?? 0, offset: from + chunk.length },
                truncated: Boolean(job.logRotated) && cursor === null,
            };
        },
        async tools_job_stop(args) {
            record("tools_job_stop", args);
            failIfAsked("tools_job_stop");
            stop(args.jobId, args.mode);
        },
        async tools_job_mark_seen(args) {
            record("tools_job_mark_seen", args);
            for (const jobId of args.jobIds) {
                const job = jobs.get(jobId);
                if (job) job.detail.seen = true;
            }
        },
        async tools_job_remove(args) {
            record("tools_job_remove", args);
            jobs.delete(args.jobId);
        },
        async tools_reveal_path(args) {
            record("tools_reveal_path", args);
        },
        async tools_engine_choices(): Promise<EngineChoice[]> {
            return [
                { id: "bundled", display_name: "rshogi", available: true },
                { id: "reg-suisho", display_name: "Suisho5", available: true },
            ];
        },
        async tools_match_summary({ jobId }) {
            record("tools_match_summary", { jobId });
            failIfAsked("tools_match_summary");
            return clone(
                requireJob(jobId).matchSummary ?? { analysis: null, partial: true, error: null },
            );
        },
        async tools_settings_get() {
            return clone(settings);
        },
        async tools_nnue_paths({ nnueId }) {
            return {
                nnue_path: `/app-data/nnue/${nnueId}.nnue`,
                progress_coeff_path: options.nnueWithoutCoeff?.includes(nnueId)
                    ? null
                    : `/app-data/nnue/${nnueId}.progress`,
            };
        },
        async tools_settings_set(args) {
            record("tools_settings_set", args);
            settings = clone(args.settings);
            return clone(settings);
        },
        async tools_platform() {
            return { keeps_running_after_exit: keepsRunning };
        },
        onJobUpdated(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        onCloseRequested(listener) {
            closeListeners.add(listener);
            return () => closeListeners.delete(listener);
        },
        async tools_close_stop_all(args) {
            record("tools_close_stop_all", args);
            failIfAsked("tools_close_stop_all");
            const ids = closeBlockers().map((detail) => detail.job_id);
            for (const id of ids) stop(id, args.mode);
            return ids;
        },
        async tools_close_proceed() {
            record("tools_close_proceed", null);
            failIfAsked("tools_close_proceed");
            if (!keepsRunning && closeBlockers().length > 0) {
                throw commandError("jobsStillRunning", "jobs are still running");
            }
            closed = true;
        },
    };

    const requestClose = () => {
        const blockers = closeBlockers();
        const silent = settings.on_close === "keep_running" && keepsRunning;
        if (closeListeners.size === 0 || blockers.length === 0 || silent) {
            closed = true;
            return;
        }
        const request: CloseRequest = {
            job_ids: blockers.map((detail) => detail.job_id),
            on_close: settings.on_close,
            keeps_running_after_exit: keepsRunning,
        };
        for (const listener of closeListeners) listener(clone(request));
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
    };
}
