import { describe, expect, it } from "vitest";
import type { ToolDescribe } from "./api";
import { activeArgs } from "./formModel";
import {
    buildGensfenValues,
    emptyGensfenDraft,
    GENSFEN_OWNED_ARGS,
    GENSFEN_UNSUPPORTED_ARGS,
    type GensfenContext,
    type GensfenDraft,
    gensfenDraftFromValues,
    gensfenExtraArgs,
    gensfenFolderName,
    gensfenRestorableArgs,
} from "./gensfenModel";
import fixtures from "./preview/describeFixtures.json";
import { testNnue } from "./testSupport";

const description = (fixtures as unknown as Record<string, ToolDescribe>).gensfen;
const usable = new Set(activeArgs(description).map((arg) => arg.id));

const plain = testNnue("plain", { fvScale: 16 });
const progress = testNnue("progress", {
    layerStacks: { bucketMode: "progresskpabsq16", progressBuckets: 8 },
});
const nnues = [plain, progress];

function context(overrides: Partial<GensfenContext> = {}): GensfenContext {
    return {
        supportsFvScale: true,
        nnues: new Map(nnues.map((meta) => [meta.id, meta])),
        nnuePaths: new Map(
            nnues.map((meta) => [
                meta.id,
                {
                    nnue_path: `/app/nnue/${meta.id}.nnue`,
                    progress_coeff_path: `/app/nnue/${meta.id}.progress`,
                },
            ]),
        ),
        engineOptions: new Map([
            [
                "reg",
                {
                    engineDir: "/engines/x",
                    options: [
                        { name: "EvalDir", value: "eval", isPath: true },
                        { name: "Threads", value: 4, isPath: false },
                    ],
                },
            ],
        ]),
        extraArgs: gensfenRestorableArgs(description),
        ...overrides,
    };
}

const ready: Partial<GensfenDraft> = {
    nnueId: "plain",
    thinkValue: "5000",
    outDir: "/d/gen/run1",
};
const draft = (overrides: Partial<GensfenDraft> = {}): GensfenDraft => ({
    ...emptyGensfenDraft(),
    ...ready,
    ...overrides,
});
const build = (overrides: Partial<GensfenDraft> = {}, ctx = context()) =>
    buildGensfenValues(draft(overrides), ctx);

describe("教師の生成の専用の欄と実物の引数定義", () => {
    it("古い版の内部評価では登録した倍率を黙って落とさない", () => {
        const old = build({}, context({ supportsFvScale: false }));
        expect(old.problems).toContain("scale_unsupported");
        expect(old.values.fv_scale).toBeUndefined();
    });
    it("専用の欄が使う引数は、実物の定義にあり、画面から指定できる", () => {
        expect([...GENSFEN_OWNED_ARGS].filter((id) => !usable.has(id))).toEqual([]);
    });

    it("専用の欄と「詳細」を合わせると、指定できる引数を全部扱う", () => {
        const extra = new Set(gensfenRestorableArgs(description).map((arg) => arg.id));
        const missing = [...usable].filter((id) => !GENSFEN_OWNED_ARGS.has(id) && !extra.has(id));
        // 片側ごとのエンジン・USI オプションだけは、この画面で扱わず汎用のフォームに任せる。
        expect(missing.sort()).toEqual([...GENSFEN_UNSUPPORTED_ARGS].sort());
        expect(extra.has("resume")).toBe(false);
        expect(extra.has("force_unlock")).toBe(false);
    });

    it("「詳細」には、選んだ生成の方法で使える引数だけを並べる", () => {
        const native = new Set(gensfenExtraArgs(description, "native").map((arg) => arg.id));
        const usi = new Set(gensfenExtraArgs(description, "usi").map((arg) => arg.id));
        for (const id of ["threads", "network_delay", "minimum_thinking_time", "ponder"]) {
            expect([id, native.has(id), usi.has(id)]).toEqual([id, false, true]);
        }
        expect([native.has("search_params_file"), usi.has("search_params_file")]).toEqual([
            true,
            false,
        ]);
        for (const id of GENSFEN_UNSUPPORTED_ARGS) {
            expect([id, native.has(id), usi.has(id)]).toEqual([id, false, false]);
        }
        expect(native.has("max_moves") && usi.has("max_moves")).toBe(true);
    });

    it("並べていない引数の値は送らない (USI エンジンに、起動しない生成だけの引数を渡さない)", () => {
        const extra = { search_params_file: "/d/params.txt", threads: "4" };
        const asUsi = build(
            { backend: "usi", extra },
            context({ extraArgs: gensfenExtraArgs(description, "usi") }),
        );
        expect(asUsi.values).not.toHaveProperty("search_params_file");
        expect(asUsi.values).toMatchObject({ threads: "4" });
        const asNative = build(
            { extra },
            context({ extraArgs: gensfenExtraArgs(description, "native") }),
        );
        expect(asNative.values).toMatchObject({ search_params_file: "/d/params.txt" });
        expect(asNative.values).not.toHaveProperty("threads");
    });

    it("片側ごとのエンジン・USI オプションを持つ設定は、この画面で開かない", () => {
        const base = { eval_file: "/app/nnue/plain.nnue", nodes: "5000", out_dir: "/d/gen" };
        const ctx = { extraArgs: gensfenRestorableArgs(description) };
        expect(gensfenDraftFromValues(base, ctx)).not.toBeNull();
        for (const id of GENSFEN_UNSUPPORTED_ARGS) {
            const value = id.startsWith("usi_options") ? ["Threads=2"] : "engine:bundled";
            expect([id, gensfenDraftFromValues({ ...base, [id]: value }, ctx)]).toEqual([id, null]);
        }
    });

    it.each([
        {},
        { nnueId: "progress", thinkKind: "depth" as const, thinkValue: "9", format: "hcpe3" },
        {
            backend: "usi" as const,
            nnueId: "progress",
            thinkKind: "byoyomi" as const,
            thinkValue: "1.5",
        },
        { backend: "usi" as const, engineId: "reg", games: "100", concurrency: "8" },
    ])("組み立てた values の鍵は、指定できる引数だけ (%#)", (overrides) => {
        const built = build(overrides);
        expect(built.problems).toEqual([]);
        expect(Object.keys(built.values).filter((key) => !usable.has(key))).toEqual([]);
    });
});

describe("buildGensfenValues", () => {
    it("既定はツールの中のエンジン: 評価関数と出力先と 1 手の思考を渡し、native は渡さない", () => {
        expect(build()).toEqual({
            values: {
                eval_file: "/app/nnue/plain.nnue",
                fv_scale: "16",
                nodes: "5000",
                out_dir: "/d/gen/run1",
            },
            problems: [],
            nnueIds: ["plain"],
        });
    });

    it("振り分けの設定を持つ評価関数は、ツールの引数で渡す", () => {
        expect(build({ nnueId: "progress" }).values).toMatchObject({
            eval_file: "/app/nnue/progress.nnue",
            bucket_mode: "progresskpabsq16",
            progress_buckets: "8",
            progress_file: "/app/nnue/progress.progress",
        });
    });

    it("外部の USI エンジンでは native=false にし、評価関数の引数を渡さない", () => {
        const bundled = build({ backend: "usi", nnueId: "progress" });
        expect(bundled.values).toMatchObject({
            native: false,
            engine_path: "engine:bundled",
            usi_options: [
                "EvalFile=/app/nnue/progress.nnue",
                "LS_BUCKET_MODE=progresskpabsq16",
                "LS_PROGRESS_BUCKETS=8",
                "LS_PROGRESS_COEFF=/app/nnue/progress.progress",
            ],
        });
        for (const id of [
            "eval_file",
            "bucket_mode",
            "progress_buckets",
            "progress_file",
            "fv_scale",
        ]) {
            expect(bundled.values).not.toHaveProperty(id);
        }
        expect(bundled.nnueIds).toEqual(["progress"]);

        const registered = build({ backend: "usi", engineId: "reg", nnueId: null });
        // スレッド数はツールの引数で渡すので、保存済みの Threads は重ねない。
        expect(registered.values).toMatchObject({
            native: false,
            engine_path: "engine:reg",
            usi_options: ["EvalDir=/engines/x/eval"],
        });
        expect(registered.problems).toEqual([]);
        expect(registered.nnueIds).toEqual([]);
    });

    it("1 手の思考は選んだ 1 つだけを渡し、秒読みはミリ秒にする", () => {
        expect(build({ thinkKind: "depth", thinkValue: "9" }).values).toMatchObject({ depth: "9" });
        expect(build({ thinkKind: "depth", thinkValue: "9" }).values).not.toHaveProperty("nodes");
        expect(build({ thinkKind: "byoyomi", thinkValue: "0.5" }).values).toMatchObject({
            byoyomi: "500",
        });
        expect(build({ thinkValue: "" }).problems).toEqual(["think_invalid"]);
        expect(build({ thinkKind: "byoyomi", thinkValue: "0" }).problems).toEqual([
            "think_invalid",
        ]);
        expect(build({ thinkValue: "1.5" }).problems).toEqual(["think_invalid"]);
    });

    it("対局数・同時に進める対局・開始局面・形式は、入れたときだけ渡す", () => {
        const built = build({
            games: "1000",
            concurrency: "8",
            startposFile: "/d/startpos.sfen",
            format: "pack",
        });
        expect(built.values).toMatchObject({
            games: "1000",
            concurrency: "8",
            startpos_file: "/d/startpos.sfen",
            training_data_format: "pack",
        });
        expect(build().values).not.toHaveProperty("games");
        expect(build().values).not.toHaveProperty("training_data_format");
    });

    it("出力先は必ず要り、相対パスは問題にする", () => {
        expect(build({ outDir: "" }).problems).toEqual(["out_dir_empty"]);
        expect(build({ outDir: "runs/gen" }).problems).toEqual(["out_dir_relative"]);
        expect(build({ startposFile: "startpos.sfen" }).problems).toEqual(["startpos_relative"]);
    });

    it("評価関数を選んでいない・まだ読めていないときは問題にする", () => {
        expect(build({ nnueId: null }).problems).toEqual(["nnue_unselected"]);
        expect(build({ nnueId: "gone" }).problems).toEqual(["nnue_missing"]);
        expect(build({}, context({ nnuePaths: new Map() })).problems).toEqual(["loading"]);
        expect(
            build({ backend: "usi", engineId: "reg" }, context({ engineOptions: new Map() }))
                .problems,
        ).toEqual(["loading"]);
    });

    it("「詳細」の値も一緒に渡す", () => {
        expect(build({ extra: { max_moves: "320", log_info: true } }).values).toMatchObject({
            max_moves: "320",
            log_info: true,
        });
    });
});

describe("gensfenDraftFromValues", () => {
    it.each([
        {},
        { nnueId: "progress", thinkKind: "depth" as const, thinkValue: "9", games: "50" },
        { thinkKind: "byoyomi" as const, thinkValue: "1.5", format: "hcpe3" },
        { backend: "usi" as const, nnueId: "progress", concurrency: "4" },
        { backend: "usi" as const, engineId: "reg", nnueId: null },
        { startposFile: "/d/s.sfen", extra: { max_moves: "320" } },
    ])("組み立てた values から設定を戻せる (%#)", (overrides) => {
        const original = draft(overrides);
        const built = buildGensfenValues(original, context());
        expect(gensfenDraftFromValues(built.values, context())).toEqual(original);
    });

    it("この画面で表せない指定は null にする", () => {
        const ctx = context();
        expect(gensfenDraftFromValues({ nodes: "1", depth: "2" }, ctx)).toBeNull();
        expect(gensfenDraftFromValues({ engine_path: "engine:reg" }, ctx)).toBeNull();
        expect(
            gensfenDraftFromValues({ native: false, engine_path: "/bin/engine" }, ctx),
        ).toBeNull();
        expect(gensfenDraftFromValues({ byoyomi: "abc" }, ctx)).toBeNull();
        expect(gensfenDraftFromValues({ bogus: "1" }, ctx)).toBeNull();
    });
});

describe("gensfenFolderName", () => {
    it("日時と評価関数の名前から、実行ごとに別のフォルダの名前を作る", () => {
        const now = new Date(2026, 11, 16, 13, 43);
        expect(gensfenFolderName(now, "new 1536 (sb600).nnue")).toBe(
            "20261216-1343-gensfen-new-1536-sb600",
        );
        expect(gensfenFolderName(now, null)).toBe("20261216-1343-gensfen");
    });
});
