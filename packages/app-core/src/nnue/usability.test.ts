import { describe, expect, it } from "vitest";
import type { NnueMeta } from "./types";
import { findNnueMetaProblem, latestPresetMeta } from "./usability";

const meta = (overrides: Partial<NnueMeta>): NnueMeta => ({
    id: "id",
    displayName: "AI",
    originalFileName: "ai.nnue",
    size: 1,
    contentHashSha256: "hash",
    source: "user-uploaded",
    createdAt: 0,
    verified: true,
    fvScale: 16,
    ...overrides,
});

describe("findNnueMetaProblem", () => {
    it("FV_SCALE が設定済みなら使える", () => {
        expect(findNnueMetaProblem(meta({}))).toBeNull();
    });

    it("FV_SCALE が未設定なら使えない", () => {
        expect(findNnueMetaProblem(meta({ fvScale: undefined }))?.message).toContain("FV_SCALE");
    });

    it("振り分け方式が未設定の LayerStacks は使えない", () => {
        const layerStacks = meta({
            format: {
                architecture: "LayerStacks",
                l1Dimension: 1536,
                l2Dimension: 16,
                l3Dimension: 64,
                activation: "CReLU",
                versionHeader: "",
            },
        });
        expect(findNnueMetaProblem(layerStacks)?.message).toContain("振り分け方式");
        if (!layerStacks.format) throw new Error("形式が未設定です");
        layerStacks.format.embeddedRouting = true;
        expect(findNnueMetaProblem(layerStacks)).toBeNull();
    });
});

describe("latestPresetMeta", () => {
    it("同じ配布 AI のうち、最後に保存した版を返す", () => {
        const older = meta({ id: "old", source: "preset", presetKey: "coco", createdAt: 1 });
        const newer = meta({ id: "new", source: "preset", presetKey: "coco", createdAt: 2 });
        const other = meta({ id: "x", source: "preset", presetKey: "ramu", createdAt: 3 });
        expect(latestPresetMeta([older, newer, other], "coco")?.id).toBe("new");
        expect(latestPresetMeta([older], "ramu")).toBeNull();
    });
});
