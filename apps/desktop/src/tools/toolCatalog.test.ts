import {
    activeTranslator,
    createTranslator,
    loadCatalog,
    setActiveTranslator,
    t,
} from "@shogi/i18n";
import { describe, expect, it } from "vitest";
import type { ToolDescribe } from "./api";
import { activeArgs, isSupportedArg } from "./formModel";
import fixtures from "./preview/describeFixtures.json";
import {
    argDefaultWord,
    argHint,
    argShownWith,
    argText,
    argUnitLabel,
    catalogArgIds,
    TOOL_ORDER,
} from "./toolCatalog";

// ツールが `--describe-json` で実際に出した引数定義 (最初の対象の 12 ツール)。
const descriptions = fixtures as unknown as Record<string, ToolDescribe>;
const TOOLS = Object.keys(descriptions);
const OPEN_SECTIONS = ["basic", "io", "engine", "time"];

const argOf = (tool: string, id: string) => {
    const arg = descriptions[tool].command.args.find((item) => item.id === id);
    if (!arg) throw new Error(`${tool} has no ${id}`);
    return arg;
};

describe("文言の表と実物の引数定義", () => {
    it("最初の対象の 12 ツールを全部持つ", () => {
        expect(TOOLS).toHaveLength(12);
        expect([...TOOL_ORDER].sort()).toEqual([...TOOLS].sort());
    });

    it.each(TOOLS)("%s: 表が使う引数の id は、全部実物の定義にある", (tool) => {
        const real = new Set(descriptions[tool].command.args.map((arg) => arg.id));
        expect(catalogArgIds(tool).filter((id) => !real.has(id))).toEqual([]);
    });

    it.each(TOOLS)(
        "%s: 開いて並べる節 (基本・入出力・エンジン・時間) の引数は、全部ラベルを持つ",
        (tool) => {
            const missing = activeArgs(descriptions[tool])
                .filter((arg) => OPEN_SECTIONS.includes(arg.ui.section))
                .filter((arg) => argText(tool, arg).cli)
                .map((arg) => arg.id);
            expect(missing).toEqual([]);
        },
    );

    it.each(TOOLS)(
        "%s: 画面から指定させない引数と、この build で使えない引数は並べない",
        (tool) => {
            const shown = activeArgs(descriptions[tool]);
            expect(shown.filter((arg) => arg.ui.gui !== "allowed").map((arg) => arg.id)).toEqual(
                [],
            );
            expect(shown.filter((arg) => !arg.available).map((arg) => arg.id)).toEqual([]);
            expect(shown.filter((arg) => !isSupportedArg(arg)).map((arg) => arg.id)).toEqual([]);
            const shownIds = new Set(shown.map((arg) => arg.id));
            const hidden = descriptions[tool].command.args.filter(
                (arg) => arg.ui.gui === "blocked" || arg.ui.gui === "internal",
            );
            expect(hidden.filter((arg) => shownIds.has(arg.id))).toEqual([]);
        },
    );

    it("入力や復旧用のデータを消す引数・lock を外す引数・エンジンに任意の引数を足す引数は出ない", () => {
        const shown = (tool: string) => activeArgs(descriptions[tool]).map((arg) => arg.id);
        expect(shown("shuffle_psv")).not.toContain("delete_input_after_pass1");
        expect(shown("shuffle_psv")).not.toContain("force");
        expect(shown("rescore_psv")).not.toContain("delete_input");
        expect(shown("gensfen")).not.toContain("force_unlock");
        expect(shown("gensfen")).not.toContain("engine_args");
        expect(shown("gensfen")).not.toContain("resume");
    });
});

describe("引数のラベル", () => {
    it("英語では同時対局数とスレッド数を別々に単複に分ける", async () => {
        const source = activeTranslator();
        try {
            setActiveTranslator(createTranslator("en", await loadCatalog("en")));
            expect(argUnitLabel("games", 1)).toBe("game");
            expect(argUnitLabel("threads", 1)).toBe("thread");
            expect(
                t("desktop.toolsMatch.cpuSummary", { total: 1, concurrency: 1, threads: 1 }),
            ).toBe("1 thread (1 game × 1 thread)");
            expect(
                t("desktop.toolsMatch.cpuSummary", { total: 2, concurrency: 1, threads: 2 }),
            ).toBe("2 threads (1 game × 2 threads)");
        } finally {
            setActiveTranslator(source);
        }
    });
    it("表に無い引数は CLI の名前と help をそのまま出す", () => {
        const arg = { ...argOf("gensfen", "network_delay"), id: "brand_new", long: "brand-new" };
        expect(argText("gensfen", arg)).toEqual({
            label: "--brand-new",
            help: arg.help,
            cli: true,
        });
    });

    it("12 ツールの、画面に並ぶ引数の全部にラベルがある (CLI の名前と help を出さない)", () => {
        const missing = TOOLS.flatMap((tool) =>
            activeArgs(descriptions[tool])
                .filter((arg) => argText(tool, arg).cli)
                .map((arg) => `${tool}.${arg.id}`),
        );
        expect(missing).toEqual([]);
    });

    it("対局評価と対局結果の集計は、全部の引数にラベルがある (CLI の名前と交互に並べない)", () => {
        for (const tool of ["tournament", "analyze_selfplay"]) {
            const missing = activeArgs(descriptions[tool])
                .filter((arg) => argText(tool, arg).cli)
                .map((arg) => arg.id);
            expect(missing).toEqual([]);
        }
    });

    it("SPRT の仮説などは、親のスイッチを入れるまで並べない引数として持つ", () => {
        expect(argShownWith("tournament", "sprt_nelo1")).toBe("sprt");
        expect(argShownWith("tournament", "games")).toBeNull();
    });

    it("番兵の既定値は、意味の言葉で見せる", () => {
        expect(argDefaultWord("tournament", argOf("tournament", "byoyomi"))).toBe("使わない");
        expect(argDefaultWord("rescore_psv", argOf("rescore_psv", "threads"))).toBe("自動");
    });

    it("引数定義に既定値が載らないが、ツールの中に既定を持つ引数も、既定の言葉を見せる", () => {
        for (const id of ["native", "keep_tt", "startpos_no_repeat", "dedup_hash_size"]) {
            const arg = argOf("gensfen", id);
            expect(arg.default).toBeNull();
            expect(argDefaultWord("gensfen", arg)).not.toBeNull();
        }
        expect(argDefaultWord("gensfen", argOf("gensfen", "native"))).toBe("有効");
        expect(argDefaultWord("gensfen", argOf("gensfen", "keep_tt"))).toBe("無効");
    });

    it("glob を書ける入力は、相対パスの例でなく絶対パスの書き方を案内する", () => {
        const input = argOf("rescore_psv", "input");
        expect(input.ui.format_hint).toBe("data/*.bin");
        expect(argHint("rescore_psv", input)).toContain("/data/teachers/*.bin");
        expect(argHint("split_psv", argOf("split_psv", "bytes_per_file"))).toBe("例: 4GB");
    });

    it("評価値の引数には単位を添えない", () => {
        expect(argOf("filter_teacher_data", "score_abs_max").ui.unit).toBe("cp");
        expect(argUnitLabel("cp")).toBeNull();
        expect(argUnitLabel("records")).toBe("局面");
    });
});
