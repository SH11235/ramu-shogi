import { describe, expect, it } from "vitest";
import { activeArgs } from "./formModel";
import fixtures from "./preview/describeFixtures.json";
import { argDefaultWord, argShownWith, argText } from "./toolCatalog";
import type { ToolDescription } from "./types";

const descriptions = fixtures as unknown as Record<string, ToolDescription>;

describe("引数のラベル", () => {
    // ツールが実際に出した引数定義を写してある 2 本で確かめる
    it.each(["shuffle_psv", "tournament"])(
        "%s の「基本」の節の引数は、全部文言の表にある",
        (tool) => {
            const basics = activeArgs(descriptions[tool]).filter(
                (arg) => arg.ui.section === "basic",
            );
            expect(basics.length).toBeGreaterThan(0);
            const missing = basics.filter((arg) => argText(tool, arg).cli).map((arg) => arg.id);
            expect(missing).toEqual([]);
        },
    );

    it("表に無い引数は CLI の名前と help をそのまま出す", () => {
        const arg = activeArgs(descriptions.gensfen).find((item) => item.id === "network_delay");
        expect(arg).toBeDefined();
        if (!arg) return;
        expect(argText("gensfen", arg)).toEqual({
            label: "--network-delay",
            help: arg.help,
            cli: true,
        });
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
        const byoyomi = activeArgs(descriptions.tournament).find((item) => item.id === "byoyomi");
        if (!byoyomi) throw new Error("byoyomi is missing");
        expect(argDefaultWord("tournament", byoyomi)).toBe("使わない");
    });
});
