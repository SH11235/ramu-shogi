import { describe, expect, it } from "vitest";
import { activeArgs } from "./formModel";
import fixtures from "./preview/describeFixtures.json";
import { argText } from "./toolCatalog";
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
        const arg = activeArgs(descriptions.tournament).find((item) => item.id === "cpu_affinity");
        expect(arg).toBeDefined();
        if (!arg) return;
        expect(argText("tournament", arg)).toEqual({
            label: "--cpu-affinity",
            help: arg.help,
            cli: true,
        });
    });
});
