import { describe, expect, it } from "vitest";
import { resolveTools } from "./toolList";
import type { ToolSummary } from "./types";

function tool(name: string, source: "bundled" | "external", available = true): ToolSummary {
    return {
        id: `${source}:${name}`,
        name,
        source,
        available,
        unavailable_reason: available ? null : "schema mismatch",
        about: null,
        capabilities: {
            validate_only: true,
            job_status_file: true,
            job_stop_file: true,
            resume: { mode: "none", args: [] },
        },
        rshogi_commit: null,
        features: [],
    };
}

const ids = (tools: ToolSummary[]) => tools.map((item) => item.id);

describe("resolveTools", () => {
    const both = [tool("gensfen", "bundled"), tool("gensfen", "external")];

    it("同じ名前が両方にあれば、既定では同梱を並べる", () => {
        expect(ids(resolveTools(both, { prefer_external: [] }))).toEqual(["bundled:gensfen"]);
        expect(ids(resolveTools(both, null))).toEqual(["bundled:gensfen"]);
    });

    it("設定で選んだ名前だけ外部を並べる", () => {
        expect(ids(resolveTools(both, { prefer_external: ["gensfen"] }))).toEqual([
            "external:gensfen",
        ]);
    });

    it("選んだ外部の版が使えなければ同梱を並べる", () => {
        const tools = [tool("gensfen", "bundled"), tool("gensfen", "external", false)];
        expect(ids(resolveTools(tools, { prefer_external: ["gensfen"] }))).toEqual([
            "bundled:gensfen",
        ]);
    });

    it("目的の表の順に並べ、表に無い名前は後ろへ送る", () => {
        const tools = [
            tool("custom_tool", "external"),
            tool("shuffle_psv", "bundled"),
            tool("tournament", "bundled"),
        ];
        expect(ids(resolveTools(tools, null))).toEqual([
            "bundled:tournament",
            "bundled:shuffle_psv",
            "external:custom_tool",
        ]);
    });
});
