import { describe, expect, it } from "vitest";
import type { ToolDescribe } from "./api";
import {
    buildDataValues,
    DATA_TOOLS,
    type DataContext,
    type DataDraft,
    dataArgGroups,
    dataDraftFromValues,
    dataOwnedArgs,
    emptyDataDraft,
    MISSING_NNUE,
    nextInputValues,
    nextUses,
    rescoreOutputTag,
    suggestOutput,
} from "./dataModel";
import { activeArgs } from "./formModel";
import fixtures from "./preview/describeFixtures.json";
import { testNnue } from "./testSupport";

const descriptions = fixtures as unknown as Record<string, ToolDescribe>;
const TOOLS = Object.keys(DATA_TOOLS);

const plain = testNnue("plain");
const kingrank = testNnue("kingrank", { layerStacks: { bucketMode: "kingrank9" } });
const progress = testNnue("progress", {
    layerStacks: { bucketMode: "progresskpabsq16", progressBuckets: 8 },
});
const nnues = [plain, kingrank, progress];

function context(tool: string, overrides: Partial<DataContext> = {}): DataContext {
    return {
        supportsFvScale: false,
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
                    engineDir: "/engines/suisho",
                    options: [
                        { name: "EvalDir", value: "eval", isPath: true },
                        { name: "Threads", value: 4, isPath: false },
                    ],
                },
            ],
        ]),
        extraArgs: dataArgGroups(descriptions[tool], DATA_TOOLS[tool]).extra,
        ...overrides,
    };
}

const draft = (overrides: Partial<DataDraft>): DataDraft => ({ ...emptyDataDraft(), ...overrides });
const build = (tool: string, overrides: Partial<DataDraft>, ctx = context(tool)) =>
    buildDataValues(DATA_TOOLS[tool], draft(overrides), ctx);

describe("教師データの加工の表と実物の引数定義", () => {
    it.each(["rescore_psv", "preprocess_psv"])(
        "%s の内部評価は対応版だけに登録した FV_SCALE を渡す",
        (tool) => {
            const input = { files: ["/in.psv"], output: "/out", nnueId: "plain" };
            for (const fvScale of [0, 14, 32]) {
                const models = new Map([["plain", { ...plain, fvScale }]]);
                const current = build(
                    tool,
                    input,
                    context(tool, { nnues: models, supportsFvScale: true }),
                );
                expect(current.values.fv_scale).toBe(String(fvScale));
                const old = build(
                    tool,
                    input,
                    context(tool, { nnues: models, supportsFvScale: false }),
                );
                expect(old.values.fv_scale).toBeUndefined();
                expect(old.problems.includes("scale_unsupported")).toBe(fvScale !== 0);
            }
        },
    );

    it("教師データの加工の 9 ツールを持つ", () => {
        expect(TOOLS.sort()).toEqual(
            [
                "filter_teacher_data",
                "merge_psv",
                "preprocess_psv",
                "psv_dedup",
                "psv_profile",
                "rescore_psv",
                "shuffle_psv",
                "split_psv",
                "validate_psv",
            ].sort(),
        );
    });

    it.each(TOOLS)("%s: 専用の欄が使う引数は、実物の定義にあり、画面から指定できる", (tool) => {
        const spec = DATA_TOOLS[tool];
        const usable = new Set(activeArgs(descriptions[tool]).map((arg) => arg.id));
        const ids = [
            ...dataOwnedArgs(spec, descriptions[tool]),
            ...spec.settings,
            ...spec.outputExtras,
        ];
        if (spec.input.kind === "list_or_dir") {
            ids.push(spec.input.patternArg);
            if (spec.input.recursiveArg) ids.push(spec.input.recursiveArg);
        }
        if (spec.output.skippedBy) ids.push(spec.output.skippedBy);
        expect(ids.filter((id) => !usable.has(id))).toEqual([]);
    });

    it.each(TOOLS)("%s: 専用の欄と「詳細」を合わせると、指定できる引数を全部扱う", (tool) => {
        const spec = DATA_TOOLS[tool];
        const groups = dataArgGroups(descriptions[tool], spec);
        const covered = new Set([
            ...dataOwnedArgs(spec, descriptions[tool]),
            ...[groups.settings, groups.outputExtras, groups.dirOnly, groups.advanced].flatMap(
                (args) => args.map((arg) => arg.id),
            ),
        ]);
        const missing = activeArgs(descriptions[tool]).filter((arg) => !covered.has(arg.id));
        expect(missing.map((arg) => arg.id)).toEqual([]);
        expect(groups.advanced.every((arg) => arg.ui.section === "advanced")).toBe(true);
    });

    it.each(TOOLS)("%s: 組み立てた values の鍵は、実物の定義にある指定できる引数だけ", (tool) => {
        const usable = new Set(activeArgs(descriptions[tool]).map((arg) => arg.id));
        const variants: Partial<DataDraft>[] = [
            { files: ["/d/a.psv"], output: "/d/out", nnueId: "progress" },
            { inputMode: "dir", dir: "/d/in", output: "/d/out", nnueId: "kingrank" },
            { files: ["/d/a.psv"], output: "/d/out", method: "qsearch", nnueId: "plain" },
            { files: ["/d/a.psv"], output: "/d/out", method: "depth", depth: "3", nnueId: "plain" },
            { files: ["/d/a.psv"], output: "/d/out", method: "engine", nnueId: "progress" },
            { files: ["/d/a.psv"], output: "/d/out", method: "engine", engineId: "reg" },
        ];
        for (const variant of variants) {
            const keys = Object.keys(build(tool, variant).values);
            expect(keys.filter((key) => !usable.has(key))).toEqual([]);
        }
    });
});

describe("buildDataValues", () => {
    it("ファイル 1 つの入力と出力を、そのまま渡す", () => {
        const built = build("shuffle_psv", {
            files: ["/d/a.psv"],
            output: "/d/a-shuffled.psv",
            extra: { chunk_size: "50000000" },
        });
        expect(built).toEqual({
            values: { input: "/d/a.psv", output: "/d/a-shuffled.psv", chunk_size: "50000000" },
            problems: [],
            nnueIds: [],
        });
    });

    it("入力が空・出力が空の必須は、問題として返す", () => {
        expect(build("shuffle_psv", {}).problems).toEqual(["input_empty", "output_empty"]);
        expect(build("merge_psv", { inputMode: "dir" }).problems).toContain("input_empty");
        // 検査と中身の集計は、出力が無くても実行できる。
        expect(build("validate_psv", { files: ["/d/a.psv"] }).problems).toEqual([]);
        expect(build("psv_profile", { files: ["/d/a.psv"] }).problems).toEqual([]);
    });

    it("相対パスは、Rust 側に断られる前に問題として返す", () => {
        expect(build("shuffle_psv", { files: ["a.psv"], output: "out.psv" }).problems).toEqual([
            "input_relative",
            "output_relative",
        ]);
        expect(
            build("rescore_psv", { files: ["/d/a.psv", "data/*.bin"], output: "/d/out" }).problems,
        ).toContain("input_relative");
        expect(
            build("merge_psv", { inputMode: "dir", dir: "in", output: "/d/o.psv" }).problems,
        ).toEqual(["input_relative"]);
    });

    it("カンマ区切りで渡す入力は 1 つの文字列にし、カンマを含むパスは問題にする", () => {
        expect(
            build("merge_psv", { files: ["/d/a.bin", "", "/d/b.bin"], output: "/d/m.psv" }).values,
        ).toEqual({ input: "/d/a.bin,/d/b.bin", output: "/d/m.psv" });
        expect(build("validate_psv", { files: ["/d/a.bin"] }).values).toEqual({ data: "/d/a.bin" });
        expect(build("psv_dedup", { files: ["/d/a,b.bin"], output: "/d/o.psv" }).problems).toEqual([
            "input_comma",
        ]);
    });

    it("フォルダで指すときだけ、読むファイル名と「下のフォルダも探す」を渡す", () => {
        const extra = { pattern: "train_*.bin", recursive: true };
        expect(
            build("merge_psv", { inputMode: "dir", dir: "/d/in", output: "/d/m.psv", extra })
                .values,
        ).toEqual({
            input_dir: "/d/in",
            pattern: "train_*.bin",
            recursive: true,
            output: "/d/m.psv",
        });
        expect(
            build("merge_psv", { files: ["/d/a.bin"], output: "/d/m.psv", extra }).values,
        ).toEqual({
            input: "/d/a.bin",
            output: "/d/m.psv",
        });
    });

    it("繰り返して渡す入力は配列にする (glob はそのまま 1 つの値)", () => {
        expect(
            build("rescore_psv", {
                files: ["/d/t/*.bin", "/d/x.psv"],
                output: "/d/out",
                nnueId: "plain",
            }).values,
        ).toEqual({
            input: ["/d/t/*.bin", "/d/x.psv"],
            output_dir: "/d/out",
            nnue: "/app/nnue/plain.nnue",
        });
        expect(build("psv_profile", { files: ["/d/a.psv", "/d/b.psv"] }).values).toEqual({
            inputs: ["/d/a.psv", "/d/b.psv"],
        });
    });

    it("統計だけ出すときは、出力ファイルを渡さない", () => {
        const built = build("filter_teacher_data", {
            files: ["/d/a.psv"],
            output: "/d/a-filtered.psv",
            extra: { stats_only: true, stats: "/d/a.json" },
        });
        expect(built.values).toEqual({ input: "/d/a.psv", stats_only: true, stats: "/d/a.json" });
        expect(built.problems).toEqual([]);
    });

    describe("評価値の付け直しの評価の方法", () => {
        const base = { files: ["/d/a.psv"], output: "/d/out" };

        it("評価関数だけ: 評価関数と、保存にある振り分けの設定を渡す", () => {
            const built = build("rescore_psv", { ...base, nnueId: "progress" });
            expect(built.values).toEqual({
                input: ["/d/a.psv"],
                output_dir: "/d/out",
                nnue: "/app/nnue/progress.nnue",
                ls_bucket_mode: "progresskpabsq16",
                ls_progress_buckets: "8",
                ls_progress_coeff: "/app/nnue/progress.progress",
            });
            expect(built.nnueIds).toEqual(["progress"]);
            expect(build("rescore_psv", { ...base, nnueId: "kingrank" }).values).toMatchObject({
                ls_bucket_mode: "kingrank9",
            });
            expect(build("rescore_psv", { ...base, nnueId: "kingrank" }).values).not.toHaveProperty(
                "ls_progress_buckets",
            );
        });

        it("静止探索と探索の深さは、どちらか 1 つだけを足す", () => {
            const qsearch = build("rescore_psv", { ...base, nnueId: "plain", method: "qsearch" });
            expect(qsearch.values).toMatchObject({ use_qsearch: true });
            expect(qsearch.values).not.toHaveProperty("search_depth");
            const depth = build("rescore_psv", {
                ...base,
                nnueId: "plain",
                method: "depth",
                depth: "4",
            });
            expect(depth.values).toMatchObject({ search_depth: "4" });
            expect(depth.values).not.toHaveProperty("use_qsearch");
            expect(
                build("rescore_psv", { ...base, nnueId: "plain", method: "depth", depth: "0" })
                    .problems,
            ).toEqual(["depth_invalid"]);
        });

        it("外部の USI エンジン: 同梱のエンジンには評価関数を USI オプションで渡す", () => {
            const built = build("rescore_psv", {
                ...base,
                method: "engine",
                nnueId: "progress",
                engineNodes: "1000",
            });
            expect(built.values).toEqual({
                input: ["/d/a.psv"],
                output_dir: "/d/out",
                engine: "engine:bundled",
                engine_nodes: "1000",
                usi_options: [
                    "EvalFile=/app/nnue/progress.nnue",
                    "LS_BUCKET_MODE=progresskpabsq16",
                    "LS_PROGRESS_BUCKETS=8",
                    "LS_PROGRESS_COEFF=/app/nnue/progress.progress",
                ],
            });
            expect(built.values).not.toHaveProperty("nnue");
            expect(built.nnueIds).toEqual(["progress"]);
        });

        it("外部の USI エンジン: 登録済みのエンジンには保存済みのオプションを全部渡す", () => {
            const built = build("rescore_psv", { ...base, method: "engine", engineId: "reg" });
            expect(built.values).toMatchObject({
                engine: "engine:reg",
                usi_options: ["EvalDir=/engines/suisho/eval", "Threads=4"],
            });
            expect(built.problems).toEqual([]);
            expect(built.nnueIds).toEqual([]);
        });

        it("評価関数が要るのに選んでいない・一覧に無い・まだ読めていないときは問題にする", () => {
            expect(build("rescore_psv", base).problems).toEqual(["nnue_unselected"]);
            expect(build("rescore_psv", { ...base, nnueId: "gone" }).problems).toEqual([
                "nnue_missing",
            ]);
            const waiting = context("rescore_psv", { nnuePaths: new Map() });
            expect(build("rescore_psv", { ...base, nnueId: "plain" }, waiting).problems).toEqual([
                "loading",
            ]);
            const noCoeff = context("rescore_psv", {
                nnuePaths: new Map([
                    ["progress", { nnue_path: "/n/p.nnue", progress_coeff_path: null }],
                ]),
            });
            expect(build("rescore_psv", { ...base, nnueId: "progress" }, noCoeff).problems).toEqual(
                ["coeff_missing"],
            );
        });
    });

    it("前処理は、評価関数を選ばなくても組み立てられる", () => {
        const base = { files: ["/d/a.psv"], output: "/d/a-qsearch.psv" };
        expect(build("preprocess_psv", base)).toMatchObject({
            values: { input: "/d/a.psv", output: "/d/a-qsearch.psv" },
            problems: [],
        });
        expect(build("preprocess_psv", { ...base, nnueId: "kingrank" }).values).toMatchObject({
            nnue: "/app/nnue/kingrank.nnue",
            ls_bucket_mode: "kingrank9",
        });
    });
});

describe("suggestOutput", () => {
    const suggest = (tool: string, overrides: Partial<DataDraft>) =>
        suggestOutput(DATA_TOOLS[tool], draft(overrides));

    it("ファイル 1 つなら、その隣に「元の名前-中身」で置く", () => {
        expect(suggest("shuffle_psv", { files: ["/d/t/gated.psv"] })).toBe(
            "/d/t/gated-shuffled.psv",
        );
        expect(suggest("filter_teacher_data", { files: ["/d/t/a.bin"] })).toBe(
            "/d/t/a-filtered.bin",
        );
        expect(suggest("split_psv", { files: ["/d/t/gated.psv"] })).toBe("/d/t/gated-part");
        expect(suggest("psv_profile", { files: ["/d/t/gated.psv"] })).toBe(
            "/d/t/gated-profile.json",
        );
        expect(suggest("shuffle_psv", { files: ["C:\\d\\gated.psv"] })).toBe(
            "C:\\d\\gated-shuffled.psv",
        );
    });

    it("複数のファイル・フォルダ・glob なら、入力のフォルダの隣に置く", () => {
        expect(suggest("merge_psv", { files: ["/d/t/a_000.bin", "/d/t/a_001.bin"] })).toBe(
            "/d/t-merged.psv",
        );
        expect(suggest("psv_dedup", { inputMode: "dir", dir: "/d/t" })).toBe("/d/t-dedup.psv");
        expect(suggest("rescore_psv", { files: ["/d/t/*.bin"] })).toBe("/d/t-rescored");
        expect(suggest("rescore_psv", { files: ["/d/*/a_*.bin"] })).toBeNull();
        expect(suggest("rescore_psv", { files: ["/d/t/a.psv"] })).toBe("/d/t-rescored");
    });

    it("入力がまだ無い・相対パスのときは提案しない", () => {
        expect(suggest("shuffle_psv", {})).toBeNull();
        expect(suggest("shuffle_psv", { files: ["a.psv"] })).toBeNull();
        expect(suggest("merge_psv", { inputMode: "dir", dir: "" })).toBeNull();
    });
});

describe("dataDraftFromValues", () => {
    const roundTrip = (tool: string, overrides: Partial<DataDraft>) => {
        const ctx = context(tool);
        const original = draft({ outputAuto: false, ...overrides });
        const built = buildDataValues(DATA_TOOLS[tool], original, ctx);
        return { original, restored: dataDraftFromValues(DATA_TOOLS[tool], built.values, ctx) };
    };

    it.each([
        ["shuffle_psv", { files: ["/d/a.psv"], output: "/d/o.psv", extra: { seed: "7" } }],
        ["merge_psv", { files: ["/d/a.bin", "/d/b.bin"], output: "/d/o.psv" }],
        [
            "merge_psv",
            { inputMode: "dir", dir: "/d/in", output: "/d/o.psv", extra: { pattern: "*.psv" } },
        ],
        ["psv_profile", { files: ["/d/a.psv"], output: "/d/p.json", extra: { games: true } }],
        ["rescore_psv", { files: ["/d/*.bin"], output: "/d/o", nnueId: "progress" }],
        ["rescore_psv", { files: ["/d/a"], output: "/d/o", nnueId: "plain", method: "qsearch" }],
        [
            "rescore_psv",
            { files: ["/d/a"], output: "/d/o", nnueId: "plain", method: "depth", depth: "5" },
        ],
        [
            "rescore_psv",
            {
                files: ["/d/a"],
                output: "/d/o",
                nnueId: "kingrank",
                method: "engine",
                engineNodes: "9",
            },
        ],
        ["rescore_psv", { files: ["/d/a"], output: "/d/o", method: "engine", engineId: "reg" }],
        ["preprocess_psv", { files: ["/d/a.psv"], output: "/d/o.psv", nnueId: "plain" }],
    ] as [string, Partial<DataDraft>][])(
        "%s の設定を、組み立てた values から戻せる",
        (tool, overrides) => {
            const { original, restored } = roundTrip(tool, overrides);
            expect(restored).toEqual(original);
        },
    );

    it("出力先の無い values (次の加工への引き継ぎ) は、出力先を提案に任せる", () => {
        const restored = dataDraftFromValues(
            DATA_TOOLS.shuffle_psv,
            { input: "/d/a.psv" },
            context("shuffle_psv"),
        );
        expect(restored).toMatchObject({ files: ["/d/a.psv"], output: "", outputAuto: true });
    });

    it("一覧に無い評価関数は id を保ち、選び直すまで実行させない", () => {
        const ctx = context("rescore_psv");
        const restored = dataDraftFromValues(
            DATA_TOOLS.rescore_psv,
            { input: ["/d/a.psv"], output_dir: "/d/o", nnue: "/elsewhere/other.nnue" },
            ctx,
        );
        expect(restored?.nnueId).toBe("other");
        expect(restored && buildDataValues(DATA_TOOLS.rescore_psv, restored, ctx).problems).toEqual(
            ["nnue_missing"],
        );
        // .nnue でないパスの評価関数も、未選択に戻さない。
        expect(
            dataDraftFromValues(
                DATA_TOOLS.rescore_psv,
                { input: ["/d/a.psv"], output_dir: "/d/o", nnue: "/elsewhere/nn.bin" },
                ctx,
            )?.nnueId,
        ).toBe(MISSING_NNUE);
    });

    it("評価関数が任意のツールでも、消えた評価関数を「使わない」に化けさせない", () => {
        const ctx = context("preprocess_psv");
        const restored = dataDraftFromValues(
            DATA_TOOLS.preprocess_psv,
            { input: "/d/a.psv", output: "/d/o.psv", nnue: "/app/nnue/deleted.nnue" },
            ctx,
        );
        expect(restored?.nnueId).toBe("deleted");
        const built = restored && buildDataValues(DATA_TOOLS.preprocess_psv, restored, ctx);
        expect(built?.problems).toEqual(["nnue_missing"]);
        // 元から評価関数なしの設定は、そのまま評価関数なしで通る。
        const none = dataDraftFromValues(
            DATA_TOOLS.preprocess_psv,
            { input: "/d/a.psv", output: "/d/o.psv" },
            ctx,
        );
        expect(none?.nnueId).toBeNull();
        expect(none && buildDataValues(DATA_TOOLS.preprocess_psv, none, ctx).problems).toEqual([]);
    });

    it("外部でない USI エンジンの設定で消えた評価関数も、id を保つ", () => {
        const restored = dataDraftFromValues(
            DATA_TOOLS.rescore_psv,
            {
                input: ["/d/a.psv"],
                output_dir: "/d/o",
                engine: "engine:bundled",
                usi_options: ["EvalFile=/app/nnue/deleted.nnue"],
            },
            context("rescore_psv"),
        );
        expect(restored).toMatchObject({ method: "engine", nnueId: "deleted" });
    });

    it("もう一度実行では、済んだ分を飛ばすツールの前の出力先を避ける", () => {
        const ctx = context("rescore_psv");
        const values = {
            input: ["/d/shards/a.psv", "/d/shards/b.psv"],
            output_dir: "/d/shards-rescored-static-plain",
            nnue: "/app/nnue/plain.nnue",
        };
        const restored = dataDraftFromValues(DATA_TOOLS.rescore_psv, values, ctx, { rerun: true });
        expect(restored).toMatchObject({
            output: "",
            outputAuto: true,
            avoidOutput: "/d/shards-rescored-static-plain",
        });
        if (!restored) throw new Error("draft is missing");
        const tag = rescoreOutputTag(restored, { nnue: "plain.nnue", engine: null });
        // 提案が前の出力先と重なるので、番号を足す。
        expect(suggestOutput(DATA_TOOLS.rescore_psv, restored, tag)).toBe(
            "/d/shards-rescored-static-plain-2",
        );
        // 条件を変えれば、番号なしで別の名前になる。
        expect(
            suggestOutput(
                DATA_TOOLS.rescore_psv,
                restored,
                rescoreOutputTag(
                    { ...restored, method: "qsearch" },
                    { nnue: "plain.nnue", engine: null },
                ),
            ),
        ).toBe("/d/shards-rescored-qsearch-plain");
        // 同じ出力先を入れ直したら、実行させない (末尾の区切りの有無は同じ場所)。
        for (const output of [values.output_dir, `${values.output_dir}/`]) {
            expect(
                buildDataValues(DATA_TOOLS.rescore_psv, { ...restored, output }, ctx).problems,
            ).toEqual(["output_same_as_previous"]);
        }
        expect(
            buildDataValues(DATA_TOOLS.rescore_psv, { ...restored, output: "/d/other" }, ctx)
                .problems,
        ).toEqual([]);
    });

    it("上書きできるツールも別の名前を提案し、元の名前は手入力できる", () => {
        const restored = dataDraftFromValues(
            DATA_TOOLS.shuffle_psv,
            { input: "/d/a.psv", output: "/d/o.psv" },
            context("shuffle_psv"),
            { rerun: true },
        );
        expect(restored).toMatchObject({
            output: "",
            outputAuto: true,
            avoidOutput: "/d/o.psv",
        });
        if (!restored) throw new Error("draft is missing");
        expect(suggestOutput(DATA_TOOLS.shuffle_psv, restored)).toBe("/d/a-shuffled.psv");
        expect(build("shuffle_psv", { ...restored, output: "/d/o.psv" }).problems).toEqual([]);
    });

    it("この画面で表せない指定は null にする", () => {
        const ctx = context("merge_psv");
        expect(
            dataDraftFromValues(DATA_TOOLS.merge_psv, { input: "/a", input_dir: "/d" }, ctx),
        ).toBeNull();
        expect(
            dataDraftFromValues(DATA_TOOLS.merge_psv, { input: "/a", bogus: "1" }, ctx),
        ).toBeNull();
        expect(
            dataDraftFromValues(
                DATA_TOOLS.shuffle_psv,
                { input: ["/a", "/b"] },
                context("shuffle_psv"),
            ),
        ).toBeNull();
        expect(
            dataDraftFromValues(
                DATA_TOOLS.rescore_psv,
                { input: ["/a"], engine: "/usr/bin/engine" },
                context("rescore_psv"),
            ),
        ).toBeNull();
    });
});

describe("rescoreOutputTag", () => {
    const base = draft({ nnueId: "plain" });
    const names = { nnue: "base 1536.nnue", engine: "Suisho5 (登録)" };

    it("評価の方法・深さ・評価関数の呼び名で変わる", () => {
        expect(rescoreOutputTag(base, names)).toBe("rescored-static-base-1536");
        expect(rescoreOutputTag({ ...base, method: "qsearch" }, names)).toBe(
            "rescored-qsearch-base-1536",
        );
        expect(rescoreOutputTag({ ...base, method: "depth", depth: "9" }, names)).toBe(
            "rescored-d9-base-1536",
        );
        expect(rescoreOutputTag({ ...base, method: "depth", depth: "" }, names)).toBe(
            "rescored-depth-base-1536",
        );
        expect(rescoreOutputTag(base, { nnue: "other.nnue", engine: null })).toBe(
            "rescored-static-other",
        );
        expect(rescoreOutputTag({ ...base, nnueId: null }, { nnue: null, engine: null })).toBe(
            "rescored-static",
        );
    });

    it("USI エンジンでは、同梱なら評価関数、登録したエンジンならその呼び名とノード数を入れる", () => {
        expect(rescoreOutputTag({ ...base, method: "engine", engineNodes: "100000" }, names)).toBe(
            "rescored-engine-n100000-base-1536",
        );
        expect(
            rescoreOutputTag(
                { ...base, method: "engine", engineId: "reg", engineNodes: "" },
                names,
            ),
        ).toBe("rescored-Suisho5");
    });
});

describe("nextUses", () => {
    const plan = (kind: "file" | "dir" | "prefix", path: string) => ({
        inputs: [],
        inputs_truncated: false,
        outputs: [{ path, kind, exists: false, on_existing: "overwrite" }],
        temp_dirs: [],
        estimated_memory_bytes: null,
        estimated_output_bytes: null,
        estimated_temp_bytes: null,
    });
    const artifact = (path: string, complete = true) => ({ role: "output", path, complete });

    it("シャッフルの出力は、検査・分割の順に勧める", () => {
        const uses = nextUses(artifact("/d/o.psv"), plan("file", "/d/o.psv"), "shuffle_psv");
        expect(uses.slice(0, 2).map((use) => use.toolName)).toEqual(["validate_psv", "split_psv"]);
        expect(uses.map((use) => use.toolName)).toContain("rescore_psv");
        expect(uses[0].values).toEqual({ data: "/d/o.psv" });
    });

    it("元のツールが表に無ければ、検査・シャッフルの順に勧める", () => {
        const uses = nextUses(artifact("/d/o.psv"), null, "gensfen");
        expect(uses.slice(0, 2).map((use) => use.toolName)).toEqual([
            "validate_psv",
            "shuffle_psv",
        ]);
    });

    it("書きかけの出力・集計・分割の名前の先頭は、次の加工に渡さない", () => {
        expect(nextUses(artifact("/d/o.psv", false), null)).toEqual([]);
        expect(nextUses({ role: "report", path: "/d/o.json", complete: true }, null)).toEqual([]);
        expect(nextUses(artifact("/d/part"), plan("prefix", "/d/part"))).toEqual([]);
        expect(
            nextUses(artifact("/d/out"), plan("dir", "/d/out")).map((use) => use.toolName),
        ).toEqual(["validate_psv", "merge_psv", "psv_dedup"]);
    });
});

describe("nextInputValues", () => {
    it("ファイルの成果物は、どの加工の入力にもできる", () => {
        const file = { path: "/d/o.psv", isDir: false };
        expect(nextInputValues(DATA_TOOLS.shuffle_psv, file)).toEqual({ input: "/d/o.psv" });
        expect(nextInputValues(DATA_TOOLS.psv_profile, file)).toEqual({ inputs: ["/d/o.psv"] });
        expect(nextInputValues(DATA_TOOLS.validate_psv, file)).toEqual({ data: "/d/o.psv" });
        expect(
            nextInputValues(DATA_TOOLS.psv_dedup, { path: "/d/a,b.psv", isDir: false }),
        ).toBeNull();
    });

    it("フォルダの成果物は、フォルダを読める加工にだけ渡す", () => {
        const dir = { path: "/d/out", isDir: true };
        expect(nextInputValues(DATA_TOOLS.merge_psv, dir)).toEqual({ input_dir: "/d/out" });
        expect(nextInputValues(DATA_TOOLS.shuffle_psv, dir)).toBeNull();
        expect(nextInputValues(DATA_TOOLS.rescore_psv, dir)).toBeNull();
    });
});
