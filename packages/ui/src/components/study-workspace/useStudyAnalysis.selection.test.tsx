import type { NnueSelection } from "@shogi/app-core";
import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { DecidedNnueSelections } from "../shogi-match/hooks/useNnueManager";
import type { EngineOption } from "../shogi-match/types";
import { createTestStudy } from "./study-test-support";
import { buildStudyViewTree } from "./studyView";
import { useStudyAnalysis } from "./useStudyAnalysis";

const RAMU: NnueSelection = { presetKey: "ramu", nnueId: null };

const mocks = vi.hoisted(() => ({
    decide: [] as Array<(selections: DecidedNnueSelections) => void>,
    ensureMatchNnue: vi.fn(async (_selections: NnueSelection[]) => false),
}));

vi.mock("../shogi-match/hooks/useNnueManager", () => ({
    useNnueManager: () => ({
        analysisNnueSelection: RAMU,
        setAnalysisNnueSelection: vi.fn(),
        analysisNnueId: null,
        nnueList: [],
        isNnueListLoading: false,
        presetConfigs: [],
        resolveNnue: vi.fn(async () => null),
        waitForNnueSelection: () =>
            new Promise<DecidedNnueSelections>((resolve) => {
                mocks.decide.push(resolve);
            }),
    }),
}));

vi.mock("../shogi-match/hooks/useMatchNnueDownload", () => ({
    useMatchNnueDownload: () => ({
        presets: [],
        ensureMatchNnue: mocks.ensureMatchNnue,
        cancel: vi.fn(),
    }),
}));

const engineOption: EngineOption = {
    id: "wasm",
    label: "内蔵エンジン",
    kind: "internal",
    createClient: () => {
        throw new Error("エンジンは作らない");
    },
};

describe("useStudyAnalysis の AI の選択待ち", () => {
    it("選択を待つ間に中止して始め直すと、ダウンロードの確認は新しい要求で 1 回だけ開く", async () => {
        const { doc } = createTestStudy();
        const { tree } = buildStudyViewTree(doc, null);
        const { result } = renderHook(() =>
            useStudyAnalysis({
                doc,
                tree,
                engineOptions: [engineOption],
                manifestUrl: "/presets.json",
                engine: { kind: "wasm", name: "rshogi", version: "0.8.1", appVersion: "1.2.3" },
                onApplyOps: () => undefined,
                setMessage: () => {},
            }),
        );

        let first: Promise<void> = Promise.resolve();
        let second: Promise<void> = Promise.resolve();
        await act(async () => {
            first = result.current.controller.startDeep(doc.tree.rootId);
        });
        await act(async () => {
            await result.current.controller.cancel();
        });
        await act(async () => {
            second = result.current.controller.startDeep(doc.tree.rootId);
        });
        expect(mocks.decide).toHaveLength(2);

        const decided = { sente: RAMU, gote: RAMU, analysis: RAMU };
        await act(async () => {
            for (const resolve of mocks.decide) resolve(decided);
            await first;
            await second;
        });
        expect(mocks.ensureMatchNnue).toHaveBeenCalledTimes(1);
        expect(mocks.ensureMatchNnue).toHaveBeenCalledWith([RAMU]);
    });

    it("設定の画面で簡易 AI を選び直して始めた全体の解析は、自動の選択を待たない", async () => {
        mocks.decide.length = 0;
        mocks.ensureMatchNnue.mockClear();
        const { doc } = createTestStudy();
        const { tree } = buildStudyViewTree(doc, null);
        const { result } = renderHook(() =>
            useStudyAnalysis({
                doc,
                tree,
                engineOptions: [engineOption],
                manifestUrl: "/presets.json",
                engine: { kind: "wasm", name: "rshogi", version: "0.8.1", appVersion: "1.2.3" },
                onApplyOps: () => undefined,
                setMessage: () => {},
            }),
        );
        const MATERIAL: NnueSelection = { presetKey: null, nnueId: null };
        const { form } = result.current.controller;
        await act(async () => {
            await result.current.controller.startFull({
                draft: {
                    settings: form.settings,
                    engineId: form.engineId,
                    nnueSelection: MATERIAL,
                    nnueChosen: true,
                },
            });
        });
        expect(mocks.decide).toHaveLength(0);
        expect(mocks.ensureMatchNnue).toHaveBeenCalledWith([MATERIAL]);
    });
});
