import type { KifuEval, KifuTree, PositionService, StudyDocument } from "@shogi/app-core";
import { createInitialPositionState, setPositionServiceFactory } from "@shogi/app-core";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createStudyFromKifuTree } from "../../study-workspace/studyEntry";
import { DEFAULT_PASS_RIGHTS_SETTINGS } from "../types";
import { normalizeEvalToSentePerspective } from "../utils/branchTreeUtils";
import { formatEval, MATE_WITHOUT_PLY } from "../utils/kifFormat";
import { importKifuText } from "../utils/kifuImport";
import type { FinishedMatch } from "./useBoardState";
import { useImportedKifuPlayers } from "./useImportedKifuPlayers";
import { type ReviewRecordInfo, useKifuImportExport } from "./useKifuImportExport";
import type { UseKifuNavigationResult } from "./useKifuNavigation";
import { useKifuTextImport } from "./useKifuTextImport";

/**
 * `useKifuImportExport` は React フックを内部で使わない factory なので、テストから
 * 直接呼び出して `importSfen` の `initialReview.moveData` スレッディングを検証する。
 *
 * ここで固定したいのは「wire (先手視点) の評価値が符号そのままで `normalized: true`
 * として棋譜に保存され、奇数 ply でも偶数 ply でも符号反転しない」ことと、
 * 「手数不明の詰みが evalMate のまま流れる」「elapsedMs が保持される」こと。
 */

const setupMockPositionService = (
    replayMovesStrict = vi.fn(async (_sfen: string, moves: string[]) => ({
        applied: moves,
        error: undefined as string | undefined,
    })),
) => {
    setPositionServiceFactory(
        () =>
            ({
                getInitialBoard: async () => createInitialPositionState(),
                parseSfen: async () => createInitialPositionState(),
                boardToSfen: async () => "startpos",
                getLegalMoves: async () => [],
                replayMovesStrict,
            }) as unknown as PositionService,
    );
};

interface LoadedMove {
    move: string;
    options?: { elapsedMs?: number; eval?: KifuEval };
}

const makeHarness = (
    record?: ReviewRecordInfo,
    localResult?: FinishedMatch,
    startSfen = "startpos",
) => {
    const loadedMoves: LoadedMove[] = [];
    const mutate = vi.fn();
    const setIsPaused = vi.fn();
    const abortPendingStart = vi.fn();
    const loadTree = vi.fn((tree: KifuTree) => {
        for (const { usiMove, elapsedMs, eval: evaluation } of tree.nodes.values()) {
            if (usiMove !== null)
                loadedMoves.push({ move: usiMove, options: { elapsedMs, eval: evaluation } });
        }
    });
    const navigation = {
        loadTree,
        state: { currentPly: 0, totalPly: 0 },
    } as unknown as UseKifuNavigationResult;

    const { handleCopyKif, importSfen, importKif, importTree } = useKifuImportExport({
        record,
        localResult,
        navigation,
        passRightsSettings: DEFAULT_PASS_RIGHTS_SETTINGS,
        clearLegalCache: mutate,
        resetClocks: mutate,
        kifMoves: [],
        boardHistory: [],
        sides: { sente: { role: "human" }, gote: { role: "human" } },
        startSfen,
        setLastMove: mutate,
        setSelection: mutate,
        setMessage: mutate,
        setPositionReady: mutate,
        setBasePosition: mutate,
        setStartSfen: mutate,
        setInitialBoard: mutate,
        setLastAddedBranchInfo: mutate,
        setIsEditMode: mutate,
        setIsMatchRunning: mutate,
        setIsPaused,
        abortPendingStart,
    });

    return {
        handleCopyKif,
        importSfen,
        importKif,
        importTree,
        loadedMoves,
        mutate,
        setIsPaused,
        abortPendingStart,
        loadTree,
    };
};

describe("観戦のKIF出力", () => {
    it("元対局の先後と開始・終了日時を保存する", () => {
        const { handleCopyKif } = makeHarness({
            senteName: "先手の棋士",
            goteName: "後手の棋士",
            startedAtMs: new Date(2025, 0, 3, 10, 2, 3).getTime(),
            endedAtMs: new Date(2025, 0, 3, 10, 18, 0).getTime(),
        });
        const text = handleCopyKif();
        expect(text).toContain("先手：先手の棋士");
        expect(text).toContain("後手：後手の棋士");
        expect(text).toContain("開始日時：2025/01/03 10:02:03");
        expect(text).toContain("終了日時：2025/01/03 10:18:00");
    });

    it("記録された終局語と勝者を棋譜の末尾に出す", () => {
        const text = makeHarness({
            ending: { specialMove: "投了", summary: "後手の勝ち" },
        }).handleCopyKif();
        expect(text).toContain("投了");
        expect(text).toContain("まで0手で後手の勝ち");
        expect(makeHarness({}).handleCopyKif()).not.toContain("まで0手");
    });

    it("後手番開始のローカル対局で後手が投了すると先手勝ちを記録する", () => {
        const startSfen = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1";
        const result: FinishedMatch = {
            startSfen,
            moves: [],
            winner: "sente",
            reason: { kind: "resignation", loser: "gote" },
            totalMoves: 0,
        };
        const text = makeHarness(undefined, result, startSfen).handleCopyKif();
        expect(text).toContain("1 投了");
        expect(text).toContain("まで0手で先手の勝ち");
        expect(makeHarness(undefined, result).handleCopyKif()).not.toContain("投了");
    });

    it("開始時刻や対局者が不明な観戦棋譜に、操作時刻やローカル対局者を補わない", () => {
        const text = makeHarness({ endedAtMs: Number.NaN }).handleCopyKif();
        expect(text).not.toContain("開始日時");
        expect(text).not.toContain("終了日時");
        expect(text).not.toContain("人間");
        expect(makeHarness().handleCopyKif()).toContain("先手：人間");
    });
});

describe("importSfen: initialReview.moveData スレッディング", () => {
    beforeEach(() => {
        setupMockPositionService();
    });

    it.each([
        [0, 0],
        [1, 1],
        [99, 2],
    ])("観戦中のカーソル %i を保った木を一度だけ渡す", async (gotoPly, expected) => {
        const { importSfen, loadTree } = makeHarness();
        await importSfen("startpos", ["7g7f", "3c3d"], { gotoPly });
        expect(loadTree).toHaveBeenCalledTimes(1);
        const [[tree]] = loadTree.mock.calls;
        expect(tree.nodes.size).toBe(3);
        expect(tree.nodes.get(tree.currentNodeId)?.ply).toBe(expected);
    });

    it("開く手を関数で渡すと、取り込む棋譜の準備ができてから決める", async () => {
        const { importSfen, loadTree } = makeHarness();
        let ply = 2;
        const importing = importSfen("startpos", ["7g7f", "3c3d"], { gotoPly: () => ply });
        ply = 1;
        await importing;
        const [[tree]] = loadTree.mock.calls;
        expect(tree.nodes.get(tree.currentNodeId)?.ply).toBe(1);
    });

    it("先手視点 eval を normalized:true で 棋譜に保存する (奇数/偶数 ply とも符号反転しない)", async () => {
        const { importSfen, loadedMoves } = makeHarness();
        await importSfen("startpos", ["7g7f", "3c3d"], {
            moveData: [
                { evalCp: 120, elapsedMs: 3000 }, // ply1 (奇数=先手)
                { evalCp: -80, elapsedMs: 7000 }, // ply2 (偶数=後手)
            ],
        });

        expect(loadedMoves).toHaveLength(2);
        // 符号そのまま + normalized:true (KIF インポートと同じ扱い)
        expect(loadedMoves[0].options).toEqual({
            elapsedMs: 3000,
            eval: { scoreCp: 120, scoreMate: undefined, normalized: true },
        });
        expect(loadedMoves[1].options).toEqual({
            elapsedMs: 7000,
            eval: { scoreCp: -80, scoreMate: undefined, normalized: true },
        });

        // end-to-end: navigation が normalized:true をそのまま先手視点表示に流す
        // (奇数 ply でも偶数 ply でも符号が変わらないのが回帰ポイント)
        expect(normalizeEvalToSentePerspective(loadedMoves[0].options?.eval, 1)).toEqual({
            evalCp: 120,
            evalMate: undefined,
        });
        expect(normalizeEvalToSentePerspective(loadedMoves[1].options?.eval, 2)).toEqual({
            evalCp: -80,
            evalMate: undefined,
        });
    });

    it("手数不明の詰みは evalMate のまま流し、詰み手数を捏造しない", async () => {
        const { importSfen, loadedMoves } = makeHarness();
        await importSfen("startpos", ["7g7f", "3c3d"], {
            moveData: [{ evalMate: MATE_WITHOUT_PLY }, { evalMate: -MATE_WITHOUT_PLY }],
        });
        expect(loadedMoves[0].options?.eval).toEqual({
            scoreCp: undefined,
            scoreMate: MATE_WITHOUT_PLY,
            normalized: true,
        });
        expect(loadedMoves[1].options?.eval).toEqual({
            scoreCp: undefined,
            scoreMate: -MATE_WITHOUT_PLY,
            normalized: true,
        });
        expect(formatEval(undefined, loadedMoves[0].options?.eval?.scoreMate)).toBe("☗詰み");
        expect(formatEval(undefined, loadedMoves[1].options?.eval?.scoreMate)).toBe("☖詰み");
    });

    it("実 mate は手数付きのまま analysis/kifu 表示まで維持される", async () => {
        const { importSfen, loadedMoves } = makeHarness();
        await importSfen("startpos", ["7g7f", "3c3d"], {
            moveData: [{ evalMate: 5 }, { evalMate: -7 }],
        });
        expect(normalizeEvalToSentePerspective(loadedMoves[0].options?.eval, 1)).toEqual({
            evalCp: undefined,
            evalMate: 5,
        });
        expect(normalizeEvalToSentePerspective(loadedMoves[1].options?.eval, 2)).toEqual({
            evalCp: undefined,
            evalMate: -7,
        });
        expect(formatEval(undefined, loadedMoves[0].options?.eval?.scoreMate)).toBe("☗詰み5手");
        expect(formatEval(undefined, loadedMoves[1].options?.eval?.scoreMate)).toBe("☖詰み7手");
    });

    it("moveData が undefined の手は eval なしで 保存する (後方互換)", async () => {
        const { importSfen, loadedMoves } = makeHarness();
        await importSfen("startpos", ["7g7f", "3c3d"], {
            moveData: [undefined, { evalCp: 50 }],
        });
        // 1 手目: moveData 無し → eval/elapsedMs とも undefined
        expect(loadedMoves[0].options).toEqual({ elapsedMs: undefined, eval: undefined });
        // 2 手目: index 対応が保たれ eval が付く
        expect(loadedMoves[1].options?.eval).toEqual({
            scoreCp: 50,
            scoreMate: undefined,
            normalized: true,
        });
    });

    it("moveData 省略時も従来どおり eval なしで取り込む", async () => {
        const { importSfen, loadedMoves } = makeHarness();
        await importSfen("startpos", ["7g7f"]);
        expect(loadedMoves[0].options).toEqual({ elapsedMs: undefined, eval: undefined });
    });
});

describe("棋譜の貼り付け", () => {
    it.each([
        "position startpos moves 7g7f 7g7f",
        "手数----指手---------消費時間--\n1 ７六歩(77)\n2 ７六歩(77)",
    ])("途中に不正手がある棋譜を反映せず、入力を保持する", async (text) => {
        const replay = vi.fn(async (_sfen: string, _moves: string[]) => ({
            applied: ["7g7f"],
            error: "2 手目は不正です",
        }));
        setupMockPositionService(replay);
        const harness = makeHarness();
        const { result } = renderHook(() => {
            const { importSfenFromPanel, importKifFromPanel } = useImportedKifuPlayers(harness);
            return useKifuTextImport({
                onImportSfen: importSfenFromPanel,
                onImportKif: importKifFromPanel,
            });
        });

        act(() => result.current.handleInputChange(text));
        await act(() => result.current.handleImport());

        expect(replay).toHaveBeenCalledWith(expect.any(String), ["7g7f", "7g7f"], {});
        expect(harness.mutate).not.toHaveBeenCalled();
        expect(harness.loadedMoves).toEqual([]);
        expect(result.current.error).toContain("2 手目（☖同　(77)）を適用できません");
        expect(result.current.success).toBe(false);
        expect(result.current.inputValue).toBe(text);
    });

    it("初期検討局面の取り込みでは、適用できる所まで進める", async () => {
        const replay = vi.fn();
        setupMockPositionService(replay);
        const { importSfen, loadedMoves } = makeHarness();

        await importSfen("startpos", ["7g7f", "7g7f"]);

        expect(replay).not.toHaveBeenCalled();
        expect(loadedMoves.map(({ move }) => move)).toEqual(["7g7f"]);
    });
});

describe("変化つき KIF の棋譜読込", () => {
    const kif = [
        "1 ７六歩(77)",
        "2 ３四歩(33) +",
        "**評価値=60",
        "",
        "変化：2手",
        "2 ８四歩(83)",
        "**評価値=-80",
        "*別の応手",
    ].join("\n");

    it("本譜の末尾を表示し、研究ノートに渡す木に分岐と注記を残す", async () => {
        setupMockPositionService();
        const harness = makeHarness();
        const { result } = renderHook(() => useImportedKifuPlayers(harness));

        await importKifuText(kif, {
            onImportKif: result.current.importKifFromPanel,
            onImportSfen: result.current.importSfenFromPanel,
        });

        const [[tree]] = harness.loadTree.mock.calls;
        const root = tree.nodes.get(tree.rootId);
        const first = tree.nodes.get(root?.children[0] ?? "");
        const branches = first?.children.map((id) => tree.nodes.get(id));
        expect(tree.nodes.size).toBe(4);
        expect(tree.currentNodeId).toBe(first?.children[0]);
        expect(branches).toMatchObject([
            { usiMove: "3c3d", eval: { normalized: true, scoreCp: 60 } },
            { usiMove: "8c8d", comment: "別の応手", eval: { normalized: true, scoreCp: -80 } },
        ]);

        const createStudy = vi.fn(async (_doc: StudyDocument) => {});
        await createStudyFromKifuTree(
            tree,
            {},
            {
                sync: { createStudy, getSession: () => null, findLocalByOrigin: async () => null },
            },
        );
        const [[doc]] = createStudy.mock.calls;
        expect(Object.values(doc.tree.nodes)).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    usiMove: "3c3d",
                    source: expect.objectContaining({
                        score: { kind: "cp", value: 60 },
                    }),
                }),
                expect.objectContaining({
                    usiMove: "8c8d",
                    comment: "別の応手",
                    source: expect.objectContaining({
                        score: { kind: "cp", value: -80 },
                    }),
                }),
            ]),
        );
    });

    it("変化に指せない手があれば棋譜を置き換えない", async () => {
        setupMockPositionService(
            vi.fn(async (_sfen, moves) =>
                moves.at(-1) === "8c8d"
                    ? { applied: moves.slice(0, -1), error: "指せない手です" }
                    : { applied: moves, error: undefined },
            ),
        );
        const harness = makeHarness();
        await expect(
            importKifuText(kif, {
                onImportKif: harness.importKif,
                onImportSfen: harness.importSfen,
            }),
        ).rejects.toThrow("2 手目（☖8四歩(83)）を適用できません");
        expect(harness.loadTree).not.toHaveBeenCalled();
        expect(harness.mutate).not.toHaveBeenCalled();
    });
});

it("棋譜を読み込むと、指しかけの対局も、準備中の対局の開始も終える", async () => {
    const sfen = makeHarness();
    await sfen.importSfen("startpos", ["7g7f"]);
    expect(sfen.setIsPaused.mock.calls).toEqual([[false]]);
    expect(sfen.abortPendingStart).toHaveBeenCalledOnce();

    const tree = makeHarness();
    tree.importTree(sfen.loadTree.mock.calls[0][0]);
    expect(tree.setIsPaused.mock.calls).toEqual([[false]]);
    expect(tree.abortPendingStart).toHaveBeenCalledOnce();
});
