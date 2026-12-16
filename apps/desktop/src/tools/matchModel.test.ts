import { describe, expect, it } from "vitest";
import {
    buildMatchValues,
    ENGINE_DEFAULT_NNUE,
    emptyMatchDraft,
    isPathOption,
    type MatchContext,
    type MatchDraft,
    type MatchPlayer,
    managedUsiOptionNames,
    matchDraftFromValues,
    nnueUsiOptions,
    pairCount,
    runFolderName,
    savedUsiOptions,
    toMilliseconds,
    totalGames,
    withAutoLabels,
} from "./matchModel";
import { testNnue } from "./testSupport";

const paths = (id: string, coeff = true) => ({
    nnue_path: `/app/nnue/${id}.nnue`,
    progress_coeff_path: coeff ? `/app/nnue/${id}.progress` : null,
});

const plain = testNnue("plain", { fvScale: 24 });
const kingrank = testNnue("kingrank", { layerStacks: { bucketMode: "kingrank9" } });
const progress = testNnue("progress", {
    fvScale: 16,
    layerStacks: { bucketMode: "progresskpabsq16", progressBuckets: 8 },
});
const oneBucket = testNnue("one", {
    layerStacks: { bucketMode: "progresskpabs", progressBuckets: 1 },
});

const context = (overrides: Partial<MatchContext> = {}): MatchContext => ({
    nnues: new Map([plain, kingrank, progress, oneBucket].map((meta) => [meta.id, meta])),
    nnuePaths: new Map(
        ["plain", "kingrank", "progress", "one"].map((id) => [id, paths(id)] as const),
    ),
    engineOptions: new Map(),
    extraArgs: [],
    ...overrides,
});

const player = (key: string, nnueId: string | null, label = key): MatchPlayer => ({
    key,
    engineId: "bundled",
    nnueId,
    label,
    labelEdited: true,
});

const draftOf = (overrides: Partial<MatchDraft> = {}): MatchDraft => ({
    ...emptyMatchDraft(),
    players: [player("a", "plain"), player("b", "progress")],
    nodes: "1000000",
    outDir: "/runs/out",
    ...overrides,
});

describe("同梱のエンジンに評価関数を読ませる USI オプション", () => {
    it("振り分けの指定を保存に持たない評価関数は EvalFile だけ (FV_SCALE は保存にあるときだけ)", () => {
        expect(nnueUsiOptions(plain, paths("plain"))).toEqual({
            options: ["EvalFile=/app/nnue/plain.nnue", "FV_SCALE=24"],
            problem: null,
        });
        expect(nnueUsiOptions(testNnue("bare"), paths("bare")).options).toEqual([
            "EvalFile=/app/nnue/bare.nnue",
        ]);
    });

    it("kingrank9 は方式だけを渡し、bucket 数と係数を渡さない", () => {
        expect(nnueUsiOptions(kingrank, paths("kingrank")).options).toEqual([
            "EvalFile=/app/nnue/kingrank.nnue",
            "LS_BUCKET_MODE=kingrank9",
        ]);
    });

    it("進みで振り分ける方式は bucket 数と、bucket が 1 でなければ係数を渡す", () => {
        expect(nnueUsiOptions(progress, paths("progress")).options).toEqual([
            "EvalFile=/app/nnue/progress.nnue",
            "LS_BUCKET_MODE=progresskpabsq16",
            "LS_PROGRESS_BUCKETS=8",
            "LS_PROGRESS_COEFF=/app/nnue/progress.progress",
            "FV_SCALE=16",
        ]);
        expect(nnueUsiOptions(oneBucket, paths("one", false)).options).toEqual([
            "EvalFile=/app/nnue/one.nnue",
            "LS_BUCKET_MODE=progresskpabs",
            "LS_PROGRESS_BUCKETS=1",
        ]);
    });

    it("係数が要るのに無いとき・bucket 数が無いときは、省かずに問題として返す", () => {
        expect(nnueUsiOptions(progress, paths("progress", false)).problem).toBe("coeff_missing");
        const broken = testNnue("broken", { layerStacks: { bucketMode: "progresskpabs" } });
        expect(nnueUsiOptions(broken, paths("broken")).problem).toBe("nnue_settings");
    });
});

describe("buildMatchValues", () => {
    it("対局者の並びから、エンジン・呼び名・番号つきの USI オプションを組む", () => {
        const built = buildMatchValues(draftOf(), context());
        expect(built.problems).toEqual([]);
        expect(built.nnueIds).toEqual(["plain", "progress"]);
        expect(built.values).toEqual({
            engines: ["engine:bundled", "engine:bundled"],
            engine_labels: ["a", "b"],
            engine_usi_options: [
                "0:EvalFile=/app/nnue/plain.nnue",
                "0:FV_SCALE=24",
                "1:EvalFile=/app/nnue/progress.nnue",
                "1:LS_BUCKET_MODE=progresskpabsq16",
                "1:LS_PROGRESS_BUCKETS=8",
                "1:LS_PROGRESS_COEFF=/app/nnue/progress.progress",
                "1:FV_SCALE=16",
            ],
            nodes: "1000000",
            out_dir: "/runs/out",
        });
    });

    it("並べ替えると、番号つきの USI オプションも新しい並びの番号で組み直す", () => {
        const base = draftOf();
        const swapped = buildMatchValues(
            { ...base, players: [base.players[1], base.players[0]] },
            context(),
        );
        expect(swapped.values.engine_labels).toEqual(["b", "a"]);
        expect((swapped.values.engine_usi_options as string[])[0]).toBe(
            "0:EvalFile=/app/nnue/progress.nnue",
        );
        expect((swapped.values.engine_usi_options as string[]).at(-1)).toBe("1:FV_SCALE=24");
    });

    it("呼び名の重なり・空・対局者の不足・評価関数の未選択を問題として返す", () => {
        const codes = (draft: MatchDraft) =>
            buildMatchValues(draft, context()).problems.map((problem) => problem.code);
        expect(
            codes(
                draftOf({ players: [player("a", "plain", "same"), player("b", "plain", "same")] }),
            ),
        ).toEqual(["label_duplicate"]);
        expect(
            codes(draftOf({ players: [player("a", "plain", " "), player("b", "plain")] })),
        ).toEqual(["label_empty"]);
        expect(codes(draftOf({ players: [player("a", "plain")] }))).toEqual(["players_min"]);
        expect(codes(draftOf({ players: [player("a", null), player("b", "gone")] }))).toEqual([
            "nnue_unselected",
            "nnue_missing",
        ]);
    });

    it("同じ評価関数を 2 人が使っても、使う評価関数の id は 1 回だけ載せる", () => {
        const built = buildMatchValues(
            draftOf({ players: [player("a", "plain"), player("b", "plain")] }),
            context(),
        );
        expect(built.nnueIds).toEqual(["plain"]);
    });

    it("エンジンの既定を使う対局者には、評価関数のオプションを付けない", () => {
        const built = buildMatchValues(
            draftOf({
                players: [player("a", ENGINE_DEFAULT_NNUE), player("b", ENGINE_DEFAULT_NNUE)],
            }),
            context(),
        );
        expect(built.problems).toEqual([]);
        expect(built.values.engine_usi_options).toBeUndefined();
        expect(built.nnueIds).toEqual([]);
    });

    it("パスや係数をまだ読めていない間は、読み込み中として返す", () => {
        const built = buildMatchValues(draftOf(), context({ nnuePaths: new Map() }));
        expect(built.problems.map((problem) => problem.code)).toEqual(["loading", "loading"]);
    });

    it("1 手の思考は、選んだ 1 つの引数だけを入れる (ほかの欄に値が残っていても入れない)", () => {
        const filled = {
            nodes: "500000",
            depth: "9",
            byoyomiSeconds: "1.5",
            mainMinutes: "3",
            incrementSeconds: "2",
        };
        const timeKeys = (timeKind: MatchDraft["timeKind"]) => {
            const { values } = buildMatchValues(draftOf({ ...filled, timeKind }), context());
            return Object.fromEntries(
                ["nodes", "depth", "byoyomi", "btime", "binc"].flatMap((id) =>
                    values[id] === undefined ? [] : [[id, values[id]]],
                ),
            );
        };
        expect(timeKeys("nodes")).toEqual({ nodes: "500000" });
        expect(timeKeys("depth")).toEqual({ depth: "9" });
        expect(timeKeys("byoyomi")).toEqual({ byoyomi: "1500" });
        expect(timeKeys("fischer")).toEqual({ btime: "180000", binc: "2000" });
    });

    it("1 手の思考の値が無い・読めないときは問題として返し、引数を入れない", () => {
        for (const draft of [
            draftOf({ timeKind: "nodes", nodes: "" }),
            draftOf({ timeKind: "byoyomi", byoyomiSeconds: "abc" }),
            draftOf({ timeKind: "fischer", mainMinutes: "0", incrementSeconds: "" }),
            draftOf({ timeKind: "depth", depth: "0" }),
        ]) {
            const built = buildMatchValues(draft, context());
            expect(built.problems.map((problem) => problem.code)).toEqual(["time_invalid"]);
            for (const id of ["nodes", "depth", "byoyomi", "btime", "binc"]) {
                expect(built.values[id]).toBeUndefined();
            }
        }
    });

    it("終わり方: 1 局だけのときは対局数を入れず、排他な引数を一緒に渡さない", () => {
        const single = buildMatchValues(draftOf({ endMode: "single", games: "200" }), context());
        expect(single.values.single_game).toBe(true);
        expect(single.values.games).toBeUndefined();
        expect(single.values.sprt).toBeUndefined();

        const games = buildMatchValues(draftOf({ endMode: "games", games: "200" }), context());
        expect(games.values.games).toBe("200");
        expect(games.values.single_game).toBeUndefined();
        // 既定の対局数は、鍵を作らずにツールの既定に任せる。
        expect(buildMatchValues(draftOf(), context()).values.games).toBeUndefined();
    });

    it("SPRT は試す側と基準の側を呼び名で渡し、入れた仮説だけを渡す", () => {
        const built = buildMatchValues(
            draftOf({
                endMode: "sprt",
                sprtTestKey: "b",
                sprtBaseKey: "a",
                nelo1: "3",
                nelo0: "-1",
            }),
            context(),
        );
        expect(built.problems).toEqual([]);
        expect(built.values).toMatchObject({
            sprt: true,
            sprt_test_label: "b",
            sprt_base_label: "a",
            sprt_nelo0: "-1",
            sprt_nelo1: "3",
        });
        expect(built.values.sprt_alpha).toBeUndefined();
        expect(built.values.base_label).toBeUndefined();
    });

    it("SPRT の両側が同じ・未選択なら問題として返す", () => {
        const codes = (patch: Partial<MatchDraft>) =>
            buildMatchValues(draftOf({ endMode: "sprt", ...patch }), context()).problems.map(
                (problem) => problem.code,
            );
        expect(codes({ sprtTestKey: "a", sprtBaseKey: "a" })).toEqual(["sprt_sides"]);
        expect(codes({ sprtTestKey: "a", sprtBaseKey: null })).toEqual(["sprt_sides"]);
    });

    it("3 者以上で基準とだけ対局させるときだけ、基準の呼び名を渡す", () => {
        const three = draftOf({
            players: [player("a", "plain"), player("b", "plain"), player("c", "plain")],
            pairing: "base",
            baseKey: "c",
        });
        expect(buildMatchValues(three, context()).values.base_label).toBe("c");
        const two = draftOf({ pairing: "base", baseKey: "a" });
        expect(buildMatchValues(two, context()).values.base_label).toBeUndefined();
    });

    it("スレッド数と Hash は tournament の引数で渡し、外部エンジンの保存済みの同じ設定を重ねない", () => {
        const external: MatchPlayer = { ...player("x", null, "ext"), engineId: "reg-1" };
        const built = buildMatchValues(
            draftOf({ players: [player("a", "plain"), external], threads: "2", hashMb: "512" }),
            context({
                engineOptions: new Map([
                    [
                        "reg-1",
                        {
                            engineDir: "/opt/engines/yo",
                            options: [
                                { name: "Threads", value: 8, isPath: false },
                                { name: "USI_Hash", value: 1024, isPath: false },
                                { name: "EvalDir", value: "eval", isPath: true },
                                { name: "BookFile", value: "no_book", isPath: false },
                                { name: "USI_Ponder", value: false, isPath: false },
                            ],
                        },
                    ],
                ]),
            }),
        );
        expect(built.values.threads).toBe("2");
        expect(built.values.hash_mb).toBe("512");
        expect(built.values.engine_usi_options).toEqual([
            "0:EvalFile=/app/nnue/plain.nnue",
            "0:FV_SCALE=24",
            "1:EvalDir=/opt/engines/yo/eval",
            "1:BookFile=no_book",
            "1:USI_Ponder=false",
        ]);
        expect(built.nnueIds).toEqual(["plain"]);
    });

    it("開始局面の選び方は、ファイルを指定したときだけ渡す", () => {
        const without = buildMatchValues(draftOf({ startposOrder: "cycle" }), context());
        expect(without.values.startpos_order).toBeUndefined();
        const withFile = buildMatchValues(
            draftOf({ startposFile: "/pos.sfen", startposOrder: "cycle" }),
            context(),
        );
        expect(withFile.values).toMatchObject({
            startpos_file: "/pos.sfen",
            startpos_order: "cycle",
        });
    });

    it("出力先が空なら問題として返す", () => {
        expect(
            buildMatchValues(draftOf({ outDir: "" }), context()).problems.map((p) => p.code),
        ).toEqual(["out_dir_empty"]);
    });
});

describe("共通の USI オプション", () => {
    it("画面の欄が値を決める名前を書いたら、その名前を拾う", () => {
        expect(
            managedUsiOptionNames([
                "Threads=4",
                "BookFile=no_book",
                "EvalFile=/x.nnue",
                " USI_Hash =256",
            ]),
        ).toEqual(["Threads", "EvalFile", "USI_Hash"]);
        expect(managedUsiOptionNames(["BookFile=no_book"])).toEqual([]);
        expect(managedUsiOptionNames(undefined)).toEqual([]);
    });
});

describe("保存済みのオプション", () => {
    it("絶対パスはそのまま、Windows の相対パスは逆スラッシュでつなぐ", () => {
        expect(
            savedUsiOptions({
                engineDir: "C:\\engines\\yo",
                options: [
                    { name: "EvalDir", value: "eval", isPath: true },
                    { name: "BookDir", value: "D:\\book", isPath: true },
                ],
            }),
        ).toEqual(["EvalDir=C:\\engines\\yo\\eval", "BookDir=D:\\book"]);
    });

    it("type string で公開されるパスのオプションも、相対パスを直す対象にする", () => {
        expect(isPathOption("EvalFile", "string")).toBe(true);
        expect(isPathOption("EvalDir", "string")).toBe(true);
        expect(isPathOption("LS_PROGRESS_COEFF", "string")).toBe(true);
        expect(isPathOption("BookFile", "string")).toBe(false);
        expect(isPathOption("LogFile", "filename")).toBe(true);
        expect(
            savedUsiOptions({
                engineDir: "/engines/yo",
                options: [
                    { name: "EvalDir", value: "eval", isPath: isPathOption("EvalDir", "string") },
                    {
                        name: "EvalFile",
                        value: "nn.bin",
                        isPath: isPathOption("EvalFile", "string"),
                    },
                    { name: "LS_PROGRESS_COEFF", value: "<empty>", isPath: true },
                ],
            }),
        ).toEqual([
            "EvalDir=/engines/yo/eval",
            "EvalFile=/engines/yo/nn.bin",
            "LS_PROGRESS_COEFF=<empty>",
        ]);
    });

    it("改行を含む値は渡さない", () => {
        expect(
            savedUsiOptions({
                engineDir: "/e",
                options: [{ name: "X", value: "a\nb", isPath: false }],
            }),
        ).toBeNull();
    });
});

describe("対局数と呼び名", () => {
    it("ミリ秒への換算は、小数を許し、数でないものを断る", () => {
        expect(toMilliseconds("1.5", 1000)).toBe(1500);
        expect(toMilliseconds("3", 60_000)).toBe(180_000);
        expect(toMilliseconds("-1", 1000)).toBeNull();
        expect(toMilliseconds("1e3", 1000)).toBeNull();
    });

    it("対局数は「先後それぞれ × 2 × 組の数」", () => {
        expect(pairCount(2, "all")).toBe(1);
        expect(pairCount(4, "all")).toBe(6);
        expect(pairCount(4, "base")).toBe(3);
        expect(totalGames(draftOf({ games: "200" }), 100)).toBe(400);
        expect(totalGames(draftOf(), 100)).toBe(200);
        expect(totalGames(draftOf({ endMode: "single" }), 100)).toBe(1);
        expect(totalGames(draftOf({ games: "abc" }), 100)).toBeNull();
        const four = draftOf({
            players: ["a", "b", "c", "d"].map((key) => player(key, "plain")),
            games: "10",
            pairing: "base",
        });
        expect(totalGames(four, 100)).toBe(60);
    });

    it("変えていない呼び名は選んだものから付け、重なれば番号を足す", () => {
        const auto = (key: string, nnueId: string | null): MatchPlayer => ({
            ...player(key, nnueId, ""),
            labelEdited: false,
        });
        const named = withAutoLabels(
            [
                auto("a", "plain"),
                auto("b", "plain"),
                player("c", "plain", "plain-3"),
                auto("d", null),
            ],
            { nnue: (id) => `${id}.nnue`, engine: () => "rshogi" },
        );
        expect(named.map((entry) => entry.label)).toEqual([
            "plain",
            "plain-2",
            "plain-3",
            "rshogi",
        ]);
    });

    it("出力先のフォルダの名前は、日時と呼び名から作る", () => {
        expect(runFolderName(new Date(2026, 11, 16, 13, 43), ["new 1536", "base"])).toBe(
            "20261216-1343-new-1536-vs-base",
        );
    });
});

describe("matchDraftFromValues", () => {
    const keys = () => {
        let next = 0;
        return () => `k${next++}`;
    };

    it("組んだ values を戻すと、同じ values を組み直せる", () => {
        const draft = draftOf({
            endMode: "sprt",
            sprtTestKey: "a",
            sprtBaseKey: "b",
            games: "500",
            timeKind: "fischer",
            mainMinutes: "1",
            incrementSeconds: "0.5",
            concurrency: "8",
        });
        const built = buildMatchValues(draft, context());
        const restored = matchDraftFromValues(built.values, context(), keys());
        expect(restored).not.toBeNull();
        if (!restored) return;
        expect(buildMatchValues(restored, context()).values).toEqual(built.values);
    });

    it("この画面で表せない指定があれば、落とさずに null を返す", () => {
        const base = buildMatchValues(draftOf(), context()).values;
        expect(
            matchDraftFromValues({ ...base, engine_nodes: ["0:1000"] }, context(), keys()),
        ).toBeNull();
        expect(matchDraftFromValues({ ...base, depth: "9" }, context(), keys())).toBeNull();
        expect(
            matchDraftFromValues(
                { ...base, engine_usi_options: ["0:MultiPV=2"] },
                context(),
                keys(),
            ),
        ).toBeNull();
        expect(
            matchDraftFromValues(
                { ...base, engine_usi_options: ["0:EvalFile=/elsewhere/unknown.nnue"] },
                context(),
                keys(),
            ),
        ).toBeNull();
    });
});
