import { describe, expect, it } from "vitest";
import type { ToolDescribe } from "../api";
import fixtures from "./describeFixtures.json";
import { PREVIEW_SCENES } from "./scenes";

const descriptions = fixtures as unknown as Record<string, ToolDescribe>;

const unknownIds = (tool: string, values: Record<string, unknown>): string[] => {
    const real = new Set(descriptions[tool]?.command.args.map((arg) => arg.id) ?? []);
    return Object.keys(values).filter((id) => !real.has(id));
};

describe("見本の場面", () => {
    it.each(Object.keys(PREVIEW_SCENES))(
        "%s: 設定の値は、実物の引数定義にある id だけを使う",
        (name) => {
            const scene = PREVIEW_SCENES[name];
            if (scene.view.mode === "tool-form") {
                const tool = scene.view.toolId.replace(/^[a-z]+:/, "");
                expect(unknownIds(tool, scene.view.values)).toEqual([]);
            }
            for (const job of scene.fake.jobs ?? []) {
                expect(unknownIds(job.detail.tool_name, job.detail.request.values)).toEqual([]);
            }
        },
    );
});
