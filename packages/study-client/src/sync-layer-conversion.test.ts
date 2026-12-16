import {
    buildStudyLayerSpecV2,
    STUDY_DEEP_DEPTH,
    STUDY_DEEP_TIME_MS,
    type StudyLayer,
    type StudyLayerSpec,
    studyAiKey,
    studyLayerId,
} from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import { selectLegacyLayerConversion, studyLayerConversionReply } from "./sync-layer-conversion";

function legacyLayer(fvScale: number, deep = false) {
    const spec: StudyLayerSpec = {
        version: 1,
        engine: { kind: "wasm", name: "rshogi", version: "0.8.1" },
        evaluation: { nnueSha256: null, fvScale, progressSha256: null, layerStacks: null },
        limits: {
            timeMs: deep ? STUDY_DEEP_TIME_MS : 1000,
            depth: deep ? STUDY_DEEP_DEPTH : 15,
            nodes: null,
        },
        multiPv: 1,
        rules: { variant: "standard" },
    };
    return {
        id: studyLayerId(spec),
        spec,
        display: { label: "評価関数・時間" },
        results: {},
    } satisfies StudyLayer;
}

describe("selectLegacyLayerConversion", () => {
    it("未変換の選択中の AI を優先し、設定と表示を変換操作に反映する", () => {
        const first = legacyLayer(1);
        const wanted = legacyLayer(2, true);
        const layers = [first, wanted];
        expect(selectLegacyLayerConversion(layers, studyAiKey(wanted), new Set())).toEqual({
            type: "convertLayer",
            from: wanted.id,
            mode: "read",
            display: { label: "評価関数" },
        });
        expect(layers).toEqual([first, wanted]);
    });

    it("変換済みとスキップ済みを除き、候補があれば元の並び順を使う", () => {
        const first = legacyLayer(10);
        const picked = legacyLayer(20);
        const later = legacyLayer(30);
        const original = legacyLayer(40);
        const convertedSpec = buildStudyLayerSpecV2(original.spec);
        const converted = {
            ...original,
            id: studyLayerId(convertedSpec),
            spec: convertedSpec,
            aliases: {},
        } satisfies StudyLayer;
        const layers = [converted, first, picked, later];
        expect(
            selectLegacyLayerConversion(layers, studyAiKey(picked), new Set([picked.id])),
        ).toEqual({
            type: "convertLayer",
            from: first.id,
            mode: "full",
            display: { label: "評価関数" },
        });
        expect(selectLegacyLayerConversion(layers, studyAiKey(converted), new Set())).toMatchObject(
            {
                from: first.id,
            },
        );
        expect(
            selectLegacyLayerConversion(layers, null, new Set([first.id, picked.id, later.id])),
        ).toBeNull();
    });
});

describe("studyLayerConversionReply", () => {
    it.each([
        [true, 200, false, "applied"],
        [true, 200, true, "applied"],
        [false, 409, false, "refresh-conflict"],
        [false, 409, true, "retry"],
        [false, 400, false, "skip"],
        [false, 422, false, "skip"],
        [false, 429, false, "skip"],
        [false, 499, true, "skip"],
        [false, 500, false, "retry"],
        [false, 503, true, "retry"],
        [false, 0, false, "retry"],
    ] as const)("ok=%s status=%s refreshed=%s → %s", (ok, status, refreshed, outcome) => {
        expect(studyLayerConversionReply({ ok, status }, refreshed)).toBe(outcome);
    });
});
