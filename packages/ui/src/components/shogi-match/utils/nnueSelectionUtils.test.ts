import type { NnueMeta, PresetConfig } from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import {
    buildNnueOptions,
    isSameNnueSelection,
    NNUE_VALUE_PREFIX,
    parseNnueSelectionValue,
    preferLocalNnueSelection,
    toNnueSelectionValue,
    toOptionValue,
} from "./nnueSelectionUtils";

describe("nnueSelectionUtils", () => {
    describe("buildNnueOptions", () => {
        const mockPresets: PresetConfig[] = [
            {
                presetKey: "ramu",
                displayName: "らむ",
                description: "らむNNUE",
                url: "https://example.com/ramu.bin",
                sha256: "abc123",
                size: 1000000,
                license: "MIT",
                releasedAt: "2024-01-01",
                recommendedFvScale: 16,
            },
            {
                presetKey: "tanuki",
                displayName: "たぬき",
                description: "たぬきNNUE",
                url: "https://example.com/tanuki.bin",
                sha256: "def456",
                size: 2000000,
                license: "MIT",
                releasedAt: "2024-01-01",
                recommendedFvScale: 24,
            },
        ];

        const mockNnueList: NnueMeta[] = [
            {
                id: "preset-ramu-id",
                displayName: "らむ",
                originalFileName: "ramu.bin",
                size: 1000000,
                contentHashSha256: "abc123",
                source: "preset",
                presetKey: "ramu",
                createdAt: Date.now(),
                verified: true,
            },
            {
                id: "custom-nnue-id",
                displayName: "カスタムNNUE",
                originalFileName: "custom.bin",
                size: 500000,
                contentHashSha256: "xyz789",
                source: "user-uploaded",
                createdAt: Date.now(),
                verified: true,
            },
        ];

        it("プリセット＋カスタムNNUEから選択肢を構築", () => {
            const options = buildNnueOptions({
                presets: mockPresets,
                nnueList: mockNnueList,
            });

            expect(options).toHaveLength(3);
            expect(options[0]).toEqual({
                type: "preset",
                key: "ramu",
                label: "らむ", // DL済みなので (要DL) なし
            });
            expect(options[1]).toEqual({
                type: "preset",
                key: "tanuki",
                label: "たぬき (要DL)", // 未DLなので (要DL) あり
            });
            expect(options[2]).toEqual({
                type: "custom",
                key: "custom-nnue-id",
                label: "カスタムNNUE",
            });
        });

        it("DL済みプリセットにはラベルに(要DL)なし", () => {
            const options = buildNnueOptions({
                presets: mockPresets,
                nnueList: mockNnueList,
            });

            const ramuOption = options.find((o) => o.key === "ramu");
            expect(ramuOption?.label).toBe("らむ");
            expect(ramuOption?.label).not.toContain("(要DL)");
        });

        it("未DLプリセットにはラベルに(要DL)あり", () => {
            const options = buildNnueOptions({
                presets: mockPresets,
                nnueList: mockNnueList,
            });

            const tanukiOption = options.find((o) => o.key === "tanuki");
            expect(tanukiOption?.label).toBe("たぬき (要DL)");
        });

        it("プリセット空の場合はカスタムのみ", () => {
            const options = buildNnueOptions({
                presets: [],
                nnueList: mockNnueList,
            });

            expect(options).toHaveLength(1);
            expect(options[0].type).toBe("custom");
        });

        it("nnueList空の場合はプリセットのみ（全て要DL）", () => {
            const options = buildNnueOptions({
                presets: mockPresets,
                nnueList: [],
            });

            expect(options).toHaveLength(2);
            expect(options.every((o) => o.label.includes("(要DL)"))).toBe(true);
        });

        it("両方undefinedの場合は空配列", () => {
            const options = buildNnueOptions({
                presets: undefined,
                nnueList: undefined,
            });

            expect(options).toHaveLength(0);
        });

        it("isNnueListLoading=trueの場合は(要DL)を付けない", () => {
            const options = buildNnueOptions({
                presets: mockPresets,
                nnueList: [], // 空でも読み込み中なら (要DL) を付けない
                isNnueListLoading: true,
            });

            expect(options).toHaveLength(2);
            // 読み込み中なので (要DL) が付かない
            expect(options.every((o) => !o.label.includes("(要DL)"))).toBe(true);
            expect(options[0].label).toBe("らむ");
            expect(options[1].label).toBe("たぬき");
        });

        it("isNnueListLoading=falseの場合は通常通り(要DL)を付ける", () => {
            const options = buildNnueOptions({
                presets: mockPresets,
                nnueList: [],
                isNnueListLoading: false,
            });

            expect(options).toHaveLength(2);
            // 読み込み完了で空なので全て (要DL) が付く
            expect(options.every((o) => o.label.includes("(要DL)"))).toBe(true);
        });
    });

    describe("toNnueSelectionValue", () => {
        it("preset選択 → preset:key", () => {
            expect(
                toNnueSelectionValue({
                    presetKey: "ramu",
                    nnueId: null,
                }),
            ).toBe("preset:ramu");
        });

        it("custom選択 → custom:id", () => {
            expect(
                toNnueSelectionValue({
                    presetKey: null,
                    nnueId: "abc123",
                }),
            ).toBe("custom:abc123");
        });

        it("両方nullの場合 → material", () => {
            expect(
                toNnueSelectionValue({
                    presetKey: null,
                    nnueId: null,
                }),
            ).toBe("material");
        });

        it("undefined → material", () => {
            expect(toNnueSelectionValue(undefined)).toBe("material");
        });

        it("presetKeyが優先される（両方設定されている場合）", () => {
            expect(
                toNnueSelectionValue({
                    presetKey: "ramu",
                    nnueId: "abc123",
                }),
            ).toBe("preset:ramu");
        });
    });

    describe("parseNnueSelectionValue", () => {
        it("preset:key → {presetKey, nnueId:null}", () => {
            expect(parseNnueSelectionValue("preset:ramu")).toEqual({
                presetKey: "ramu",
                nnueId: null,
            });
        });

        it("custom:id → {presetKey:null, nnueId}", () => {
            expect(parseNnueSelectionValue("custom:abc123")).toEqual({
                presetKey: null,
                nnueId: "abc123",
            });
        });

        it("material → {presetKey:null, nnueId:null}", () => {
            expect(parseNnueSelectionValue("material")).toEqual({
                presetKey: null,
                nnueId: null,
            });
        });

        it("不明な値 → {presetKey:null, nnueId:null}", () => {
            expect(parseNnueSelectionValue("unknown")).toEqual({
                presetKey: null,
                nnueId: null,
            });
        });

        it("空文字列 → {presetKey:null, nnueId:null}", () => {
            expect(parseNnueSelectionValue("")).toEqual({
                presetKey: null,
                nnueId: null,
            });
        });
    });

    describe("toOptionValue", () => {
        it("preset型のオプション", () => {
            expect(
                toOptionValue({
                    type: "preset",
                    key: "ramu",
                    label: "らむ",
                }),
            ).toBe("preset:ramu");
        });

        it("custom型のオプション", () => {
            expect(
                toOptionValue({
                    type: "custom",
                    key: "abc123",
                    label: "カスタム",
                }),
            ).toBe("custom:abc123");
        });
    });

    describe("NNUE_VALUE_PREFIX", () => {
        it("定数が正しく定義されている", () => {
            expect(NNUE_VALUE_PREFIX.MATERIAL).toBe("material");
            expect(NNUE_VALUE_PREFIX.PRESET).toBe("preset:");
            expect(NNUE_VALUE_PREFIX.CUSTOM).toBe("custom:");
        });
    });
});

const localMeta = (overrides: Partial<NnueMeta>): NnueMeta => ({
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

describe("preferLocalNnueSelection（まだ選んでいないときの AI）", () => {
    const RAMU = { presetKey: "ramu", nnueId: null };
    const presetKeys = ["coco", "ramu"];
    const coco = localMeta({ id: "coco-1", source: "preset", presetKey: "coco" });
    const ramu = localMeta({ id: "ramu-1", source: "preset", presetKey: "ramu" });
    const added = localMeta({ id: "added-1" });

    it("既定の配布 AI が端末にあれば、そのまま使う", () => {
        expect(preferLocalNnueSelection(RAMU, { nnueList: [coco, ramu], presetKeys })).toBe(RAMU);
    });

    it("既定の配布 AI が無く、ほかの配布 AI があれば、配布一覧の順で端末にあるものを使う", () => {
        expect(preferLocalNnueSelection(RAMU, { nnueList: [added, coco], presetKeys })).toEqual({
            presetKey: "coco",
            nnueId: null,
        });
    });

    it("配布 AI が 1 つも無ければ、追加した AI の先頭を使う", () => {
        expect(preferLocalNnueSelection(RAMU, { nnueList: [added], presetKeys })).toEqual({
            presetKey: null,
            nnueId: "added-1",
        });
    });

    it("振り分け方式が未設定の LayerStacks は読み込めないので選ばない", () => {
        const unready = localMeta({
            id: "ls-1",
            format: {
                architecture: "LayerStacks",
                l1Dimension: 1536,
                l2Dimension: 16,
                l3Dimension: 64,
                activation: "CReLU",
                versionHeader: "",
            },
        });
        expect(preferLocalNnueSelection(RAMU, { nnueList: [unready], presetKeys })).toBe(RAMU);
        expect(preferLocalNnueSelection(RAMU, { nnueList: [unready, added], presetKeys })).toEqual({
            presetKey: null,
            nnueId: "added-1",
        });
    });

    it("FV_SCALE が未設定の AI は、対局を始められないので選ばない", () => {
        const unset = localMeta({ id: "unset-1", fvScale: undefined });
        expect(preferLocalNnueSelection(RAMU, { nnueList: [unset], presetKeys })).toBe(RAMU);
        expect(preferLocalNnueSelection(RAMU, { nnueList: [unset, added], presetKeys })).toEqual({
            presetKey: null,
            nnueId: "added-1",
        });
    });

    it("配布 AI は、解決するときと同じ最新の版で使えるかを確かめる", () => {
        const oldUsable = localMeta({
            id: "c-old",
            source: "preset",
            presetKey: "coco",
            createdAt: 1,
        });
        const newUnset = localMeta({
            id: "c-new",
            source: "preset",
            presetKey: "coco",
            createdAt: 2,
            fvScale: undefined,
        });
        expect(
            preferLocalNnueSelection(RAMU, { nnueList: [oldUsable, newUnset, added], presetKeys }),
        ).toEqual({ presetKey: null, nnueId: "added-1" });
    });

    it("端末に何も無ければ、既定の配布 AI のまま（ダウンロードを案内する）", () => {
        expect(preferLocalNnueSelection(RAMU, { nnueList: [], presetKeys })).toBe(RAMU);
    });

    it("追加した AI が使えない（FV_SCALE 未設定）なら、使える配布 AI に替える", () => {
        const unset = localMeta({ id: "unset-1", fvScale: undefined });
        expect(
            preferLocalNnueSelection(
                { presetKey: null, nnueId: "unset-1" },
                { nnueList: [unset, coco], presetKeys },
            ),
        ).toEqual({ presetKey: "coco", nnueId: null });
    });

    it("使える駒得・追加した AI の選択は変えない", () => {
        const material = { presetKey: null, nnueId: null };
        expect(preferLocalNnueSelection(material, { nnueList: [coco], presetKeys })).toBe(material);
        const custom = { presetKey: null, nnueId: "added-1" };
        expect(preferLocalNnueSelection(custom, { nnueList: [coco, added], presetKeys })).toBe(
            custom,
        );
    });
});

describe("isSameNnueSelection", () => {
    it("配布 AI はキーで、追加した AI は ID で比べる", () => {
        expect(
            isSameNnueSelection(
                { presetKey: "ramu", nnueId: null },
                { presetKey: "ramu", nnueId: "x" },
            ),
        ).toBe(true);
        expect(
            isSameNnueSelection({ presetKey: null, nnueId: "a" }, { presetKey: null, nnueId: "b" }),
        ).toBe(false);
        expect(
            isSameNnueSelection(
                { presetKey: "coco", nnueId: null },
                { presetKey: "ramu", nnueId: null },
            ),
        ).toBe(false);
    });
});
