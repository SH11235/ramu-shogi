import type { NnueMeta } from "@shogi/app-core";
import type {
    JobArtifact,
    JobDetail,
    JobProgress,
    ToolDescribe,
    ToolValues,
    ValidateReport,
    ValidationPlan,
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
    current?: string;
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
    /** 起動のときに確かめた実行の計画 (出力の種類を、完了の画面の「次に使う」が読む)。 */
    plan?: ValidationPlan;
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
            current: seed.current ?? null,
            created_at: seed.created,
            started_at: seed.state === "launching" ? null : seed.created,
            finished_at: seed.finished ?? null,
            seen: seed.seen ?? true,
            resumable: seed.resumable ?? false,
            request: fakeRequest({
                job_id: seed.id,
                title: seed.title,
                values: seed.values ?? {},
                plan: seed.plan ?? null,
            }),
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
                current: seed.current ?? null,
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

const BYOYOMI_DIR = "/data/shogi/runs/tournament/20261214-byoyomi-10s";
const COMPLETED_DIR = "/data/shogi/runs/tournament/20261213-new-vs-base-1m-nodes";
const { nodes: _nodes, ...tournamentBase } = tournamentValues;
/** 秒読み 10 秒・先後 100 局ずつ (合計 200 局) の対局評価。 */
const byoyomiValues: ToolValues = {
    ...tournamentBase,
    games: "100",
    byoyomi: "10000",
    out_dir: BYOYOMI_DIR,
};

const tournamentLog = `[13:38:44] game 115 new-1536 (先手) vs base-1536: 後手勝ち 162 手
[13:39:20] game 116 base-1536 (先手) vs new-1536: 後手勝ち 127 手
[13:40:15] game 117 base-1536 (先手) vs new-1536: 先手勝ち 139 手
[13:41:07] game 118 new-1536 (先手) vs base-1536: 先手勝ち 131 手
[13:41:52] game 119 base-1536 (先手) vs new-1536: 後手勝ち 148 手
[13:42:30] game 120 new-1536 (先手) vs base-1536: 千日手 96 手
[13:42:30] 120 games  new-1536 vs base-1536: W 52  L 41  D 27
[13:42:31] game 121 started (base-1536 先手)
[13:42:31] game 122 started (new-1536 先手)
`;

/** 対局評価の標準出力の末尾。途中経過の行の局数と勝敗は、進みの面・結果の表と同じ数にする。 */
const matchLog = (played: number, tally: string): string =>
    `[13:41:07] game ${played - 2} finished: 131 手
[13:41:52] game ${played - 1} finished: 148 手
[13:42:30] game ${played} finished: 千日手 96 手
[13:42:30] ${played} games  ${tally}
[13:42:31] game ${played + 1} started
[13:42:31] game ${played + 2} started
`;

/** 実行中の対局評価が状態ファイルに載せる、組ごとの勝敗 (実物と同じ鍵)。 */
const pairMetrics = (
    pairs: Record<string, [wins: number, losses: number, draws: number]>,
): Record<string, number> =>
    Object.fromEntries(
        Object.entries(pairs).flatMap(([pair, [wins, losses, draws]]) => [
            [`pair.${pair}.wins`, wins],
            [`pair.${pair}.losses`, losses],
            [`pair.${pair}.draws`, draws],
            [`pair.${pair}.games`, wins + losses + draws],
        ]),
    );
const PAIR_52_41_27 = pairMetrics({ "0-1": [52, 41, 27] });

const running = job({
    id: "job-running",
    title: "新しい評価関数と基準の比較 (1 手 100 万ノード・400 局)",
    tool: "tournament",
    state: "running",
    progress: { completed: 120, total: 400, skipped: 0, unit: "games", rate: 0.05, eta_secs: 5580 },
    phase: { id: "play", label: "対局", index: 1, count: 1 },
    metrics: PAIR_52_41_27,
    created: at(16, 13, 2),
    values: tournamentValues,
    artifacts: [{ role: "game_records", path: TOURNAMENT_DIR, complete: false }],
    stdout: tournamentLog,
    stderr: "",
});

const shuffling = job({
    id: "job-shuffle",
    title: "gated-2026-12 のシャッフル",
    tool: "shuffle_psv",
    state: "running",
    progress: { completed: 9, total: 25, skipped: 0, unit: "chunks", rate: 0.022, eta_secs: 725 },
    phase: { id: "write", label: "Pass 2: シャッフルと書き出し", index: 2, count: 2 },
    created: at(16, 13, 31),
    values: {
        input: `${TEACHER_DIR}/gated-2026-12.psv`,
        output: `${TEACHER_DIR}/gated-2026-12-shuffled.psv`,
        chunk_size: "50000000",
    },
    artifacts: [
        { role: "output", path: `${TEACHER_DIR}/gated-2026-12-shuffled.psv`, complete: false },
    ],
    stdout: "Pass 1/2 done: 25 chunks\nPass 2/2: chunk 9/25\n",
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
    metrics: { invalid_records: 0 },
    values: { data: `${TEACHER_DIR}/gated-2026-12.psv`, threads: "28" },
    stdout: "checked 1,204,000,000 records\ninvalid: 0\n",
});

const failed = job({
    id: "job-failed",
    title: "水匠5 深さ 9 での付け直し",
    tool: "rescore_psv",
    state: "finished",
    outcome: "failed",
    error: "Failed to write output: No space left on device (os error 28)",
    progress: {
        completed: 212_000_000,
        total: 1_200_000_000,
        skipped: 0,
        unit: "records",
        rate: 41_000,
        eta_secs: null,
    },
    created: at(16, 3, 48),
    finished: at(16, 5, 14),
    seen: false,
    phase: { id: "rescore", label: "再評価", index: 1, count: 1 },
    metrics: { files_total: 3, files_finished: 0 },
    current: "train_000.bin",
    values: {
        input: ["/data/shogi/teachers/gated-2026-12-shards/*.bin"],
        output_dir: "/data/shogi/teachers/gated-2026-12-rescored-d9-suisho5",
        nnue: "/app-data/nnue/c3a4e210-halfkp.nnue",
        search_depth: "9",
        threads: "28",
    },
    artifacts: [
        {
            role: "output",
            path: "/data/shogi/teachers/gated-2026-12-rescored-d9-suisho5",
            complete: false,
        },
    ],
    stdout: "[05:13:58] 211,900,000 records  41,022 rec/s\n",
    stderr: "[05:14:02] Error: No space left on device (os error 28)\n[05:14:02] failed to write train_000.bin\n",
});

const interrupted = job({
    id: "job-interrupted",
    title: "教師局面の生成 (深さ 9・200 万局)",
    tool: "gensfen",
    state: "interrupted",
    progress: {
        completed: 612_400,
        total: 2_000_000,
        skipped: 0,
        unit: "games",
        rate: 37.2,
        eta_secs: null,
    },
    created: at(15, 21, 40),
    lastSeen: at(16, 2, 14),
    resumable: true,
    values: {
        eval_file: "/app-data/nnue/8b1d77c4-base.nnue",
        games: "2000000",
        depth: "9",
        concurrency: "28",
        out_dir: "/data/shogi/teachers/gensfen/20261215-2140-gensfen-base-1536",
    },
    artifacts: [
        {
            role: "output",
            path: "/data/shogi/teachers/gensfen/20261215-2140-gensfen-base-1536",
            complete: false,
        },
    ],
    stdout: `[02:13:11] file 060 closed: 1,000,000 positions
[02:13:12] file 061 opened
[02:13:58] 611,800 games  37.2 games/s
[02:14:14] 612,400 games  37.2 games/s
`,
});

const stopped = job({
    id: "job-stopped",
    title: "秒読み 10 秒での確認 (200 局)",
    tool: "tournament",
    state: "finished",
    outcome: "stopped",
    progress: { completed: 86, total: 200, skipped: 0, unit: "games", rate: 0.04, eta_secs: null },
    created: at(14, 20, 10),
    finished: at(14, 20, 46),
    values: byoyomiValues,
    artifacts: [
        {
            role: "game_records",
            path: BYOYOMI_DIR,
            complete: false,
        },
    ],
    stdout: "[20:46:02] stop requested\n[20:46:40] stopped at 86 games\n",
});

const completed = job({
    id: "job-completed",
    title: "new-1536 と base-1536 の比較 (1 手 100 万ノード・1000 局)",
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
    values: { ...tournamentValues, games: "500", out_dir: COMPLETED_DIR },
    artifacts: [{ role: "game_records", path: COMPLETED_DIR, complete: true }],
    stdout: "[13:17:20] 1000 games  new-1536 vs base-1536: W 331  L 327  D 342\n",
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
        metrics: PAIR_52_41_27,
        created: at(16, 13, 2),
        values: tournamentValues,
        artifacts: running.detail.artifacts,
        stdout: `${tournamentLog}[13:42:50] stop requested\n`,
    },
});

const killed = job({
    id: "job-killed",
    title: "gated-2026-12 の分割 (1 億局面ごと)",
    tool: "split_psv",
    state: "finished",
    outcome: "killed",
    progress: {
        completed: 648_000_000,
        total: 1_204_000_000,
        skipped: 0,
        unit: "records",
        rate: 1_800_000,
        eta_secs: null,
    },
    phase: { id: "split", label: "分割", index: 1, count: 1 },
    created: at(12, 18, 30),
    finished: at(12, 18, 36),
    values: {
        input: `${TEACHER_DIR}/gated-2026-12-shuffled.psv`,
        output_prefix: `${TEACHER_DIR}/split/train`,
        records_per_file: "100000000",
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
        completed: 12_400,
        total: 50_000,
        skipped: 0,
        unit: "games",
        rate: null,
        eta_secs: null,
    },
    phase: { id: "generate", label: "対局", index: 1, count: 1 },
    created: at(16, 11, 20),
    lastSeen: at(16, 12, 51),
    values: {
        eval_file: "/app-data/nnue/8b1d77c4-base.nnue",
        nodes: "5000",
        out_dir: "/data/shogi/teachers/gensfen-n5000-trial/",
    },
    artifacts: [
        { role: "output", path: "/data/shogi/teachers/gensfen-n5000-trial/", complete: false },
    ],
    stdout: "[12:51:02] 12,400 games  34.1 games/s\n",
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

/** 実物のシャッフルが、全部をメモリに載せるときに出す注意。 */
function withWarning(response: ValidateReport): ValidateReport {
    const base = withInMemory(response);
    return {
        ...base,
        validation: {
            ...base.validation,
            warnings: [
                {
                    code: "memory",
                    args: ["chunk_size"],
                    message:
                        "入力 48.2 GB を全部メモリに載せます。--chunk-size でチャンク方式にできます",
                },
                {
                    code: "trailing_bytes",
                    args: ["input"],
                    message:
                        "入力の大きさ (48160000013 バイト) がレコード長 40 の倍数ではありません。末尾の端数は捨てます",
                },
            ],
        },
    };
}

/** 画面が知らない種類の注意 (ツールの新しい版が足したもの)。 */
function withUnknownWarning(response: ValidateReport): ValidateReport {
    const base = withEstimates(response);
    return {
        ...base,
        validation: {
            ...base.validation,
            warnings: [
                {
                    code: "same_disk",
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

/** ツールが「実行してから確かめる」と知らせる項目を足す。 */
const withDeferred =
    (...codes: string[]) =>
    (response: ValidateReport): ValidateReport => ({
        ...response,
        validation: {
            ...response.validation,
            deferred_checks: codes.map((code) => ({ code, message: code })),
        },
        free_space:
            response.free_space.length > 0
                ? response.free_space
                : [{ path: "/data", available_bytes: 310_000_000_000 }],
    });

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
              /** 続きからで、元のジョブが残した印を外す見込みか。 */
              unlocks?: boolean;
              /** 「もう一度実行」の元のジョブ。 */
              parent?: string;
          };
    fake: Omit<FakeToolsOptions, "now" | "descriptions">;
    /** 同梱の 12 ツールに足す引数定義 (外部の置き場のツール)。 */
    descriptions?: Record<string, ToolDescribe>;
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

type Wld = [wins: number, losses: number, draws: number];

/**
 * 2 者の対局評価の集計の見本。形は analyze_selfplay の `--json` の型定義から写したが、
 * 数値は実物の出力ではない (実物で確かめる)。`done` は試す側 (`test`) から見た勝ち・負け・引き分け。
 */
const analysis = (
    done: Wld,
    elo: [number, number] | null,
    sprt?: SelfplayAnalysis["sprt"],
    invalid = false,
    labels: [base: string, test: string] = ["base-1536", "new-1536-sb600"],
): SelfplayAnalysis => {
    const [wins, losses, draws] = done;
    const games = wins + losses + draws;
    const [base, test] = labels;
    return {
        engines: [
            { id: base, games, wins: losses, losses: wins, draws },
            { id: test, games, wins, losses, draws },
        ],
        head_to_head: [
            {
                engine_a: base,
                engine_b: test,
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

/** 3 者の総当たりの集計。組は呼び名の辞書順で、数は左の側から見たもの。 */
const threeWayAnalysis: SelfplayAnalysis = {
    engines: [
        { id: "Suisho5", games: 400, wins: 121, losses: 187, draws: 92 },
        { id: "base-1536", games: 400, wins: 148, losses: 153, draws: 99 },
        { id: "new-1536-sb600", games: 400, wins: 185, losses: 114, draws: 101 },
    ],
    head_to_head: [
        {
            engine_a: "Suisho5",
            engine_b: "base-1536",
            done: 200,
            a_wins: 68,
            b_wins: 87,
            draws: 45,
            elo_diff: -33.1,
            elo_ci95: 42.8,
        },
        {
            engine_a: "Suisho5",
            engine_b: "new-1536-sb600",
            done: 200,
            a_wins: 53,
            b_wins: 100,
            draws: 47,
            elo_diff: -83.2,
            elo_ci95: 43.9,
        },
        {
            engine_a: "base-1536",
            engine_b: "new-1536-sb600",
            done: 200,
            a_wins: 61,
            b_wins: 85,
            draws: 54,
            elo_diff: -41.9,
            elo_ci95: 41.6,
        },
    ],
    extra: { invalid: false, input_issues: [], completed_games: 600 },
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
    // 5 通りの組の結果の数。合計は組の数。
    penta: {
        ll: Math.round(pairs * 0.06),
        dl: Math.round(pairs * 0.16),
        dd:
            pairs -
            Math.round(pairs * 0.06) -
            Math.round(pairs * 0.16) * 2 -
            Math.round(pairs * 0.25) -
            Math.round(pairs * 0.1),
        wl: Math.round(pairs * 0.16),
        wd: Math.round(pairs * 0.25),
        ww: Math.round(pairs * 0.1),
    },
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

const threeWayValues: ToolValues = {
    engines: ["engine:bundled", "engine:bundled", "engine:reg-suisho"],
    engine_labels: ["new-1536-sb600", "base-1536", "Suisho5"],
    engine_usi_options: [
        `0:EvalFile=${nnuePath("5f0c2a9e-new")}`,
        `1:EvalFile=${nnuePath("8b1d77c4-base")}`,
    ],
    byoyomi: "1000",
    games: "100",
    concurrency: "8",
    startpos_file: "/data/shogi/startpos/balanced-24ply.sfen",
    out_dir: TOURNAMENT_DIR,
};

const LONG_LABELS: [string, string] = [
    "best-1536-ranger-onecycle-600sb-2026-12-12",
    "new-1536-threat-i8-skip-in-check-entering-king-0.5pct-sb200",
];
const LONG_TITLE =
    "新しい評価関数 (1536 Threat・200 スーパーバッチ・入玉の行 0.5%) と今のベストの比較、1 手 100 万ノード・互角局面集 24 手";

const games = (completed: number, total: number, rate: number | null = null): JobProgress => ({
    completed,
    total,
    skipped: 0,
    unit: "games",
    rate,
    eta_secs: null,
});
const PLAY = { id: "play", label: "対局", index: 1, count: 1 };
const done = (seed: Partial<JobSeed>): Partial<JobSeed> => ({
    state: "finished",
    outcome: "completed",
    stdout: `[${seed.finished ? new Date(seed.finished).toTimeString().slice(0, 8) : "13:42:30"}] ${seed.progress?.completed ?? 0} games done\n`,
    artifacts: [{ role: "game_records", path: TOURNAMENT_DIR, complete: true }],
    ...seed,
});
const SPRT_BOUNDS = { sprt_llr_lower: -2.94, sprt_llr_upper: 2.94 };

const matchJobs: FakeJob[] = [
    matchJob(
        "match-running",
        {
            progress: { ...games(120, 400, 0.05), eta_secs: 5580 },
            phase: PLAY,
            metrics: PAIR_52_41_27,
        },
        { analysis: null, partial: true, error: null },
    ),
    matchJob(
        "match-running-three",
        {
            title: "3 者の総当たり (秒読み 1 秒)",
            values: threeWayValues,
            progress: { ...games(276, 600, 0.11), eta_secs: 2940 },
            stdout: matchLog(276, "3 pairs: 96 / 92 / 88 games"),
            phase: PLAY,
            metrics: pairMetrics({ "0-1": [44, 31, 21], "0-2": [41, 30, 21], "1-2": [43, 25, 20] }),
        },
        { analysis: null, partial: true, error: null },
    ),
    matchJob(
        "match-running-sprt",
        {
            values: sprtValues,
            progress: { ...games(640, 4000, 0.26), eta_secs: 12_920 },
            stdout: matchLog(640, "new-1536-sb600 vs base-1536: W 248  L 214  D 178  LLR 1.12"),
            phase: PLAY,
            metrics: {
                ...pairMetrics({ "0-1": [248, 214, 178] }),
                sprt_llr: 1.12,
                ...SPRT_BOUNDS,
            },
        },
        { analysis: null, partial: true, error: null },
    ),
    matchJob(
        "match-waiting",
        {
            progress: games(0, 400),
            phase: PLAY,
            metrics: pairMetrics({ "0-1": [0, 0, 0] }),
            stdout: "",
        },
        { analysis: null, partial: true, error: null },
    ),
    matchJob(
        "match-completed",
        done({
            progress: games(400, 400),
            finished: at(16, 15, 20),
            stdout: "[15:20:02] 400 games  new-1536-sb600 vs base-1536: W 171  L 139  D 90\n",
        }),
        {
            analysis: analysis([171, 139, 90], [27.9, 31.2]),
            partial: false,
            error: null,
        },
    ),
    matchJob(
        "match-completed-clear",
        done({
            title: "new-1536-sb600 対 base-1536 (12/15 09:10)",
            progress: games(2000, 2000),
            created: at(15, 9, 10),
            finished: at(15, 15, 2),
            values: { ...matchValues, games: "1000" },
        }),
        { analysis: analysis([812, 655, 533], [27.3, 13.1]), partial: false, error: null },
    ),
    matchJob(
        "match-three",
        done({
            title: "3 者の総当たり (秒読み 1 秒)",
            values: threeWayValues,
            progress: games(600, 600),
            finished: at(16, 14, 31),
        }),
        { analysis: threeWayAnalysis, partial: false, error: null },
    ),
    matchJob(
        "match-sprt",
        done({
            values: sprtValues,
            progress: games(2044, 4000),
            metrics: { ...pairMetrics({ "0-1": [803, 668, 573] }), sprt_llr: 2.95, ...SPRT_BOUNDS },
            finished: at(16, 19, 41),
        }),
        {
            analysis: analysis(
                [803, 668, 573],
                [23.0, 13.6],
                sprtOf(2.95, 1022, "accept_h1", [37.02, 15.06], {
                    decision: "accept_h1",
                    pairs: 1022,
                    llr: 2.95,
                }),
            ),
            partial: false,
            error: null,
        },
    ),
    matchJob(
        "match-sprt-h0",
        done({
            values: sprtValues,
            progress: games(1512, 4000),
            metrics: {
                ...pairMetrics({ "0-1": [498, 520, 494] }),
                sprt_llr: -2.97,
                ...SPRT_BOUNDS,
            },
            finished: at(16, 17, 52),
        }),
        {
            analysis: analysis(
                [498, 520, 494],
                [-5.1, 14.9],
                sprtOf(-2.97, 756, "accept_h0", [-7.2, 16.3], {
                    decision: "accept_h0",
                    pairs: 756,
                    llr: -2.97,
                }),
            ),
            partial: false,
            error: null,
        },
    ),
    matchJob(
        "match-sprt-undecided",
        done({
            values: sprtValues,
            progress: games(4000, 4000),
            metrics: {
                ...pairMetrics({ "0-1": [1402, 1361, 1237] }),
                sprt_llr: 1.31,
                ...SPRT_BOUNDS,
            },
            finished: at(17, 1, 9),
        }),
        {
            analysis: analysis(
                [1402, 1361, 1237],
                [3.6, 9.1],
                sprtOf(1.31, 2000, "running", [5.4, 10.2]),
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
            progress: games(86, 4000, 0.033),
            stdout: "[13:45:22] stop requested\n[13:46:01] stopped at 86 games\n",
            metrics: { ...pairMetrics({ "0-1": [36, 31, 19] }), sprt_llr: 0.21, ...SPRT_BOUNDS },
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
    matchJob(
        "match-long",
        done({
            title: LONG_TITLE,
            values: { ...matchValues, engine_labels: [LONG_LABELS[1], LONG_LABELS[0]] },
            progress: games(400, 400),
            finished: at(16, 15, 20),
        }),
        {
            analysis: analysis([171, 139, 90], [27.9, 31.2], undefined, false, LONG_LABELS),
            partial: false,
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
            [COMPLETED_DIR]: { bytes: 0, records: null },
        },
        adjustValidation: withDeferred("engine_startup", "nnue_format", "output_lock"),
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
                        "重複判定の表は入力の局面数に比例して大きくなります (最大で約 18311 MiB)",
                },
            ],
            plan: response.validation.plan && {
                ...response.validation.plan,
                estimated_memory_bytes: 19_200_000_000,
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
    nnue: nnuePath("5f0c2a9e-new"),
};
const RESCORED_D9 = `${SHARD_DIR}-rescored-d9-new-1536-sb600`;
const rescoreD9Values: ToolValues = {
    ...rescoreValues,
    search_depth: "9",
    output_dir: RESCORED_D9,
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
    fake: { jobs: homeJobs, files, adjustValidation: withDeferred("nnue_format", "output_lock") },
});
// 出力先を自分で入れていない設定 (前の生成と同じ置き場の中に、今の時刻の名前を提案する)。
const { out_dir: _gensfenOut, ...gensfenNewValues } = gensfenValues;

const LOCKED_TEXT = `out-dir is locked by another gensfen process: ${GENSFEN_OUT}/.gensfen.lock`;

const gensfenPrevious = (
    state: JobDetail["state"],
    outcome: JobDetail["outcome"],
    extra: Partial<JobSeed> = {},
): FakeJob =>
    job({
        id: "job-gensfen-previous",
        title: "教師局面の生成 (深さ 9・200 万局)",
        tool: "gensfen",
        state,
        outcome,
        resumable: true,
        progress: games(612_400, 2_000_000),
        created: at(15, 21, 40),
        finished: state === "finished" ? at(16, 2, 14) : undefined,
        lastSeen: at(16, 2, 14),
        values: gensfenValues,
        artifacts: [
            { role: "output", path: `${GENSFEN_OUT}/training.psv`, complete: false },
            { role: "game_records", path: `${GENSFEN_OUT}/games.jsonl`, complete: false },
        ],
        stdout: "[02:13:58] 611,800 games  37.2 games/s\n[02:14:14] 612,400 games  37.2 games/s\n",
        ...extra,
    });

const gensfenResumeScene = (
    state: JobDetail["state"],
    outcome: JobDetail["outcome"],
    unlocks: boolean,
    adjustValidation?: FakeToolsOptions["adjustValidation"],
): PreviewScene => ({
    view: {
        mode: "tool-form",
        toolId: "bundled:gensfen",
        values: { ...gensfenValues, resume: true },
        resume: "job-gensfen-previous",
        unlocks,
    },
    fake: {
        files: { ...files, [GENSFEN_OUT]: { bytes: 0, records: null } },
        jobs: [gensfenPrevious(state, outcome)],
        adjustValidation: adjustValidation ?? withDeferred("resume_fingerprint", "output_lock"),
    },
});

/** 検証が、出力先に残った前の実行の印で断った場面。 */
function withLockRefusal(response: ValidateReport): ValidateReport {
    return {
        ...response,
        validation: {
            ...response.validation,
            ok: false,
            errors: [{ code: "output_conflict", args: ["out_dir"], message: LOCKED_TEXT }],
        },
    };
}

/** 強制停止で消えなかったプロセスが残ったジョブ。 */
function leftoverJob(id: string, state: JobDetail["state"]): FakeJob {
    const artifacts: JobArtifact[] = [{ role: "game_records", path: BYOYOMI_DIR, complete: false }];
    const seeded = job({
        id,
        title: "秒読み 10 秒での確認 (200 局)",
        tool: "tournament",
        state,
        outcome: state === "orphaned" ? "killed" : "failed",
        error: state === "orphaned" ? undefined : "The tool did not exit after the forced stop",
        progress: games(86, 200),
        metrics: pairMetrics({ "0-1": [34, 29, 23] }),
        created: at(16, 12, 10),
        finished: at(16, 12, 58),
        values: byoyomiValues,
        artifacts,
        stdout: "[12:57:12] 86 games  new-1536 vs base-1536: W 34  L 29  D 23\n",
    });
    seeded.matchSummary = legacySummary([34, 29, 23], [20.2, 66.0], true);
    seeded.detail.result = {
        schema: 1,
        outcome: state === "orphaned" ? "killed" : "failed",
        exit_code: null,
        signal: 9,
        tool_outcome: null,
        error: seeded.detail.error,
        leftover_processes: [48211, 48219],
        artifacts,
        resumable: false,
        started_at: at(16, 12, 10),
        finished_at: at(16, 12, 58),
    };
    return seeded;
}

const records = (
    completed: number,
    total: number,
    rate: number | null = null,
    etaSecs: number | null = null,
): JobProgress => ({ completed, total, skipped: 0, unit: "records", rate, eta_secs: etaSecs });

const RESCORE_PHASE = { id: "rescore", label: "再評価", index: 1, count: 1 };

/** 教師データの加工と生成の、実行中と完了のジョブ (段・数・成果物は実物のツールが出す形)。 */
const dataJobs: FakeJob[] = [
    job({
        id: "job-rescore-running",
        title: "gated-2026-12-shards の付け直し (深さ 9)",
        tool: "rescore_psv",
        state: "running",
        progress: records(452_000_000, 1_200_000_000, 41_000, 18_240),
        phase: RESCORE_PHASE,
        current: "train_001.bin",
        metrics: { files_total: 3, files_finished: 1 },
        resumable: true,
        created: at(16, 10, 39),
        values: rescoreD9Values,
        artifacts: [{ role: "output", path: RESCORED_D9, complete: false }],
        stdout: "[13:42:58] train_001.bin  52,000,000 / 400,000,000  41,022 rec/s\n",
    }),
    job({
        id: "job-rescore-stopped",
        title: "gated-2026-12-shards の付け直し (深さ 9)",
        tool: "rescore_psv",
        state: "finished",
        outcome: "stopped",
        progress: records(452_000_000, 1_200_000_000, 41_000),
        metrics: { files_total: 3, files_finished: 1 },
        resumable: true,
        created: at(16, 7, 39),
        finished: at(16, 10, 43),
        values: rescoreD9Values,
        artifacts: [{ role: "output", path: RESCORED_D9, complete: false }],
        stdout: "[10:43:02] Interrupted\n",
    }),
    job({
        id: "job-rescore-completed",
        title: "gated-2026-12-shards の付け直し (深さ 9)",
        tool: "rescore_psv",
        state: "finished",
        outcome: "completed",
        progress: records(1_200_000_000, 1_200_000_000, 41_300),
        metrics: { files_total: 3, files_finished: 3 },
        created: at(15, 22, 4),
        finished: at(16, 6, 8),
        values: rescoreD9Values,
        plan: {
            inputs: [],
            inputs_truncated: false,
            outputs: [{ path: RESCORED_D9, kind: "dir", exists: false, on_existing: "skip" }],
            temp_dirs: [],
            estimated_memory_bytes: null,
            estimated_output_bytes: null,
            estimated_temp_bytes: null,
        },
        artifacts: [{ role: "output", path: RESCORED_D9, complete: true }],
        stdout: "[06:08:11] done: 3 files, 1,200,000,000 records\n",
    }),
    job({
        id: "job-gensfen-running",
        title: "教師局面の生成 (深さ 9・200 万局)",
        tool: "gensfen",
        state: "running",
        progress: { ...games(612_400, 2_000_000, 37.2), eta_secs: 37_300 },
        phase: { id: "generate", label: "対局", index: 1, count: 1 },
        resumable: true,
        created: at(16, 9, 9),
        values: gensfenValues,
        artifacts: [
            { role: "output", path: `${GENSFEN_OUT}/training.psv`, complete: false },
            { role: "game_records", path: `${GENSFEN_OUT}/games.jsonl`, complete: false },
        ],
        stdout: "[13:42:58] 612,400 games  37.2 games/s\n",
    }),
    job({
        id: "job-gensfen-finalizing",
        title: "教師局面の生成 (深さ 9・200 万局)",
        tool: "gensfen",
        state: "running",
        progress: games(2_000_000, 2_000_000, 37.4),
        phase: { id: "generate", label: "対局", index: 1, count: 1 },
        message: "成果物を連結して確定しています",
        metrics: { positions_written: 198_412_600 },
        created: at(15, 22, 52),
        values: gensfenValues,
        artifacts: [
            { role: "output", path: `${GENSFEN_OUT}/training.psv`, complete: false },
            { role: "game_records", path: `${GENSFEN_OUT}/games.jsonl`, complete: false },
        ],
        stdout: "[13:42:58] 2,000,000 games done; finalizing\n",
    }),
    job({
        id: "job-gensfen-completed",
        title: "教師局面の生成 (深さ 9・200 万局)",
        tool: "gensfen",
        state: "finished",
        outcome: "completed",
        progress: games(2_000_000, 2_000_000, 37.4),
        metrics: { positions_written: 198_412_600 },
        created: at(15, 21, 40),
        finished: at(16, 12, 31),
        values: gensfenValues,
        artifacts: [
            { role: "output", path: `${GENSFEN_OUT}/training.psv`, complete: true },
            { role: "game_records", path: `${GENSFEN_OUT}/games.jsonl`, complete: true },
            { role: "log", path: `${GENSFEN_OUT}/metrics.jsonl`, complete: true },
        ],
        stdout: "[12:31:40] done: 2,000,000 games, 198,412,600 positions\n",
    }),
    job({
        id: "job-validate-running",
        title: "gated-2026-12-d9 の検査",
        tool: "validate_psv",
        state: "running",
        progress: records(733_000_000, 1_204_000_000, 2_480_000, 190),
        phase: { id: "validate", label: "局面の検証", index: 1, count: 1 },
        metrics: { invalid_records: 12 },
        created: at(16, 13, 38),
        values: { data: TEACHER_FILE },
        stdout: "",
        stderr: "record 48211094: invalid piece count\n",
    }),
    job({
        id: "job-validate-completed",
        title: "gated-2026-12-d9 の検査",
        tool: "validate_psv",
        state: "finished",
        outcome: "completed",
        progress: records(1_204_000_000, 1_204_000_000, 2_470_000),
        metrics: { invalid_records: 0 },
        created: at(16, 13, 30),
        finished: at(16, 13, 38),
        values: { data: TEACHER_FILE },
        stdout: "checked 1,204,000,000 records\ninvalid: 0\n",
    }),
    job({
        id: "job-profile-running",
        title: "gated-2026-12-d9 の中身の集計",
        tool: "psv_profile",
        state: "running",
        progress: records(301_000_000, 1_204_000_000, 3_900_000, 232),
        phase: { id: "profile", label: "集計", index: 1, count: 1 },
        current: TEACHER_FILE,
        created: at(16, 13, 41),
        values: { inputs: [TEACHER_FILE], json: `${TEACHER_DIR}/gated-2026-12-d9-profile.json` },
        artifacts: [
            {
                role: "report",
                path: `${TEACHER_DIR}/gated-2026-12-d9-profile.json`,
                complete: false,
            },
        ],
        stdout: "",
    }),
    job({
        id: "job-profile-completed",
        title: "gated-2026-12-d9 の中身の集計",
        tool: "psv_profile",
        state: "finished",
        outcome: "completed",
        progress: records(1_204_000_000, 1_204_000_000, 3_870_000),
        created: at(16, 13, 30),
        finished: at(16, 13, 35),
        values: { inputs: [TEACHER_FILE], json: `${TEACHER_DIR}/gated-2026-12-d9-profile.json` },
        artifacts: [
            {
                role: "report",
                path: `${TEACHER_DIR}/gated-2026-12-d9-profile.json`,
                complete: true,
            },
        ],
        stdout: `records: 1,204,000,000
game result:  win 43.1%  loss 41.8%  draw 15.1%
|score| <= 300: 38.2%   <= 1000: 71.6%   <= 3000: 93.4%
ply  1-40: 22.9%  41-80: 37.5%  81-120: 26.0%  121-: 13.6%
in check: 6.8%
`,
    }),
    job({
        id: "job-data-completed",
        title: "gated-2026-12 のシャッフル",
        tool: "shuffle_psv",
        state: "finished",
        outcome: "completed",
        progress: records(1_204_000_000, 1_204_000_000),
        created: at(16, 11, 2),
        finished: at(16, 11, 49),
        values: { input: TEACHER_FILE, output: `${TEACHER_DIR}/gated-2026-12-shuffled.psv` },
        artifacts: [
            { role: "output", path: `${TEACHER_DIR}/gated-2026-12-shuffled.psv`, complete: true },
        ],
        stdout: "shuffled 1,204,000,000 records\n",
    }),
    job({
        id: "job-analyze-completed",
        title: "new-1536-sb600 対 base-1536 の集計",
        tool: "analyze_selfplay",
        state: "finished",
        outcome: "completed",
        progress: { completed: 1, total: 1, skipped: 0, unit: "files", rate: null, eta_secs: null },
        created: at(16, 13, 40),
        finished: at(16, 13, 41),
        values: { files: [`${TOURNAMENT_DIR}/pair-0-1.jsonl`], sprt: true },
        stdout: `games: 2,044 (valid 2,044)
new-1536-sb600 vs base-1536:  W 803  L 668  D 573   Elo +23.0 +- 13.6
SPRT: LLR 2.95 (-2.94, 2.94)  accept H1  pairs 1,022  nElo +37.0 +- 15.1
`,
    }),
    job({
        id: "job-long",
        title: "gated-2026-12 の 12 分割を、新しい評価関数 (1536 Threat・600 スーパーバッチ) の深さ 9 で付け直し (学習の本番用)",
        tool: "rescore_psv",
        state: "finished",
        outcome: "completed",
        progress: records(1_200_000_000, 1_200_000_000),
        metrics: { files_total: 12, files_finished: 12 },
        created: at(15, 10, 5),
        finished: at(15, 13, 17),
        values: rescoreD9Values,
        artifacts: Array.from({ length: 12 }, (_, index) => ({
            role: "output",
            path: `${RESCORED_D9}/train_${String(index).padStart(3, "0")}.bin`,
            complete: true,
        })),
        stdout: "done: 12 files\n",
    }),
];

const dataJobScene = (jobId: string): PreviewScene => ({
    view: { mode: "tool-job", jobId },
    fake: {
        jobs: dataJobs,
        // 付け直しの出力のフォルダは、次の加工の入力として読める。
        files: { ...dataFiles, [RESCORED_D9]: { bytes: 48_000_000_000, records: 1_200_000_000 } },
    },
});

/** 付け直しの出力先に、ファイルごとの既存の出力がある場面 (`onExisting` はツールの判定)。 */
const withExistingOutputs =
    (count: number, onExisting: "overwrite" | "skip") =>
    (response: ValidateReport): ValidateReport => {
        const plan = response.validation.plan;
        if (!plan) return response;
        const dir = plan.outputs[0]?.path ?? RESCORED_D9;
        return withDeferred(
            "nnue_format",
            "psv_content",
        )({
            ...response,
            validation: {
                ...response.validation,
                plan: {
                    ...plan,
                    outputs: [
                        { path: dir, kind: "dir", exists: true, on_existing: "skip" },
                        ...Array.from({ length: count }, (_, index) => ({
                            path: `${dir}/train_${String(index).padStart(3, "0")}.bin`,
                            kind: "file" as const,
                            exists: true,
                            on_existing: onExisting,
                        })),
                    ],
                },
            },
        });
    };

/** 引数定義の一部が欠けた、外部の置き場のツール (欠けた引数は、並ぶが指定できない)。 */
const partialDescription = {
    schema: 1,
    tool: "my_filter",
    package_version: "0.3.0",
    build: { commit: "9d3bb9f2a1c4", features: [] },
    capabilities: { validate_only: true, job_status_file: true, job_stop_file: true },
    command: {
        name: "my_filter",
        about: "Filter teacher data with a custom rule",
        args: [
            {
                id: "input",
                long: "input",
                help: "Input PSV file",
                required: true,
                available: true,
                value: { kind: "path", max_values: 1 },
                ui: { role: "input_file", section: "io", dangers: [], gui: "allowed" },
            },
            {
                id: "output",
                long: "output",
                help: "Output PSV file",
                required: true,
                available: true,
                value: { kind: "path", max_values: 1 },
                ui: {
                    role: "output_file",
                    section: "io",
                    dangers: ["overwrites_output"],
                    gui: "allowed",
                },
            },
            {
                id: "rule",
                long: "rule",
                help: "Rule file (no ui block in the definition)",
                available: true,
                value: { kind: "path", max_values: 1 },
            },
            {
                id: "purge",
                long: "purge",
                help: "Purge intermediate files (dangers are not declared)",
                available: true,
                value: { kind: "flag" },
                ui: { role: "plain", section: "basic", gui: "allowed" },
            },
            {
                id: "level",
                long: "level",
                help: "Strictness level (availability is not declared)",
                value: { kind: "int", max_values: 1 },
                ui: { role: "plain", section: "basic", dangers: [], gui: "allowed" },
            },
        ],
    },
} as unknown as ToolDescribe;

const analyzeScene = (values: ToolValues): PreviewScene => ({
    view: { mode: "tool-form", toolId: "bundled:analyze_selfplay", values },
    fake: {
        jobs: homeJobs,
        files: {
            ...files,
            [`${TOURNAMENT_DIR}/pair-0-1.jsonl`]: { bytes: 96_400_000, records: null },
        },
    },
});

export const PREVIEW_SCENES: Record<string, PreviewScene> = {
    // ---- 入口と一覧 ----
    "home-empty": { view: { mode: "tools" }, fake: { jobs: [] } },
    "home-running": {
        view: { mode: "tools" },
        fake: {
            jobs: homeJobs.map((item) => ({ ...item, detail: { ...item.detail, seen: true } })),
        },
    },
    "home-unseen": { view: { mode: "tools" }, fake: { jobs: homeJobs } },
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
    "home-long": { view: { mode: "tools" }, fake: { jobs: [...matchJobs.slice(-1), ...homeJobs] } },
    "home-external": {
        view: { mode: "tools" },
        fake: {
            jobs: homeJobs,
            externalOnly: ["my_filter"],
            externalTools: [
                {
                    id: "external:my_filter",
                    name: "my_filter",
                    source: "external",
                    available: true,
                    unavailable_reason: null,
                    about: "Filter teacher data with a custom rule",
                    capabilities: null,
                    rshogi_commit: "9d3bb9f2",
                    features: [],
                },
            ],
        },
        descriptions: { my_filter: partialDescription },
    },

    // ---- ジョブの詳細 (状態ごと) ----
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
    "job-leftover": {
        view: { mode: "tool-job", jobId: "job-leftover" },
        fake: { jobs: [leftoverJob("job-leftover", "finished")] },
    },
    "job-orphaned-result": {
        view: { mode: "tool-job", jobId: "job-orphaned-result" },
        fake: { jobs: [leftoverJob("job-orphaned-result", "orphaned")] },
    },
    "job-long": dataJobScene("job-long"),
    "job-analyze-completed": dataJobScene("job-analyze-completed"),

    // ---- 引数定義から作るフォーム (専用の画面を持たないツール、全部の設定で開いた対局評価) ----
    "form-analyze-empty": analyzeScene({}),
    "form-analyze": analyzeScene({ files: [`${TOURNAMENT_DIR}/pair-0-1.jsonl`], sprt: true }),
    "form-analyze-error": analyzeScene({
        files: [`${TOURNAMENT_DIR}/missing.jsonl`],
        sprt: true,
        sprt_nelo1: "abc",
    }),
    "form-tournament": {
        view: {
            mode: "tool-form",
            toolId: "bundled:tournament",
            values: {
                ...tournamentValues,
                engines: ["engine:bundled", "engine:reg-suisho"],
                engine_labels: ["new-1536", "Suisho5"],
                engine_usi_options: [`0:EvalFile=${nnuePath("5f0c2a9e-new")}`],
            },
            screen: "generic",
        },
        fake: {
            jobs: homeJobs,
            files,
            adjustValidation: withDeferred("engine_startup", "nnue_format", "output_lock"),
        },
    },
    "form-external-partial": {
        view: {
            mode: "tool-form",
            toolId: "external:my_filter",
            values: { input: TEACHER_FILE },
        },
        fake: { jobs: homeJobs, files: dataFiles, externalOnly: ["my_filter"] },
        descriptions: { my_filter: partialDescription },
    },

    // ---- 対局評価 ----
    "match-default": matchScene({}),
    "match-no-nnue": matchScene({}, { nnues: [] }),
    "match-no-engines": matchScene(
        {},
        {},
        { engines: [{ id: "bundled", display_name: "rshogi", available: true }] },
    ),
    "match-three": matchScene({ ...threeWayValues, base_label: "base-1536" }),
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
    "match-managed-option": matchScene({
        ...matchValues,
        usi_options: ["Threads=4", "BookFile=no_book"],
    }),
    "match-long": matchScene({
        ...matchValues,
        engine_labels: [LONG_LABELS[1], LONG_LABELS[0]],
    }),
    "match-unsupported": matchScene({ ...matchValues, engine_nodes: ["0:500000"] }),
    "job-match-running": matchResultScene("match-running"),
    "job-match-running-three": matchResultScene("match-running-three"),
    "job-match-running-sprt": matchResultScene("match-running-sprt"),
    "job-match-waiting": matchResultScene("match-waiting"),
    "job-match-completed": matchResultScene("match-completed"),
    "job-match-completed-clear": matchResultScene("match-completed-clear"),
    "job-match-three": matchResultScene("match-three"),
    "job-match-sprt": matchResultScene("match-sprt"),
    "job-match-sprt-h0": matchResultScene("match-sprt-h0"),
    "job-match-sprt-undecided": matchResultScene("match-sprt-undecided"),
    "job-match-stopped": matchResultScene("match-stopped"),
    "job-match-long": matchResultScene("match-long"),

    // ---- 教師データの加工 ----
    "data-empty": dataScene("shuffle_psv", {}),
    "data-input": dataScene("shuffle_psv", { input: TEACHER_FILE }, withInMemory),
    "data-warning": dataScene("shuffle_psv", { input: TEACHER_FILE }, withWarning),
    "data-warning-unknown": dataScene(
        "shuffle_psv",
        { input: TEACHER_FILE, chunk_size: "50000000" },
        withUnknownWarning,
    ),
    "data-overwrite": dataScene(
        "shuffle_psv",
        { input: TEACHER_FILE, output: `${TEACHER_DIR}/gated-2026-12-shuffled.psv` },
        withInMemory,
    ),
    "data-space": dataScene(
        "shuffle_psv",
        { input: TEACHER_FILE, chunk_size: "50000000" },
        (response) => withFreeSpace(withEstimates(response), 61_000_000_000),
    ),
    "data-conflict": dataScene(
        "shuffle_psv",
        { input: TEACHER_FILE, chunk_size: "50000000" },
        (response) => ({
            ...withEstimates(response),
            conflicts: [
                {
                    job_id: "job-shuffle",
                    title: "gated-2026-12 のシャッフル",
                    path: `${TEACHER_DIR}/gated-2026-12-d9-shuffled.psv`,
                },
            ],
        }),
    ),
    "data-multi": dataScene("merge_psv", { input: SHARDS.join(",") }, (response) =>
        withFreeSpace(response, 310_000_000_000),
    ),
    "data-dir": dataScene(
        "psv_dedup",
        { input_dir: SHARD_DIR, pattern: "train_*.bin" },
        withDedupWarning,
    ),
    "data-split": dataScene(
        "split_psv",
        { input: TEACHER_FILE, records_per_file: "100000000" },
        (response) => withFreeSpace(response, 310_000_000_000),
    ),
    "data-validate": dataScene("validate_psv", { data: TEACHER_FILE }),
    "data-filter": dataScene(
        "filter_teacher_data",
        { input: TEACHER_FILE, score_abs_max: "30000", ply_min: "9" },
        (response) => withFreeSpace(response, 310_000_000_000),
    ),
    "data-filter-warning": dataScene(
        "filter_teacher_data",
        {
            input: TEACHER_FILE,
            output: `${TEACHER_DIR}/gated-2026-12-d9-filtered.psv`,
            score_abs_max: "3000",
            score_clip: "5000",
            stats: `${TEACHER_DIR}/gated-2026-12-d9-stats.json`,
            stats_only: true,
        },
        (response) => ({
            ...withFreeSpace(response, 310_000_000_000),
            validation: {
                ...response.validation,
                // 統計だけを書くときは、教師データの大きさの出力はできない。
                plan: response.validation.plan && {
                    ...response.validation.plan,
                    estimated_output_bytes: null,
                },
                warnings: [
                    {
                        code: "ignored_arg",
                        args: ["output", "stats_only"],
                        message: "--stats-only では --output に書きません",
                    },
                    {
                        code: "score_range",
                        args: ["score_abs_max", "score_clip"],
                        message:
                            "--score-abs-max (3000) が --score-clip (5000) より小さいので、クリップの前に |score| > 3000 の局面を除外します",
                    },
                ],
            },
        }),
    ),
    "data-profile": dataScene("psv_profile", { inputs: [TEACHER_FILE], games: true }),
    "data-preprocess": dataScene(
        "preprocess_psv",
        { input: TEACHER_FILE, nnue: nnuePath("5f0c2a9e-new"), rescore: true },
        withDeferred("nnue_format", "progress_coeff"),
    ),
    "data-preprocess-missing-nnue": dataScene("preprocess_psv", {
        input: TEACHER_FILE,
        nnue: nnuePath("00000000-deleted"),
    }),
    "data-rescore-empty": dataScene("rescore_psv", {}),
    "data-rescore-static": dataScene(
        "rescore_psv",
        rescoreValues,
        withDeferred("nnue_format", "psv_content"),
    ),
    "data-rescore-qsearch": dataScene(
        "rescore_psv",
        { ...rescoreValues, use_qsearch: true },
        withDeferred("nnue_format", "psv_content"),
    ),
    "data-rescore-depth": dataScene(
        "rescore_psv",
        { ...rescoreValues, search_depth: "9" },
        withDeferred("nnue_format", "psv_content"),
    ),
    "data-rescore-engine": dataScene(
        "rescore_psv",
        { input: [`${SHARD_DIR}/*.bin`], engine: "engine:reg-suisho", engine_nodes: "100000" },
        withDeferred("engine_startup", "psv_content"),
    ),
    "data-rescore-no-nnue": {
        ...dataScene("rescore_psv", { input: [`${SHARD_DIR}/*.bin`] }),
        nnues: [],
    },
    "data-rescore-skip": {
        view: {
            mode: "tool-form",
            toolId: "bundled:rescore_psv",
            values: { ...rescoreValues, search_depth: "9", output_dir: RESCORED_D9 },
        },
        fake: {
            jobs: homeJobs,
            files: { ...dataFiles, [RESCORED_D9]: { bytes: 0, records: null } },
            adjustValidation: withExistingOutputs(2, "skip"),
        },
    },
    "data-rescore-overwrite-many": {
        view: {
            mode: "tool-form",
            toolId: "bundled:rescore_psv",
            values: {
                ...rescoreValues,
                search_depth: "9",
                skip_in_check: true,
                output_dir: RESCORED_D9,
            },
        },
        fake: {
            jobs: homeJobs,
            files: { ...dataFiles, [RESCORED_D9]: { bytes: 0, records: null } },
            adjustValidation: withExistingOutputs(30, "overwrite"),
        },
    },
    "data-rescore-rerun": {
        view: {
            mode: "tool-form",
            toolId: "bundled:rescore_psv",
            values: rescoreD9Values,
            parent: "job-rescore-completed",
        },
        fake: {
            jobs: dataJobs,
            files: { ...dataFiles, [RESCORED_D9]: { bytes: 0, records: null } },
            adjustValidation: withDeferred("nnue_format", "psv_content"),
        },
    },
    "data-rescore-resume": {
        view: {
            mode: "tool-form",
            toolId: "bundled:rescore_psv",
            values: rescoreD9Values,
            resume: "job-rescore-stopped",
        },
        fake: {
            jobs: dataJobs,
            files: { ...dataFiles, [RESCORED_D9]: { bytes: 0, records: null } },
            adjustValidation: withExistingOutputs(1, "skip"),
        },
    },
    "job-data-completed": dataJobScene("job-data-completed"),
    "job-rescore-running": dataJobScene("job-rescore-running"),
    "job-rescore-stopped": dataJobScene("job-rescore-stopped"),
    "job-rescore-completed": dataJobScene("job-rescore-completed"),
    "job-validate-running": dataJobScene("job-validate-running"),
    "job-validate-completed": dataJobScene("job-validate-completed"),
    "job-profile-running": dataJobScene("job-profile-running"),
    "job-profile-completed": dataJobScene("job-profile-completed"),

    // ---- 教師の生成 ----
    "gensfen-empty": gensfenScene({}),
    "gensfen-default": gensfenScene(gensfenNewValues),
    "gensfen-no-nnue": { ...gensfenScene({}), nnues: [] },
    "gensfen-external": {
        ...gensfenScene({
            native: false,
            engine_path: "engine:reg-suisho",
            games: "2000000",
            concurrency: "28",
            depth: "9",
            out_dir: "/data/shogi/teachers/gensfen/20261216-1343-gensfen-Suisho5",
        }),
        fake: {
            jobs: homeJobs,
            files,
            adjustValidation: (response) => ({
                ...withDeferred("engine_startup", "output_lock")(response),
                validation: {
                    ...withDeferred("engine_startup", "output_lock")(response).validation,
                    warnings: [
                        {
                            code: "usi_model_not_explicit",
                            args: ["usi_options"],
                            message:
                                "USI オプションに評価関数の指定 (EvalFile・EvalDir など) が無いので、続きからの実行で評価関数の中身を照らせません",
                        },
                    ],
                },
            }),
        },
    },
    "gensfen-error": gensfenScene({
        ...gensfenNewValues,
        startpos_file: "/data/shogi/startpos/missing.sfen",
    }),
    "gensfen-resume-stopped": gensfenResumeScene("finished", "stopped", false),
    "gensfen-resume-killed": gensfenResumeScene("finished", "killed", true),
    "gensfen-resume-interrupted": gensfenResumeScene("interrupted", null, true),
    "gensfen-resume-lock": gensfenResumeScene("finished", "killed", false, withLockRefusal),
    "job-gensfen-running": dataJobScene("job-gensfen-running"),
    "job-gensfen-finalizing": dataJobScene("job-gensfen-finalizing"),
    "job-gensfen-completed": dataJobScene("job-gensfen-completed"),
    "job-gensfen-killed": {
        view: { mode: "tool-job", jobId: "job-gensfen-previous" },
        fake: { jobs: [gensfenPrevious("finished", "killed")], files },
    },
    "job-gensfen-locked": {
        view: { mode: "tool-job", jobId: "job-gensfen-previous" },
        fake: {
            jobs: [
                gensfenPrevious("finished", "failed", {
                    resumable: false,
                    error: LOCKED_TEXT,
                    progress: undefined,
                    artifacts: [],
                    created: at(16, 13, 20),
                    finished: at(16, 13, 20),
                    stdout: "",
                    stderr: `Error: ${LOCKED_TEXT}\n  lock: {"pid":48211}\n  process が終了済みなら --force-unlock を指定してください\n`,
                }),
            ],
            files,
        },
    },

    // ---- 閉じるときの確認・ツールの設定 ----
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
