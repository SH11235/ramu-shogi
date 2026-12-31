import { createDefaultNnueSelection, type NnueMeta } from "@shogi/app-core";
import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// プリセット一覧。既定は取得済み（選択の自動修正が動く状態）で、テストごとに入れ替える。
const DEFAULT_PRESETS = [
    { config: { presetKey: "coco", displayName: "COCO" } },
    { config: { presetKey: "ramu", displayName: "RAMU" } },
];
const presetState = vi.hoisted(() => ({
    presets: [] as unknown[],
    isLoading: false,
    hasFetchedPresets: true,
    hasLoadedPresets: true,
}));
vi.mock("../../../hooks/usePresetManager", () => ({
    usePresetManager: () => ({ ...presetState, isConfigured: true }),
}));

// 端末にある AI。テストごとに入れ替える。
const storage = vi.hoisted(() => ({ nnueList: [] as unknown[] }));
vi.mock("../../../hooks/useNnueStorage", () => ({
    useNnueStorage: () => ({
        nnueList: storage.nnueList,
        isLoading: false,
        refreshList: async () => {},
    }),
}));

const { useNnueManager } = await import("./useNnueManager");

const MATERIAL = { presetKey: null, nnueId: null };

const renderManager = () =>
    renderHook(() =>
        useNnueManager({
            defaultNnueSelection: createDefaultNnueSelection("ramu"),
            manifestUrl: "https://example.test/nnue/manifest.json",
            restartEngineForNnue: async () => {},
        }),
    );

describe("useNnueManager: 解析用の AI の選択", () => {
    beforeEach(() => {
        localStorage.clear();
        storage.nnueList = [];
        Object.assign(presetState, {
            presets: DEFAULT_PRESETS,
            isLoading: false,
            hasFetchedPresets: true,
            hasLoadedPresets: true,
        });
    });

    it("初めての訪問（保存済みの選択なし）でも、利用者が選んだ「簡易AI（駒得）」が既定へ戻らない", async () => {
        const { result } = renderManager();
        expect(result.current.analysisNnueSelection).toMatchObject({
            presetKey: "ramu",
            nnueId: null,
        });

        await act(() => result.current.setAnalysisNnueSelection(MATERIAL));
        expect(result.current.analysisNnueSelection).toEqual(MATERIAL);
        expect(JSON.parse(localStorage.getItem("shogi:analysisNnueSelection") ?? "null")).toEqual(
            MATERIAL,
        );
    });

    it("対局用の選択の扱いは変えていない（保存なしの駒得は、従来どおり既定の AI へ移る）", async () => {
        const { result } = renderManager();
        expect(result.current.analysisNnueSelection.presetKey).toBe("ramu");
        act(() => result.current.setSenteNnueSelection(MATERIAL));
        await waitFor(() => expect(result.current.senteNnueSelection.presetKey).toBe("ramu"));
    });
});

const COCO_LOCAL: NnueMeta = {
    id: "coco-1",
    displayName: "COCO",
    originalFileName: "coco.nnue",
    size: 1,
    contentHashSha256: "hash",
    source: "preset",
    presetKey: "coco",
    createdAt: 0,
    verified: true,
    fvScale: 14,
};
const RAMU_LOCAL: NnueMeta = {
    ...COCO_LOCAL,
    id: "ramu-1",
    displayName: "RAMU",
    presetKey: "ramu",
};
const ADDED_LOCAL: NnueMeta = {
    ...COCO_LOCAL,
    id: "added-1",
    displayName: "追加した AI",
    source: "user-uploaded",
    presetKey: undefined,
};

describe("useNnueManager: 配布 AI の版が 2 つあるとき", () => {
    it("一覧の並び順に関わらず、新しい版で解析する", () => {
        const older = { ...RAMU_LOCAL, id: "older", releasedAt: "2025-01-01", createdAt: 2 };
        const newer = { ...RAMU_LOCAL, id: "newer", releasedAt: "2026-01-01", createdAt: 1 };
        for (const list of [
            [older, newer],
            [newer, older],
        ]) {
            localStorage.clear();
            storage.nnueList = list;
            Object.assign(presetState, { presets: DEFAULT_PRESETS });
            const { result, unmount } = renderManager();
            expect(result.current.analysisNnueId).toBe("newer");
            unmount();
        }
    });
});

const COCO = { presetKey: "coco", nnueId: null };
const RAMU = { presetKey: "ramu", nnueId: null };
const stored = (key: string) => JSON.parse(localStorage.getItem(key) ?? "null");

describe("useNnueManager: 自動で決めた選択だけ、端末にある AI へ替える", () => {
    beforeEach(() => {
        localStorage.clear();
        storage.nnueList = [COCO_LOCAL];
        Object.assign(presetState, {
            presets: DEFAULT_PRESETS,
            isLoading: false,
            hasFetchedPresets: true,
            hasLoadedPresets: true,
        });
    });

    it("初めて開いたとき、既定の RAMU が端末に無く COCO があれば、対局・解析とも COCO にする", async () => {
        const { result } = renderManager();
        await waitFor(() => expect(result.current.senteNnueSelection).toMatchObject(COCO));
        expect(result.current.goteNnueSelection).toMatchObject(COCO);
        expect(result.current.analysisNnueSelection).toMatchObject(COCO);
        // 自動で決めた値という印は、選択と同じ保存値に入る。
        expect(stored("shogi:goteNnueSelection")).toEqual({ ...COCO, auto: true });
    });

    it("以前の版で保存した選択（印なし）は、端末に無い RAMU でもそのまま使う", async () => {
        localStorage.setItem("shogi:goteNnueSelection", JSON.stringify(RAMU));
        const { result } = renderManager();
        await waitFor(() => expect(result.current.senteNnueSelection).toMatchObject(COCO));
        expect(result.current.goteNnueSelection).toEqual(RAMU);
        expect(stored("shogi:goteNnueSelection")).toEqual(RAMU);
    });

    it("自動で決めた印のある RAMU は、COCO へ替える", async () => {
        localStorage.setItem("shogi:goteNnueSelection", JSON.stringify({ ...RAMU, auto: true }));
        const { result } = renderManager();
        await waitFor(() => expect(result.current.goteNnueSelection).toMatchObject(COCO));
    });

    it("FV_SCALE が未設定の AI しか無ければ、RAMU のまま（使えない AI を既定にしない）", async () => {
        storage.nnueList = [{ ...COCO_LOCAL, fvScale: undefined }];
        const { result } = renderManager();
        const decided = await result.current.waitForNnueSelection();
        expect(decided.gote).toMatchObject(RAMU);
        expect(result.current.goteNnueSelection).toMatchObject(RAMU);
    });

    it("利用者が RAMU を選んだら、端末に無くても次に開いたときも RAMU のまま", async () => {
        const { result } = renderManager();
        await waitFor(() => expect(result.current.goteNnueSelection).toMatchObject(COCO));
        act(() => result.current.handleGoteNnueSelectionChange(RAMU));
        expect(stored("shogi:goteNnueSelection")).toEqual(RAMU);

        const remounted = renderManager();
        await remounted.result.current.waitForNnueSelection();
        expect(remounted.result.current.goteNnueSelection).toEqual(RAMU);
        expect(remounted.result.current.senteNnueSelection).toMatchObject(COCO);
    });

    it("開始の処理は、自動の選択が決まって画面に反映されてから、その選択を受け取る", async () => {
        const { result } = renderManager();
        const decided = await result.current.waitForNnueSelection();
        expect(decided.sente).toMatchObject(COCO);
        expect(result.current.senteNnueSelection).toMatchObject(COCO);
    });

    it("配布一覧から消えた自動の RAMU は、一覧の先頭への補正と重ねずに COCO へ替え、開始の待ちも解く", async () => {
        localStorage.setItem("shogi:goteNnueSelection", JSON.stringify({ ...RAMU, auto: true }));
        Object.assign(presetState, {
            presets: [
                { config: { presetKey: "new", displayName: "NEW" } },
                { config: { presetKey: "coco", displayName: "COCO" } },
            ],
            isLoading: true,
            hasFetchedPresets: false,
            hasLoadedPresets: false,
        });
        const { result, rerender } = renderManager();
        const waiting = result.current.waitForNnueSelection(["gote"]);

        Object.assign(presetState, {
            isLoading: false,
            hasFetchedPresets: true,
            hasLoadedPresets: true,
        });
        rerender();
        const decided = await waiting;
        expect(decided.gote).toMatchObject(COCO);
        expect(result.current.goteNnueSelection).toMatchObject(COCO);
        expect(stored("shogi:goteNnueSelection")).toEqual({ ...COCO, auto: true });
    });

    it("自動で決める値を使わない開始は、一覧の取得を待たない", async () => {
        localStorage.setItem("shogi:goteNnueSelection", JSON.stringify(RAMU));
        Object.assign(presetState, {
            isLoading: true,
            hasFetchedPresets: false,
            hasLoadedPresets: false,
        });
        const { result } = renderManager();
        const decided = await result.current.waitForNnueSelection(["gote"]);
        expect(decided.gote).toEqual(RAMU);
    });

    it("配布一覧を取得できなかったときも、保存済みの選択を駒得に替えず、自動の RAMU は端末にある COCO にする", async () => {
        localStorage.setItem("shogi:goteNnueSelection", JSON.stringify(COCO));
        localStorage.setItem("shogi:senteNnueSelection", JSON.stringify({ ...RAMU, auto: true }));
        Object.assign(presetState, {
            presets: [],
            isLoading: false,
            hasFetchedPresets: true,
            hasLoadedPresets: false,
        });
        const { result } = renderManager();
        const decided = await result.current.waitForNnueSelection();
        expect(decided.gote).toEqual(COCO);
        expect(decided.sente).toMatchObject(COCO);
        expect(stored("shogi:goteNnueSelection")).toEqual(COCO);
    });

    it.each([
        { name: "保存済みの RAMU", nnueList: [RAMU_LOCAL, COCO_LOCAL], expected: RAMU },
        { name: "代わりの COCO", nnueList: [COCO_LOCAL], expected: COCO },
    ])("配布一覧の通信が返らなくても、$name ですぐ始められる", async ({ nnueList, expected }) => {
        storage.nnueList = nnueList;
        Object.assign(presetState, {
            presets: [],
            isLoading: true,
            hasFetchedPresets: false,
            hasLoadedPresets: false,
        });
        const { result } = renderManager();
        const decided = await result.current.waitForNnueSelection(["sente", "gote"]);
        expect(decided.sente).toMatchObject(expected);
        expect(decided.gote).toMatchObject(expected);
    });

    it("自動で選んだ追加の AI が使えなくなったら、端末にある使える AI に選び直す", async () => {
        storage.nnueList = [{ ...ADDED_LOCAL, fvScale: undefined }, COCO_LOCAL];
        localStorage.setItem(
            "shogi:goteNnueSelection",
            JSON.stringify({ presetKey: null, nnueId: "added-1", auto: true }),
        );
        const { result } = renderManager();
        const decided = await result.current.waitForNnueSelection(["gote"]);
        expect(decided.gote).toMatchObject(COCO);
        expect(stored("shogi:goteNnueSelection")).toEqual({ ...COCO, auto: true });
    });

    it("利用者が選んだ追加の AI は、使えなくなってもそのまま残す", async () => {
        storage.nnueList = [{ ...ADDED_LOCAL, fvScale: undefined }, COCO_LOCAL];
        const added = { presetKey: null, nnueId: "added-1" };
        localStorage.setItem("shogi:goteNnueSelection", JSON.stringify(added));
        const { result } = renderManager();
        const decided = await result.current.waitForNnueSelection();
        expect(decided.gote).toEqual(added);
        expect(stored("shogi:goteNnueSelection")).toEqual(added);
    });
});
