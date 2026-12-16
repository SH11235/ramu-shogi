import type { NnueMeta } from "@shogi/app-core";
import type {
    JobArtifact,
    JobDetail,
    JobProgress,
    ToolDescribe,
    ToolValues,
    ValidateReport,
} from "../api";
import {
    type FakeJob,
    type FakeToolsOptions,
    fakeRequest,
    fakeRunnerState,
    fakeStatus,
} from "../fakeClient";
import type { SavedEngineOptions } from "../matchModel";
import type { SelfplayAnalysis } from "../matchResult";
import fixtures from "./describeFixtures.json";

/** 見本の画面が「今」として扱う時刻。画像を撮り直しても同じ絵になるように固定する。 */
export const PREVIEW_NOW = new Date(2026, 11, 16, 13, 43, 0);

const descriptions = fixtures as unknown as Record<string, ToolDescribe>;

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
            request: fakeRequest({ job_id: seed.id, title: seed.title, values: seed.values ?? {} }),
            runner_state:
                seed.state === "launching"
                    ? null
                    : fakeRunnerState(
                          seed.state === "stopping" || seed.state === "finished"
                              ? seed.state
                              : "running",
                          null,
                          lastSeen,
                      ),
            status: fakeStatus({
                tool: seed.tool,
                state:
                    seed.state === "stopping" || seed.state === "finished" ? seed.state : "running",
                outcome: seed.outcome === "killed" ? null : (seed.outcome ?? null),
                error: seed.error ?? null,
                phase: seed.phase ?? null,
                progress: seed.progress ?? null,
                current: null,
                message: seed.message ?? null,
                metrics: seed.metrics ?? {},
                artifacts,
                resumable: seed.resumable ?? false,
                updated_at: lastSeen,
            }),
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

/** 段階 1 の見本の対局評価のジョブの集計 (数値は実物の出力ではない。実物で確かめる)。 */
const legacySummary = (
    done: [number, number, number],
    elo: [number, number],
    partial: boolean,
): FakeJob["matchSummary"] => ({
    analysis: {
        engines: [
            {
                id: "base-1536",
                games: done[0] + done[1] + done[2],
                wins: done[1],
                losses: done[0],
                draws: done[2],
            },
            {
                id: "new-1536",
                games: done[0] + done[1] + done[2],
                wins: done[0],
                losses: done[1],
                draws: done[2],
            },
        ],
        head_to_head: [
            {
                engine_a: "base-1536",
                engine_b: "new-1536",
                done: done[0] + done[1] + done[2],
                a_wins: done[1],
                b_wins: done[0],
                draws: done[2],
                elo_diff: -elo[0],
                elo_ci95: elo[1],
            },
        ],
        extra: { invalid: partial, input_issues: [], completed_games: done[0] + done[1] + done[2] },
    },
    partial,
    error: null,
});
completed.matchSummary = legacySummary([331, 327, 342], [1.4, 17.5], false);
stopped.matchSummary = legacySummary([34, 29, 23], [20.2, 66.0], true);

const homeJobs = [running, shuffling, validated, failed, interrupted, stopped, completed];
const allJobs = [...homeJobs, launching, stopping, killed, orphaned, unknown];

const files: FakeToolsOptions["files"] = {
    "/data/shogi/startpos/balanced-24ply.sfen": { bytes: 180_000, records: null },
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

function withEstimates(response: ValidateReport): ValidateReport {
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

function withWarning(response: ValidateReport): ValidateReport {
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
        | {
              mode: "tool-form";
              toolId: string;
              values: ToolValues;
              screen?: "generic";
              /** 続きからの元のジョブ。指定すると「続きから」の画面で開く。 */
              resume?: string;
          };
    fake: Omit<FakeToolsOptions, "now" | "descriptions">;
    /** Desktop が管理する評価関数。省くと `PREVIEW_NNUES`。 */
    nnues?: NnueMeta[];
    openSettings?: boolean;
}

const nnue = (id: string, displayName: string, extra: Partial<NnueMeta> = {}): NnueMeta => ({
    id,
    displayName,
    originalFileName: displayName,
    size: 120_000_000,
    contentHashSha256: id,
    source: "user-uploaded",
    createdAt: 0,
    verified: true,
    ...extra,
});

export const PREVIEW_NNUES: NnueMeta[] = [
    nnue("5f0c2a9e-new", "new-1536-sb600.nnue", {
        lastUsedAt: 3,
        fvScale: 16,
        layerStacks: { bucketMode: "progresskpabsq16", progressBuckets: 8 },
    }),
    nnue("8b1d77c4-base", "base-1536.nnue", {
        lastUsedAt: 2,
        fvScale: 16,
        layerStacks: { bucketMode: "progresskpabsq16", progressBuckets: 8 },
    }),
    nnue("c3a4e210-halfkp", "suisho5.nnue", { lastUsedAt: 1, fvScale: 24 }),
];

export const PREVIEW_ENGINE_OPTIONS: Record<string, SavedEngineOptions> = {
    "reg-suisho": {
        engineDir: "/opt/engines/suisho5",
        options: [
            { name: "EvalDir", value: "eval", isPath: true },
            { name: "BookFile", value: "no_book", isPath: false },
            { name: "Threads", value: 4, isPath: false },
        ],
    },
};

const nnuePath = (id: string) => `/app-data/nnue/${id}.nnue`;

const matchValues: ToolValues = {
    engines: ["engine:bundled", "engine:bundled"],
    engine_labels: ["new-1536-sb600", "base-1536"],
    engine_usi_options: [
        `0:EvalFile=${nnuePath("5f0c2a9e-new")}`,
        `1:EvalFile=${nnuePath("8b1d77c4-base")}`,
    ],
    games: "200",
    nodes: "1000000",
    concurrency: "8",
    startpos_file: "/data/shogi/startpos/balanced-24ply.sfen",
    out_dir: TOURNAMENT_DIR,
};

/**
 * 対局評価の集計の見本。形は analyze_selfplay の `--json` の型定義から写したが、
 * 数値は実物の出力ではない (実物で確かめる)。
 */
const analysis = (
    done: [number, number, number],
    elo: [number, number] | null,
    sprt?: SelfplayAnalysis["sprt"],
    invalid = false,
): SelfplayAnalysis => {
    const [wins, losses, draws] = done;
    const games = wins + losses + draws;
    return {
        engines: [
            { id: "base-1536", games, wins: losses, losses: wins, draws },
            { id: "new-1536-sb600", games, wins, losses, draws },
        ],
        head_to_head: [
            {
                engine_a: "base-1536",
                engine_b: "new-1536-sb600",
                done: games,
                a_wins: losses,
                b_wins: wins,
                draws,
                elo_diff: elo ? -elo[0] : null,
                elo_ci95: elo ? elo[1] : null,
            },
        ],
        extra: { invalid, input_issues: [], completed_games: games },
        sprt,
    };
};

const sprtOf = (
    llr: number,
    pairs: number,
    decision: string,
    nelo: [number, number],
    stopped?: { decision: string; pairs: number; llr: number },
): NonNullable<SelfplayAnalysis["sprt"]> => ({
    base: "base-1536",
    test: "new-1536-sb600",
    pairs,
    llr,
    lower: -2.94,
    upper: 2.94,
    decision,
    nelo: { value: nelo[0], ci95: nelo[1] },
    penta: { ll: 12, dl: 41, dd: 120, wl: 58, wd: 22, ww: 0 },
    stopped_at: stopped,
});

const matchJob = (
    id: string,
    seed: Partial<JobSeed>,
    summary: FakeJob["matchSummary"],
): FakeJob => ({
    ...job({
        id,
        title: "new-1536-sb600 対 base-1536 (12/16 13:02)",
        tool: "tournament",
        state: "running",
        created: at(16, 13, 2),
        values: matchValues,
        artifacts: [{ role: "game_records", path: TOURNAMENT_DIR, complete: false }],
        stdout: tournamentLog,
        ...seed,
    }),
    matchSummary: summary,
});

const sprtValues: ToolValues = {
    ...matchValues,
    sprt: true,
    sprt_test_label: "new-1536-sb600",
    sprt_base_label: "base-1536",
    games: "2000",
};

const matchJobs: FakeJob[] = [
    matchJob(
        "match-running",
        {
            progress: {
                completed: 120,
                total: 400,
                skipped: 0,
                unit: "games",
                rate: 0.05,
                eta_secs: 5580,
            },
            phase: { id: "play", label: "対局", index: 1, count: 1 },
        },
        {
            analysis: analysis([52, 41, 27], [32.1, 58.4], undefined, true),
            partial: true,
            error: null,
        },
    ),
    matchJob(
        "match-waiting",
        {
            progress: {
                completed: 0,
                total: 400,
                skipped: 0,
                unit: "games",
                rate: null,
                eta_secs: null,
            },
            phase: { id: "play", label: "対局", index: 1, count: 1 },
            stdout: "",
        },
        { analysis: null, partial: true, error: null },
    ),
    matchJob(
        "match-completed",
        {
            state: "finished",
            outcome: "completed",
            progress: {
                completed: 400,
                total: 400,
                skipped: 0,
                unit: "games",
                rate: null,
                eta_secs: null,
            },
            finished: at(16, 15, 20),
            artifacts: [{ role: "game_records", path: TOURNAMENT_DIR, complete: true }],
        },
        { analysis: analysis([171, 139, 90], [27.9, 31.2]), partial: false, error: null },
    ),
    matchJob(
        "match-sprt",
        {
            state: "finished",
            outcome: "completed",
            values: sprtValues,
            progress: {
                completed: 2044,
                total: 4000,
                skipped: 0,
                unit: "games",
                rate: null,
                eta_secs: null,
            },
            metrics: { sprt_llr: 2.89, sprt_llr_lower: -2.94, sprt_llr_upper: 2.94 },
            finished: at(16, 19, 41),
            artifacts: [{ role: "game_records", path: TOURNAMENT_DIR, complete: true }],
        },
        {
            analysis: analysis(
                [803, 668, 573],
                [23.0, 13.6],
                sprtOf(2.889, 1022, "running", [37.02, 15.06], {
                    decision: "accept_h1",
                    pairs: 1014,
                    llr: 2.95,
                }),
            ),
            partial: false,
            error: null,
        },
    ),
    matchJob(
        "match-stopped",
        {
            state: "finished",
            outcome: "stopped",
            values: sprtValues,
            progress: {
                completed: 86,
                total: 4000,
                skipped: 0,
                unit: "games",
                rate: 0.4,
                eta_secs: null,
            },
            finished: at(16, 13, 46),
        },
        {
            analysis: analysis(
                [36, 31, 19],
                [20.2, 66.0],
                sprtOf(0.21, 43, "invalid", [18.4, 61.0]),
                true,
            ),
            partial: true,
            error: null,
        },
    ),
];

const matchScene = (
    values: ToolValues,
    extra: Partial<PreviewScene> = {},
    fake: PreviewScene["fake"] = {},
): PreviewScene => ({
    view: { mode: "tool-form", toolId: "bundled:tournament", values },
    fake: {
        jobs: [completed],
        files: {
            "/data/shogi/startpos/balanced-24ply.sfen": { bytes: 180_000, records: null },
            "/data/shogi/runs/tournament/20261213-base-vs-base": { bytes: 0, records: null },
        },
        ...fake,
    },
    ...extra,
});

const matchResultScene = (jobId: string): PreviewScene => ({
    view: { mode: "tool-job", jobId },
    fake: { jobs: matchJobs },
});

const jobScene = (jobId: string): PreviewScene => ({
    view: { mode: "tool-job", jobId },
    fake: { jobs: allJobs, files },
});

export const PREVIEW_DESCRIPTIONS = descriptions;

const TEACHER_FILE = `${TEACHER_DIR}/gated-2026-12-d9.psv`;
const SHARD_DIR = "/data/shogi/teachers/gated-2026-12-shards";
const SHARDS = [0, 1, 2].map((index) => `${SHARD_DIR}/train_00${index}.bin`);

function withFreeSpace(response: ValidateReport, availableBytes: number): ValidateReport {
    return { ...response, free_space: [{ path: "/data", available_bytes: availableBytes }] };
}

function withInMemory(response: ValidateReport): ValidateReport {
    const plan = response.validation.plan;
    if (!plan || plan.inputs.length === 0) return response;
    return withFreeSpace(
        {
            ...response,
            validation: {
                ...response.validation,
                plan: { ...plan, estimated_memory_bytes: 48_160_000_000 },
            },
        },
        310_000_000_000,
    );
}

function withDedupWarning(response: ValidateReport): ValidateReport {
    return {
        ...withFreeSpace(response, 310_000_000_000),
        validation: {
            ...response.validation,
            warnings: [
                {
                    code: "memory",
                    args: ["input", "input_dir"],
                    message:
                        "重複判定の表は入力の局面数に比例して大きくなります (最大で約 19.3 GiB)",
                },
            ],
            plan: response.validation.plan && {
                ...response.validation.plan,
                estimated_memory_bytes: 20_700_000_000,
            },
        },
    };
}

const dataFiles: FakeToolsOptions["files"] = {
    ...files,
    [TEACHER_FILE]: { bytes: 48_160_000_000, records: 1_204_000_000 },
    ...Object.fromEntries(
        SHARDS.map((path) => [path, { bytes: 16_000_000_000, records: 400_000_000 }]),
    ),
    [SHARD_DIR]: { bytes: 48_000_000_000, records: 1_200_000_000 },
    [`${SHARD_DIR}/*.bin`]: { bytes: 48_000_000_000, records: 1_200_000_000 },
};

const dataScene = (
    tool: string,
    values: ToolValues,
    adjustValidation?: FakeToolsOptions["adjustValidation"],
): PreviewScene => ({
    view: { mode: "tool-form", toolId: `bundled:${tool}`, values },
    fake: { jobs: homeJobs, files: dataFiles, adjustValidation },
});

const rescoreValues: ToolValues = {
    input: [`${SHARD_DIR}/*.bin`],
    output_dir: `${SHARD_DIR}-rescored`,
    nnue: nnuePath("5f0c2a9e-new"),
};

const GENSFEN_OUT = "/data/shogi/teachers/gensfen/20261215-2140-gensfen-base-1536";

const gensfenValues: ToolValues = {
    eval_file: nnuePath("8b1d77c4-base"),
    games: "2000000",
    concurrency: "28",
    depth: "9",
    startpos_file: "/data/shogi/startpos/balanced-24ply.sfen",
    out_dir: GENSFEN_OUT,
};

const gensfenScene = (values: ToolValues): PreviewScene => ({
    view: { mode: "tool-form", toolId: "bundled:gensfen", values },
    fake: { jobs: homeJobs, files },
});

const gensfenResumeScene = (
    state: JobDetail["state"],
    outcome: JobDetail["outcome"],
    stderr: string,
): PreviewScene => ({
    view: {
        mode: "tool-form",
        toolId: "bundled:gensfen",
        values: { ...gensfenValues, resume: true },
        resume: "job-gensfen-previous",
    },
    fake: {
        files: { ...files, [GENSFEN_OUT]: { bytes: 0, records: null } },
        jobs: [
            job({
                id: "job-gensfen-previous",
                title: "教師局面の生成 (深さ 9・200 万局)",
                tool: "gensfen",
                state,
                outcome,
                resumable: true,
                progress: {
                    completed: 612_400,
                    total: 2_000_000,
                    skipped: 0,
                    unit: "games",
                    rate: null,
                    eta_secs: null,
                },
                created: at(15, 21, 40),
                finished: state === "finished" ? at(16, 2, 14) : undefined,
                lastSeen: at(16, 2, 14),
                values: gensfenValues,
                stderr,
            }),
        ],
    },
});

/** 強制停止で消えなかったプロセスが残ったジョブ。 */
function leftoverJob(id: string, state: JobDetail["state"]): FakeJob {
    const seeded = job({
        id,
        title: "持ち時間 10 秒での確認 (200 局)",
        tool: "tournament",
        state,
        outcome: state === "orphaned" ? "killed" : "failed",
        error: state === "orphaned" ? undefined : "ジョブの見張りが先に終わりました",
        progress: {
            completed: 86,
            total: 200,
            skipped: 0,
            unit: "games",
            rate: null,
            eta_secs: null,
        },
        created: at(16, 12, 10),
        finished: at(16, 12, 58),
        values: tournamentValues,
    });
    seeded.detail.result = {
        schema: 1,
        outcome: state === "orphaned" ? "killed" : "failed",
        exit_code: null,
        signal: 9,
        tool_outcome: null,
        error: seeded.detail.error,
        leftover_processes: [48211, 48219],
        artifacts: [],
        resumable: false,
        started_at: at(16, 12, 10),
        finished_at: at(16, 12, 58),
    };
    return seeded;
}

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
        view: { mode: "tool-form", toolId: "bundled:shuffle_psv", values: {}, screen: "generic" },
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
            screen: "generic",
        },
        fake: { jobs: homeJobs, files },
    },
    "form-warning": {
        view: {
            mode: "tool-form",
            toolId: "bundled:shuffle_psv",
            values: { ...shuffleBase, output: `${TEACHER_DIR}/gated-2026-12-mixed.psv` },
            screen: "generic",
        },
        fake: { jobs: homeJobs, files, adjustValidation: withWarning },
    },
    "form-overwrite": {
        view: {
            mode: "tool-form",
            toolId: "bundled:shuffle_psv",
            values: { ...shuffleBase, output: `${TEACHER_DIR}/gated-2026-12-shuffled.psv` },
            screen: "generic",
        },
        fake: { jobs: [completed], files, adjustValidation: withEstimates },
    },
    "match-default": matchScene({}),
    "match-no-nnue": matchScene({}, { nnues: [] }),
    "match-three": matchScene({
        engines: ["engine:bundled", "engine:bundled", "engine:reg-suisho"],
        engine_labels: ["new-1536-sb600", "base-1536", "Suisho5"],
        engine_usi_options: [
            `0:EvalFile=${nnuePath("5f0c2a9e-new")}`,
            `1:EvalFile=${nnuePath("8b1d77c4-base")}`,
        ],
        base_label: "base-1536",
        byoyomi: "1000",
        games: "100",
        concurrency: "8",
        startpos_file: "/data/shogi/startpos/balanced-24ply.sfen",
        out_dir: TOURNAMENT_DIR,
    }),
    "match-external": matchScene({
        engines: ["engine:bundled", "engine:reg-suisho"],
        engine_labels: ["new-1536-sb600", "Suisho5"],
        engine_usi_options: [`0:EvalFile=${nnuePath("5f0c2a9e-new")}`],
        btime: "60000",
        binc: "1000",
        out_dir: TOURNAMENT_DIR,
    }),
    "match-sprt": matchScene(sprtValues),
    "match-error": matchScene({
        ...matchValues,
        startpos_file: "/data/shogi/startpos/missing.sfen",
    }),
    "match-unsupported": matchScene({ ...matchValues, engine_nodes: ["0:500000"] }),
    "job-match-running": matchResultScene("match-running"),
    "job-match-waiting": matchResultScene("match-waiting"),
    "job-match-completed": matchResultScene("match-completed"),
    "job-match-sprt": matchResultScene("match-sprt"),
    "job-match-stopped": matchResultScene("match-stopped"),
    "form-tournament": {
        view: {
            mode: "tool-form",
            toolId: "bundled:tournament",
            values: tournamentValues,
            screen: "generic",
        },
        fake: { jobs: homeJobs, files },
    },
    "form-gensfen": {
        view: { mode: "tool-form", toolId: "bundled:gensfen", values: {}, screen: "generic" },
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
            screen: "generic",
        },
        fake: { jobs: homeJobs, files },
    },
    "data-empty": dataScene("shuffle_psv", {}),
    "data-input": dataScene("shuffle_psv", { input: TEACHER_FILE }, withInMemory),
    "data-warning": dataScene(
        "shuffle_psv",
        { input: TEACHER_FILE, chunk_size: "50000000" },
        withWarning,
    ),
    "data-overwrite": dataScene(
        "shuffle_psv",
        { input: TEACHER_FILE, output: `${TEACHER_DIR}/gated-2026-12-shuffled.psv` },
        withEstimates,
    ),
    "data-space": dataScene(
        "shuffle_psv",
        { input: TEACHER_FILE, chunk_size: "50000000" },
        (response) => withFreeSpace(withEstimates(response), 61_000_000_000),
    ),
    "data-multi": dataScene("merge_psv", { input: SHARDS.join(",") }, (response) =>
        withFreeSpace(response, 310_000_000_000),
    ),
    "data-dir": dataScene(
        "psv_dedup",
        { input_dir: SHARD_DIR, pattern: "train_*.bin" },
        withDedupWarning,
    ),
    "data-split": dataScene("split_psv", { input: TEACHER_FILE, records_per_file: "100000000" }),
    "data-validate": dataScene("validate_psv", { data: TEACHER_FILE }),
    "data-filter": dataScene("filter_teacher_data", {
        input: TEACHER_FILE,
        score_abs_max: "30000",
        ply_min: "9",
    }),
    "data-profile": dataScene("psv_profile", { inputs: [TEACHER_FILE], games: true }),
    "data-preprocess": dataScene("preprocess_psv", {
        input: TEACHER_FILE,
        nnue: nnuePath("5f0c2a9e-new"),
        rescore: true,
    }),
    "data-rescore-static": dataScene("rescore_psv", rescoreValues),
    "data-rescore-qsearch": dataScene("rescore_psv", { ...rescoreValues, use_qsearch: true }),
    "data-rescore-depth": dataScene("rescore_psv", { ...rescoreValues, search_depth: "9" }),
    "data-rescore-engine": dataScene("rescore_psv", {
        input: [`${SHARD_DIR}/*.bin`],
        output_dir: `${SHARD_DIR}-rescored`,
        engine: "engine:reg-suisho",
        engine_nodes: "100000",
    }),
    "data-rescore-empty": dataScene("rescore_psv", {}),
    "job-data-completed": {
        view: { mode: "tool-job", jobId: "job-data-completed" },
        fake: {
            jobs: [
                job({
                    id: "job-data-completed",
                    title: "gated-2026-12 のシャッフル",
                    tool: "shuffle_psv",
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
                    created: at(16, 11, 2),
                    finished: at(16, 11, 49),
                    values: {
                        input: TEACHER_FILE,
                        output: `${TEACHER_DIR}/gated-2026-12-shuffled.psv`,
                    },
                    artifacts: [
                        {
                            role: "output",
                            path: `${TEACHER_DIR}/gated-2026-12-shuffled.psv`,
                            complete: true,
                        },
                    ],
                    stdout: "shuffled 1,204,000,000 records\n",
                }),
            ],
        },
    },
    "gensfen-empty": gensfenScene({}),
    "gensfen-default": gensfenScene(gensfenValues),
    "gensfen-external": gensfenScene({
        native: false,
        engine_path: "engine:reg-suisho",
        games: "2000000",
        concurrency: "28",
        depth: "9",
        out_dir: "/data/shogi/teachers/gensfen/20261216-1343-gensfen-Suisho5",
    }),
    "gensfen-error": gensfenScene({
        ...gensfenValues,
        startpos_file: "/data/shogi/startpos/missing.sfen",
    }),
    "gensfen-resume": gensfenResumeScene(interrupted.detail.state, null, ""),
    "gensfen-resume-stopped": gensfenResumeScene("finished", "stopped", ""),
    "gensfen-resume-lock": gensfenResumeScene(
        "finished",
        "failed",
        'Error: out-dir is locked by another gensfen process: /data/shogi/teachers/gensfen/20261215-2140-gensfen-base-1536\n  lock: {"pid":48211}\n',
    ),
    "job-leftover": {
        view: { mode: "tool-job", jobId: "job-leftover" },
        fake: { jobs: [leftoverJob("job-leftover", "finished")] },
    },
    "job-orphaned-result": {
        view: { mode: "tool-job", jobId: "job-orphaned-result" },
        fake: { jobs: [leftoverJob("job-orphaned-result", "orphaned")] },
    },
    "job-gensfen-locked": {
        view: { mode: "tool-job", jobId: "job-gensfen-previous" },
        fake: gensfenResumeScene(
            "finished",
            "failed",
            "Error: out-dir is locked by another gensfen process: /data/shogi/teachers/gensfen\n",
        ).fake,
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
