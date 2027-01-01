import { describe, expect, it } from "vitest";
import type { NnueMeta } from "./types";
import { comparePresetVersions, findNnueMetaProblem, latestPresetMeta } from "./usability";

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

    it("古い版を後から保存していても、新しい版を選ぶ", () => {
        const newer = meta({
            id: "new",
            source: "preset",
            presetKey: "coco",
            createdAt: 1,
            listedAt: "2026-02-01T00:00:00Z",
        });
        const older = meta({ ...newer, id: "old", createdAt: 2, listedAt: "2026-01-01T00:00:00Z" });
        expect(latestPresetMeta([older, newer], "coco")?.id).toBe("new");
        expect(latestPresetMeta([newer, older], "coco")?.id).toBe("new");
    });

    it("新旧も保存の時刻も決められない 2 つでも、並び順に関わらず同じ版を選ぶ", () => {
        const a = meta({ id: "a", source: "preset", presetKey: "coco", createdAt: 1 });
        const b = meta({ id: "b", source: "preset", presetKey: "coco", createdAt: 1 });
        expect(latestPresetMeta([a, b], "coco")).toBe(latestPresetMeta([b, a], "coco"));
    });
});

describe("comparePresetVersions", () => {
    it("載っていた一覧の更新日時を先に比べ、無ければリリース日で比べる", () => {
        const january = { listedAt: "2026-01-01T00:00:00Z", releasedAt: "2026-03-01" };
        const february = { listedAt: "2026-02-01T00:00:00Z", releasedAt: "2026-01-01" };
        expect(comparePresetVersions(january, february)).toBeLessThan(0);
        expect(comparePresetVersions(february, january)).toBeGreaterThan(0);
        expect(comparePresetVersions({ releasedAt: january.releasedAt }, february)).toBeGreaterThan(
            0,
        );
    });

    it("リリース日で決められなければ、載っていた一覧の分からない版を古いとみなす", () => {
        const listed = { listedAt: "2026-01-01T00:00:00Z", releasedAt: "2026-01-01" };
        for (const unlisted of [{ releasedAt: "2026-01-01" }, {}, { listedAt: "unknown" }]) {
            expect(comparePresetVersions(listed, unlisted)).toBeGreaterThan(0);
            expect(comparePresetVersions(unlisted, listed)).toBeLessThan(0);
        }
    });

    it.each([
        [{}, { releasedAt: "2026-01-01" }],
        [{ releasedAt: "2026-01-01" }, { releasedAt: "2026-01-01" }],
        [{ releasedAt: "unknown" }, { releasedAt: "2026-01-01" }],
        [{ listedAt: "2026-01-01T00:00:00Z" }, { listedAt: "2026-01-01T00:00:00Z" }],
    ])("決められないときは、どちらとも言わない: %j %j", (a, b) => {
        expect(comparePresetVersions(a, b)).toBeNull();
    });
});
