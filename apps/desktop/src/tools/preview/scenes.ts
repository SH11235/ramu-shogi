import type { FakeJob, FakeToolsOptions } from "../fakeClient";
import type {
    JobArtifact,
    JobDetail,
    JobProgress,
    ToolDescription,
    ToolValues,
    ValidateResponse,
} from "../types";
import fixtures from "./describeFixtures.json";

/** 見本の画面が「今」として扱う時刻。画像を撮り直しても同じ絵になるように固定する。 */
export const PREVIEW_NOW = new Date(2026, 11, 16, 13, 43, 0);

const descriptions = fixtures as unknown as Record<string, ToolDescription>;

const at = (day: number, hour: number, minute: number): string =>
    new Date(2026, 11, day, hour, minute, 0).toISOString();

interface JobSeed {
    id: string;
    title: string;
    tool: string;
    state: JobDetail["state"];
    outcome?: JobDetail["outcome"];
    error?: string;
    progress?: JobProgress;
    phase?: JobDetail["phase"];
    message?: string;
    metrics?: Record<string, number>;
    created: string;
    finished?: string;
    lastSeen?: string;
    seen?: boolean;
    resumable?: boolean;
    values?: ToolValues;
    artifacts?: JobArtifact[];
    stdout?: string;
    stderr?: string;
    speed?: number;
    logRotated?: boolean;
}

function job(seed: JobSeed): FakeJob {
    const artifacts = seed.artifacts ?? [];
    const lastSeen = seed.lastSeen ?? seed.finished ?? PREVIEW_NOW.toISOString();
    return {
        stdout: seed.stdout ?? "",
        stderr: seed.stderr ?? "",
        speed: seed.speed ?? 0,
        logRotated: seed.logRotated,
        detail: {
            job_id: seed.id,
            title: seed.title,
            tool_id: `bundled:${seed.tool}`,
            tool_name: seed.tool,
            state: seed.state,
            outcome: seed.outcome ?? null,
            error: seed.error ?? null,
            progress: seed.progress ?? null,
            phase: seed.phase ?? null,
            current: null,
            created_at: seed.created,
            started_at: seed.state === "launching" ? null : seed.created,
            finished_at: seed.finished ?? null,
            seen: seed.seen ?? true,
            resumable: seed.resumable ?? false,
            request: { values: seed.values ?? {}, plan: null, argv: [], parent_job_id: null },
            runner_state:
                seed.state === "launching"
                    ? null
                    : { phase: seed.state, stop: null, updated_at: lastSeen },
            status: {
                state: seed.state,
                outcome: seed.outcome ?? null,
                error: seed.error ?? null,
                phase: seed.phase ?? null,
                progress: seed.progress ?? null,
                current: null,
                message: seed.message ?? null,
                metrics: seed.metrics ?? {},
                artifacts,
                resumable: seed.resumable ?? false,
                updated_at: lastSeen,
            },
            result: null,
            artifacts,
            log_sizes: { stdout: seed.stdout?.length ?? 0, stderr: seed.stderr?.length ?? 0 },
        },
    };
}

const TOURNAMENT_DIR = "/data/shogi/runs/tournament/20261216-new-vs-base-1m-nodes";
const TEACHER_DIR = "/data/shogi/teachers/gated-2026-12";

const tournamentValues: ToolValues = {
    engines: ["engine:bundled", "engine:bundled"],
    engine_labels: ["new-1536", "base-1536"],
    games: "200",
    nodes: "1000000",
    concurrency: "8",
    startpos_file: "/data/shogi/startpos/balanced-24ply.sfen",
    out_dir: TOURNAMENT_DIR,
};

const tournamentLog = `[13:38:44] game 115 new-1536 (先手) vs base-1536: 後手勝ち 162 手
[13:39:20] game 116 base-1536 (先手) vs new-1536: 後手勝ち 127 手
[13:40:15] game 117 base-1536 (先手) vs new-1536: 先手勝ち 139 手
[13:41:07] game 118 new-1536 (先手) vs base-1536: 先手勝ち 131 手
[13:41:52] game 119 base-1536 (先手) vs new-1536: 後手勝ち 148 手
[13:42:30] game 120 new-1536 (先手) vs base-1536: 千日手 96 手
[13:42:30] pair 3/6  W 52  L 41  D 27  LLR 1.20 (-2.94, 2.94)
[13:42:31] game 121 started (base-1536 先手)
[13:42:31] game 122 started (new-1536 先手)
`;

const running = job({
    id: "job-running",
    title: "新しい評価関数と基準の比較 (1 手 100 万ノード・400 局)",
    tool: "tournament",
    state: "running",
    progress: { completed: 120, total: 400, skipped: 0, unit: "games", rate: 0.05, eta_secs: 5580 },
    phase: { id: "play", label: "対局", index: 1, count: 1 },
    message: "組 3 / 6",
    metrics: { sprt_llr: 1.2, sprt_llr_lower: -2.94, sprt_llr_upper: 2.94 },
    created: at(16, 13, 2),
    values: tournamentValues,
    artifacts: [
        {
            role: "game_records",
            path: `${TOURNAMENT_DIR}/pair-0-1__new-1536-vs-base-1536.jsonl`,
            complete: false,
        },
        { role: "report", path: `${TOURNAMENT_DIR}/summary.json`, complete: false },
    ],
    stdout: tournamentLog,
    stderr: "",
});

const shuffling = job({
    id: "job-shuffle",
    title: "gated-2026-12 のシャッフル",
    tool: "shuffle_psv",
    state: "running",
    progress: {
        completed: 457_520_000,
        total: 1_204_000_000,
        skipped: 0,
        unit: "records",
        rate: 1_030_000,
        eta_secs: 725,
    },
    phase: { id: "write", label: "シャッフルと書き出し", index: 2, count: 2 },
    created: at(16, 13, 31),
    values: {
        input: `${TEACHER_DIR}/gated-2026-12.psv`,
        output: `${TEACHER_DIR}/gated-2026-12-shuffled.psv`,
        chunk_size: "50000000",
    },
    artifacts: [
        { role: "output", path: `${TEACHER_DIR}/gated-2026-12-shuffled.psv`, complete: false },
    ],
    stdout: "Pass 1/2 done: 25 chunks\nPass 2/2: writing 1,204,000,000 records\n",
});

const validated = job({
    id: "job-validated",
    title: "gated-2026-12 の検査",
    tool: "validate_psv",
    state: "finished",
    outcome: "completed",
    progress: {
        completed: 1_204_000_000,
        total: 1_204_000_000,
        skipped: 0,
        unit: "records",
        rate: null,
        eta_secs: null,
    },
    created: at(16, 9, 15),
    finished: at(16, 10, 3),
    seen: false,
    values: { data: [`${TEACHER_DIR}/gated-2026-12.psv`], threads: "28" },
    artifacts: [{ role: "report", path: `${TEACHER_DIR}/validate-report.json`, complete: true }],
    stdout: "checked 1,204,000,000 records\ninvalid: 0\n",
});

const failed = job({
    id: "job-failed",
    title: "水匠5 深さ 9 での付け直し",
    tool: "rescore_psv",
    state: "finished",
    outcome: "failed",
    error: "出力先の空きが足りません (あと 38 GB 必要)",
    progress: {
        completed: 212_000_000,
        total: 1_204_000_000,
        skipped: 0,
        unit: "records",
        rate: 41_000,
        eta_secs: null,
    },
    created: at(16, 3, 48),
    finished: at(16, 5, 14),
    seen: false,
    values: {
        input: [`${TEACHER_DIR}/gated-2026-12-shuffled.psv`],
        output_dir: "/data/shogi/teachers/gated-2026-12-d9",
        nnue: "/data/shogi/nnue/suisho5.nnue",
        search_depth: "9",
        threads: "28",
    },
    artifacts: [
        { role: "partial", path: "/data/shogi/teachers/gated-2026-12-d9/", complete: false },
    ],
    stdout: "[05:13:58] 211,900,000 records  41,022 rec/s\n",
    stderr: "[05:14:02] Error: No space left on device (os error 28)\n[05:14:02] failed to write gated-2026-12-shuffled.psv.part\n",
});

const interrupted = job({
    id: "job-interrupted",
    title: "教師局面の生成 (深さ 9・2 億局面)",
    tool: "gensfen",
    state: "interrupted",
    progress: {
        completed: 61_240_000,
        total: 200_000_000,
        skipped: 0,
        unit: "positions",
        rate: 3720,
        eta_secs: null,
    },
    created: at(15, 21, 40),
    lastSeen: at(16, 2, 14),
    resumable: true,
    values: {
        eval_file: "/data/shogi/nnue/base-1536.nnue",
        games: "2000000",
        depth: "9",
        concurrency: "28",
        out_dir: "/data/shogi/teachers/gensfen-d9-20261215/",
    },
    artifacts: [
        { role: "output", path: "/data/shogi/teachers/gensfen-d9-20261215/", complete: false },
    ],
    stdout: `[02:13:11] file 060 closed: 1,000,000 positions
[02:13:12] file 061 opened
[02:13:58] 61,180,000 positions  3,718 pos/s
[02:14:14] 61,240,000 positions  3,722 pos/s
`,
});

const stopped = job({
    id: "job-stopped",
    title: "持ち時間 10 秒での確認 (200 局)",
    tool: "tournament",
    state: "finished",
    outcome: "stopped",
    progress: { completed: 86, total: 200, skipped: 0, unit: "games", rate: 0.4, eta_secs: null },
    created: at(14, 20, 10),
    finished: at(14, 20, 46),
    values: { ...tournamentValues, games: "100", byoyomi: "10000" },
    artifacts: [
        {
            role: "game_records",
            path: "/data/shogi/runs/tournament/20261214-byoyomi-10s/",
            complete: false,
        },
    ],
    stdout: "[20:46:02] stop requested; waiting for 8 games\n[20:46:40] stopped at 86 games\n",
});

const completed = job({
    id: "job-completed",
    title: "基準どうしの対局 (ノイズの確認・1000 局)",
    tool: "tournament",
    state: "finished",
    outcome: "completed",
    progress: {
        completed: 1000,
        total: 1000,
        skipped: 0,
        unit: "games",
        rate: null,
        eta_secs: null,
    },
    created: at(13, 10, 5),
    finished: at(13, 13, 17),
    values: { ...tournamentValues, games: "500" },
    artifacts: [
        {
            role: "game_records",
            path: "/data/shogi/runs/tournament/20261213-base-vs-base/",
            complete: true,
        },
        {
            role: "report",
            path: "/data/shogi/runs/tournament/20261213-base-vs-base/summary.json",
            complete: true,
        },
    ],
    stdout: "[13:17:20] pair 1/1  W 331  L 327  D 342\n[13:17:20] done: 1000 games\n",
});

const launching = job({
    id: "job-launching",
    title: "gated-2026-12 の重複の除去",
    tool: "psv_dedup",
    state: "launching",
    created: at(16, 13, 42),
    values: {
        input: [`${TEACHER_DIR}/gated-2026-12-shuffled.psv`],
        output: `${TEACHER_DIR}/gated-2026-12-dedup.psv`,
    },
});

const stopping = job({
    ...{
        id: "job-stopping",
        title: "新しい評価関数と基準の比較 (1 手 100 万ノード・400 局)",
        tool: "tournament",
        state: "stopping",
        progress: {
            completed: 120,
            total: 400,
            skipped: 0,
            unit: "games",
            rate: 0.05,
            eta_secs: null,
        },
        phase: { id: "play", label: "対局", index: 1, count: 1 },
        message: "進行中の 8 局が終わるのを待っています (残り 3 局)",
        created: at(16, 13, 2),
        values: tournamentValues,
        artifacts: running.detail.artifacts,
        stdout: `${tournamentLog}[13:42:50] stop requested; waiting for 8 games\n`,
    },
});

const killed = job({
    id: "job-killed",
    title: "gated-2026-12 の分割 (4 GB ごと)",
    tool: "split_psv",
    state: "finished",
    outcome: "killed",
    progress: { completed: 7, total: 13, skipped: 0, unit: "files", rate: 0.02, eta_secs: null },
    created: at(12, 18, 30),
    finished: at(12, 18, 36),
    values: {
        input: `${TEACHER_DIR}/gated-2026-12-shuffled.psv`,
        output_prefix: `${TEACHER_DIR}/split/train`,
        bytes_per_file: "4GB",
    },
    artifacts: [{ role: "output", path: `${TEACHER_DIR}/split/train`, complete: false }],
    stdout: "wrote train_006.bin\n",
});

const orphaned = job({
    id: "job-orphaned",
    title: "教師局面の生成 (ノード 5000・試し)",
    tool: "gensfen",
    state: "orphaned",
    progress: {
        completed: 1_240_000,
        total: 5_000_000,
        skipped: 0,
        unit: "positions",
        rate: null,
        eta_secs: null,
    },
    created: at(16, 11, 20),
    lastSeen: at(16, 12, 51),
    values: {
        eval_file: "/data/shogi/nnue/base-1536.nnue",
        nodes: "5000",
        out_dir: "/data/shogi/teachers/gensfen-n5000-trial/",
    },
    artifacts: [
        { role: "output", path: "/data/shogi/teachers/gensfen-n5000-trial/", complete: false },
    ],
    stdout: "[12:51:02] 1,240,000 positions  3,410 pos/s\n",
});

const unknown = job({
    id: "job-unknown",
    title: "gated-2026-11 の中身の集計",
    tool: "psv_profile",
    state: "unknown",
    created: at(11, 9, 0),
    lastSeen: at(11, 9, 12),
    values: { inputs: ["/data/shogi/teachers/gated-2026-11/gated-2026-11.psv"] },
});

const homeJobs = [running, shuffling, validated, failed, interrupted, stopped, completed];
const allJobs = [...homeJobs, launching, stopping, killed, orphaned, unknown];

const files: FakeToolsOptions["files"] = {
    [`${TEACHER_DIR}/gated-2026-12.psv`]: { bytes: 48_160_000_000, records: 1_204_000_000 },
    [`${TEACHER_DIR}/gated-2026-12-shuffled.psv`]: {
        bytes: 48_160_000_000,
        records: 1_204_000_000,
    },
};

const shuffleBase: ToolValues = {
    input: `${TEACHER_DIR}/gated-2026-12.psv`,
    chunk_size: "50000000",
};

function withEstimates(response: ValidateResponse): ValidateResponse {
    const plan = response.validation.plan;
    if (!plan || plan.inputs.length === 0) return response;
    return {
        ...response,
        validation: {
            ...response.validation,
            plan: {
                ...plan,
                temp_dirs: ["/data/shogi/teachers/gated-2026-12/.shuffle-tmp"],
                estimated_memory_bytes: 2_000_000_000,
                estimated_temp_bytes: 48_160_000_000,
            },
        },
        free_space: [{ path: "/data", available_bytes: 310_000_000_000 }],
    };
}

function withWarning(response: ValidateResponse): ValidateResponse {
    const base = withEstimates(response);
    return {
        ...base,
        validation: {
            ...base.validation,
            warnings: [
                {
                    code: "disk",
                    args: ["output"],
                    message:
                        "出力先と入力が同じディスクにあります。途中で空きが足りなくなると出力は残りません。",
                },
            ],
            deferred_checks: [
                {
                    code: "chunk_memory",
                    message:
                        "Pass 1 の後に、最大のチャンクの実際の大きさでメモリをもう一度検査します",
                },
            ],
        },
    };
}

export interface PreviewScene {
    /** 最初に開く画面。 */
    view:
        | { mode: "tools" }
        | { mode: "tool-job"; jobId: string }
        | { mode: "tool-form"; toolId: string; values: ToolValues };
    fake: Omit<FakeToolsOptions, "now" | "descriptions">;
    openSettings?: boolean;
}

const jobScene = (jobId: string): PreviewScene => ({
    view: { mode: "tool-job", jobId },
    fake: { jobs: allJobs, files },
});

export const PREVIEW_DESCRIPTIONS = descriptions;

export const PREVIEW_SCENES: Record<string, PreviewScene> = {
    "job-running": jobScene("job-running"),
    "job-launching": jobScene("job-launching"),
    "job-stopping": jobScene("job-stopping"),
    "job-completed": jobScene("job-completed"),
    "job-failed": jobScene("job-failed"),
    "job-stopped": jobScene("job-stopped"),
    "job-killed": jobScene("job-killed"),
    "job-interrupted": jobScene("job-interrupted"),
    "job-orphaned": jobScene("job-orphaned"),
    "job-unknown": jobScene("job-unknown"),
    "home-empty": { view: { mode: "tools" }, fake: { jobs: [] } },
    "home-running": {
        view: { mode: "tools" },
        fake: {
            jobs: homeJobs.map((item) => ({ ...item, detail: { ...item.detail, seen: true } })),
        },
    },
    "home-unseen": { view: { mode: "tools" }, fake: { jobs: homeJobs } },
    "form-empty": {
        view: { mode: "tool-form", toolId: "bundled:shuffle_psv", values: {} },
        fake: { jobs: homeJobs, files },
    },
    "form-error": {
        view: {
            mode: "tool-form",
            toolId: "bundled:split_psv",
            values: {
                input: `${TEACHER_DIR}/missing.psv`,
                output_prefix: `${TEACHER_DIR}/split/train`,
                records_per_file: "abc",
            },
        },
        fake: { jobs: homeJobs, files },
    },
    "form-warning": {
        view: {
            mode: "tool-form",
            toolId: "bundled:shuffle_psv",
            values: { ...shuffleBase, output: `${TEACHER_DIR}/gated-2026-12-mixed.psv` },
        },
        fake: { jobs: homeJobs, files, adjustValidation: withWarning },
    },
    "form-overwrite": {
        view: {
            mode: "tool-form",
            toolId: "bundled:shuffle_psv",
            values: { ...shuffleBase, output: `${TEACHER_DIR}/gated-2026-12-shuffled.psv` },
        },
        fake: { jobs: [completed], files, adjustValidation: withEstimates },
    },
    "form-tournament": {
        view: { mode: "tool-form", toolId: "bundled:tournament", values: tournamentValues },
        fake: { jobs: homeJobs, files },
    },
    "form-gensfen": {
        view: { mode: "tool-form", toolId: "bundled:gensfen", values: {} },
        fake: { jobs: homeJobs, files },
    },
    "home-many": {
        view: { mode: "tools" },
        fake: {
            jobs: [
                ...homeJobs,
                ...Array.from({ length: 58 }, (_, index) =>
                    job({
                        id: `job-old-${index}`,
                        title: `gated-2026-${String(11 - (index % 9)).padStart(2, "0")} の検査 (${index + 1} 回目)`,
                        tool: "validate_psv",
                        state: "finished",
                        outcome: "completed",
                        created: at(10 - Math.floor(index / 8), 9 + (index % 8), 10),
                        finished: at(10 - Math.floor(index / 8), 9 + (index % 8), 40),
                    }),
                ),
            ],
        },
    },
    "home-completed-only": { view: { mode: "tools" }, fake: { jobs: [completed] } },
    "job-long": {
        view: { mode: "tool-job", jobId: "job-long" },
        fake: {
            jobs: [
                job({
                    id: "job-long",
                    title: "新しい評価関数 (1536 Threat・200 スーパーバッチ・入玉の行 0.5%) と今のベストの比較、1 手 100 万ノード・互角局面集 24 手・SPRT [0, 5]",
                    tool: "rescore_psv",
                    state: "finished",
                    outcome: "completed",
                    progress: {
                        completed: 12,
                        total: 12,
                        skipped: 0,
                        unit: "files",
                        rate: null,
                        eta_secs: null,
                    },
                    created: at(15, 10, 5),
                    finished: at(15, 13, 17),
                    values: failed.detail.request?.values,
                    artifacts: Array.from({ length: 12 }, (_, index) => ({
                        role: "output",
                        path: `/data/shogi/teachers/gated-2026-12-d9/part-${String(index).padStart(3, "0")}.psv`,
                        complete: true,
                    })),
                    stdout: "done: 12 files\n",
                }),
            ],
        },
    },
    "form-merge": {
        view: {
            mode: "tool-form",
            toolId: "bundled:merge_psv",
            values: {
                input: `${TEACHER_DIR}/gated-2026-12.psv,${TEACHER_DIR}/gated-2026-12-shuffled.psv`,
                output: `${TEACHER_DIR}/gated-2026-12-merged.psv`,
            },
        },
        fake: { jobs: homeJobs, files },
    },
    "close-keep": { view: { mode: "tools" }, fake: { jobs: homeJobs } },
    "close-stops": {
        view: { mode: "tools" },
        fake: { jobs: homeJobs, keepsRunningAfterExit: false },
    },
    settings: {
        view: { mode: "tools" },
        fake: {
            jobs: homeJobs,
            settings: {
                external_tools_dir: "/opt/rshogi/target/release",
                prefer_external: ["tournament"],
                on_close: "ask",
            },
            externalTools: ["tournament", "gensfen"].map((name) => ({
                id: `external:${name}`,
                name,
                source: "external",
                available: name === "tournament",
                unavailable_reason: name === "tournament" ? null : "定義の形式が合いません",
                about: null,
                capabilities: descriptions[name].capabilities,
                rshogi_commit: "9d3bb9f2",
                features: ["nnue-arch"],
            })),
        },
        openSettings: true,
    },
};
