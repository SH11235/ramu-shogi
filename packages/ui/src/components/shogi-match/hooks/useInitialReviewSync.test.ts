import { applyMoveWithState, createInitialPositionState } from "@shogi/app-core";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
    applyReviewMoveDataDiff,
    getInitialReviewSyncMode,
    stringifyReviewMoveData,
    useInitialReviewSync,
} from "./useInitialReviewSync";
import type { ReviewMoveEval } from "./useKifuImportExport";
import { useKifuNavigation } from "./useKifuNavigation";

describe("initialReview sync", () => {
    it("moveData key は NaN と ±Infinity を区別して直列化する", () => {
        expect(
            stringifyReviewMoveData([
                { evalMate: Number.POSITIVE_INFINITY },
                { evalMate: Number.NEGATIVE_INFINITY },
                { evalCp: Number.NaN },
            ]),
        ).toBe('[{"evalMate":"Infinity"},{"evalMate":"-Infinity"},{"evalCp":null}]');
    });

    it("指し手が増えた場合は import 経路、moveData のみ変わった場合は差分適用経路を選ぶ", () => {
        const loaded = {
            sfen: "startpos",
            movesKey: "7g7f",
            moveDataKey: "[null]",
        };

        expect(getInitialReviewSyncMode(loaded, loaded)).toBe("skip");
        expect(
            getInitialReviewSyncMode(loaded, {
                ...loaded,
                movesKey: "7g7f 3c3d",
            }),
        ).toBe("import");
        expect(
            getInitialReviewSyncMode(loaded, {
                ...loaded,
                moveDataKey: '[{"evalCp":100}]',
            }),
        ).toBe("diff");
    });

    it("コメント到着時は importSfen 相当を呼ばず、既存 ply へ差分適用する", () => {
        const calls: Array<{
            ply: number;
            update: { elapsedMs?: number; scoreCp?: number; scoreMate?: number };
            usiMove?: string;
        }> = [];
        const navigation = {
            updateMoveEvalAtPly: (
                ply: number,
                update: { elapsedMs?: number; scoreCp?: number; scoreMate?: number } | undefined,
                options?: { usiMove?: string },
            ): "applied" | "preserved" | "missing" => {
                if (!update) return "preserved";
                calls.push({ ply, update, usiMove: options?.usiMove });
                return "applied";
            },
        };

        applyReviewMoveDataDiff(
            navigation,
            ["7g7f", "3c3d"],
            [{ evalCp: 111, elapsedMs: 1000 }],
            [{ evalCp: 123, elapsedMs: 1000 }, { evalMate: Number.POSITIVE_INFINITY }],
        );

        expect(calls).toEqual([
            {
                ply: 1,
                update: { elapsedMs: 1000, scoreCp: 123, scoreMate: undefined },
                usiMove: "7g7f",
            },
            {
                ply: 2,
                update: {
                    elapsedMs: undefined,
                    scoreCp: undefined,
                    scoreMate: Number.POSITIVE_INFINITY,
                },
                usiMove: "3c3d",
            },
        ]);
    });
});

const setupInitialReviewSyncHarness = (
    initialReview: {
        sfen: string;
        moves: string[];
        moveData?: (ReviewMoveEval | undefined)[];
        source?: object;
        openAt?: "start" | number;
    },
    harnessOptions?: {
        beforeImportApply?: () => Promise<void>;
        onImportError?: (error: unknown) => void;
    },
) => {
    const importCalls: Array<{
        sfen: string;
        moves: string[];
        moveData?: (ReviewMoveEval | undefined)[];
        gotoPly?: number;
    }> = [];

    const hook = renderHook(
        ({ review }) => {
            const navigation = useKifuNavigation({
                initialPosition: createInitialPositionState(),
                initialSfen: "startpos",
            });

            const importSfen = async (
                sfen: string,
                moves: string[],
                options?: {
                    gotoPly?: number | (() => number | undefined);
                    moveData?: (ReviewMoveEval | undefined)[];
                    isStale?: () => boolean;
                },
            ) => {
                const getGotoPly = () =>
                    typeof options?.gotoPly === "function" ? options.gotoPly() : options?.gotoPly;
                const call = {
                    sfen,
                    moves: [...moves],
                    moveData: options?.moveData,
                    gotoPly: getGotoPly(),
                };
                importCalls.push(call);
                await harnessOptions?.beforeImportApply?.();
                if (options?.isStale?.()) return;
                call.gotoPly = getGotoPly();

                navigation.reset(createInitialPositionState(), sfen);
                let position = createInitialPositionState();
                for (let index = 0; index < moves.length; index++) {
                    const move = moves[index];
                    const applied = applyMoveWithState(position, move, { validateTurn: false });
                    if (!applied.ok) break;

                    const data = options?.moveData?.[index];
                    navigation.addMove(move, applied.next, {
                        elapsedMs: data?.elapsedMs,
                        eval:
                            data?.evalCp !== undefined || data?.evalMate !== undefined
                                ? {
                                      scoreCp: data.evalCp,
                                      scoreMate: data.evalMate,
                                      normalized: true,
                                      pv: data.pv,
                                  }
                                : undefined,
                    });
                    position = applied.next;
                }
            };

            const {
                ready: positionReady,
                loading,
                imported,
            } = useInitialReviewSync({
                positionReady: true,
                onImportError: harnessOptions?.onImportError,
                initialReview: review,
                navigation,
                importSfen,
            });

            return { ...navigation, positionReady, loading, imported };
        },
        { initialProps: { review: initialReview } },
    );

    return { ...hook, importCalls };
};

describe("useInitialReviewSync", () => {
    it("import 未完了中に到着したコメント評価値を import 完了後に再適用する", async () => {
        let resolveImport: (() => void) | undefined;
        const importGate = new Promise<void>((resolve) => {
            resolveImport = resolve;
        });
        const { result, rerender, importCalls } = setupInitialReviewSyncHarness(
            {
                sfen: "startpos",
                moves: ["7g7f"],
            },
            { beforeImportApply: () => importGate },
        );

        await waitFor(() => expect(importCalls).toHaveLength(1));

        await act(async () => {
            rerender({
                review: {
                    sfen: "startpos",
                    moves: ["7g7f"],
                    moveData: [{ evalCp: 321, elapsedMs: 1500 }],
                },
            });
        });

        expect(result.current.kifMoves).toHaveLength(0);
        expect(result.current.positionReady).toBe(false);
        expect(result.current.imported).toBe(false);
        await act(async () => {
            resolveImport?.();
            await importGate;
        });

        await waitFor(() => expect(result.current.kifMoves[0]?.evalCp).toBe(321));
        expect(result.current.kifMoves[0]?.elapsedMs).toBe(1500);
        expect(result.current.positionReady).toBe(true);
        expect(result.current.imported).toBe(true);
        expect(importCalls).toHaveLength(1);
    });

    it("引き継ぎが失敗したら通知し、開始局面を選び直せるようにする", async () => {
        const error = new Error("invalid SFEN");
        const onImportError = vi.fn();
        const { result } = setupInitialReviewSyncHarness(
            { sfen: "invalid", moves: [] },
            {
                beforeImportApply: () => Promise.reject(error),
                onImportError,
            },
        );
        await waitFor(() => expect(onImportError).toHaveBeenCalledWith(error));
        expect(result.current.positionReady).toBe(true);
        expect(result.current.imported).toBe(false);
        expect(result.current.kifMoves).toHaveLength(0);
    });

    it("コメントのみが到着した場合は import せず diff 経路で実ナビゲーションへ反映する", async () => {
        const { result, rerender, importCalls } = setupInitialReviewSyncHarness({
            sfen: "startpos",
            moves: ["7g7f"],
        });

        await waitFor(() => expect(result.current.kifMoves).toHaveLength(1));
        expect(importCalls).toHaveLength(1);

        await act(async () => {
            rerender({
                review: {
                    sfen: "startpos",
                    moves: ["7g7f"],
                    moveData: [{ evalCp: 321, elapsedMs: 1500 }],
                },
            });
        });

        await waitFor(() => expect(result.current.kifMoves[0]?.evalCp).toBe(321));
        expect(result.current.kifMoves[0]?.elapsedMs).toBe(1500);
        expect(result.current.positionReady).toBe(true);
        expect(importCalls).toHaveLength(1);
    });

    it("同じ手と評価値のまま届いた読み筋とその訂正を棋譜に反映する", async () => {
        const review = { sfen: "startpos", moves: ["7g7f"] };
        const { result, rerender, importCalls } = setupInitialReviewSyncHarness({
            ...review,
            moveData: [{ evalCp: 30, elapsedMs: 1000 }],
        });
        await waitFor(() => expect(result.current.kifMoves[0]?.evalCp).toBe(30));
        for (const pv of [["3c3d"], ["8c8d", "2g2f"]]) {
            rerender({ review: { ...review, moveData: [{ evalCp: 30, elapsedMs: 1000, pv }] } });
            await waitFor(() => expect(result.current.kifMoves[0]?.pv).toEqual(pv));
        }
        expect(importCalls).toHaveLength(1);
    });

    it("同じ手順で棋譜が丸ごと替わったら、無くなった評価値と読み筋を残さず、見ている手に留まる", async () => {
        const moves = ["7g7f", "3c3d"];
        const { result, rerender, importCalls } = setupInitialReviewSyncHarness({
            sfen: "startpos",
            moves,
            moveData: [{ evalCp: 30, elapsedMs: 1000, pv: ["3c3d"] }, { evalCp: -20 }],
            source: {},
        });
        await waitFor(() => expect(result.current.kifMoves).toHaveLength(2));
        act(() => result.current.goToPly(1));

        const source = {};
        const review = { sfen: "startpos", moves, source };
        const moveData = [{ evalCp: 40, elapsedMs: 1000 }, undefined];
        rerender({ review: { ...review, moveData } });
        await waitFor(() => expect(result.current.kifMoves[1]?.evalCp).toBeUndefined());
        expect(result.current.kifMoves[0]).toMatchObject({ evalCp: 40, elapsedMs: 1000 });
        expect(result.current.kifMoves[0]?.pv).toBeUndefined();
        expect(importCalls[1]?.gotoPly).toBe(1);

        rerender({ review: { ...review, moveData: [moveData[0], { evalCp: -50 }] } });
        await waitFor(() => expect(result.current.kifMoves[1]?.evalCp).toBe(-50));
        expect(importCalls).toHaveLength(2);
    });

    it("丸ごと替わった棋譜を取り込む間に手を戻したら、戻した手に留まる", async () => {
        let gate = Promise.resolve();
        const moves = ["7g7f", "3c3d", "2g2f"];
        const { result, rerender, importCalls } = setupInitialReviewSyncHarness(
            { sfen: "startpos", moves, moveData: [{ evalCp: 30 }], source: {} },
            { beforeImportApply: () => gate },
        );
        await waitFor(() => expect(result.current.kifMoves).toHaveLength(3));

        let release = (): void => {};
        gate = new Promise<void>((resolve) => {
            release = resolve;
        });
        rerender({ review: { sfen: "startpos", moves, moveData: [{ evalCp: 40 }], source: {} } });
        await waitFor(() => expect(importCalls).toHaveLength(2));
        act(() => result.current.goToPly(1));
        await act(async () => release());

        await waitFor(() => expect(result.current.kifMoves[0]?.evalCp).toBe(40));
        expect(importCalls[1]?.gotoPly).toBe(1);
    });

    it("丸ごと替わった棋譜を取り込む間に届いた評価値を、取り込んだ後の棋譜に残す", async () => {
        let gate = Promise.resolve();
        let release = (): void => {};
        const review = { sfen: "startpos", moves: ["7g7f", "3c3d"] };
        const { result, rerender } = setupInitialReviewSyncHarness(
            { ...review, moveData: [{ evalCp: 30 }, { evalCp: 10 }], source: {} },
            { beforeImportApply: () => gate },
        );
        await waitFor(() => expect(result.current.kifMoves).toHaveLength(2));
        gate = new Promise((resolve) => {
            release = resolve;
        });
        const source = {};
        rerender({ review: { ...review, moveData: [undefined, undefined], source } });
        rerender({ review: { ...review, moveData: [undefined, { evalCp: 70 }], source } });
        await act(async () => release());
        await waitFor(() => expect(result.current.kifMoves[0]?.evalCp).toBeUndefined());
        await waitFor(() => expect(result.current.kifMoves[1]?.evalCp).toBe(70));
    });

    it("指し手とコメントが同時に到着した場合は import 経路で moveData を反映する", async () => {
        const { result, rerender, importCalls } = setupInitialReviewSyncHarness({
            sfen: "startpos",
            moves: ["7g7f"],
        });

        await waitFor(() => expect(result.current.kifMoves).toHaveLength(1));
        expect(importCalls).toHaveLength(1);

        await act(async () => {
            rerender({
                review: {
                    sfen: "startpos",
                    moves: ["7g7f", "3c3d"],
                    moveData: [undefined, { evalCp: -88, elapsedMs: 2200 }],
                },
            });
        });

        await waitFor(() => expect(result.current.kifMoves).toHaveLength(2));
        expect(importCalls).toHaveLength(2);
        expect(importCalls[1]?.moveData?.[1]).toMatchObject({ evalCp: -88, elapsedMs: 2200 });
        expect(result.current.kifMoves[1]).toMatchObject({ evalCp: -88, elapsedMs: 2200 });
    });
});

describe("useInitialReviewSync: 最初に開く局面", () => {
    it("再接続した棋譜を取り込む前に次の手が来ても復帰先を維持する", async () => {
        let releaseImport: (() => void) | undefined;
        const gate = new Promise<void>((resolve) => {
            releaseImport = resolve;
        });
        const review = { sfen: "startpos", moves: ["7g7f", "3c3d", "2g2f"], openAt: 1 };
        const { rerender, result, importCalls } = setupInitialReviewSyncHarness(review, {
            beforeImportApply: () => gate,
        });
        await waitFor(() => expect(importCalls).toHaveLength(1));
        rerender({ review: { ...review, moves: [...review.moves, "8c8d"] } });
        await waitFor(() => expect(importCalls).toHaveLength(2));
        expect(importCalls.map((call) => call.gotoPly)).toEqual([1, 1]);
        await act(async () => releaseImport?.());
        await waitFor(() => expect(result.current.positionReady).toBe(true));
        expect(result.current.kifMoves).toHaveLength(4);
    });

    it("指定した手数から棋譜を開く", async () => {
        const { importCalls } = setupInitialReviewSyncHarness({
            sfen: "startpos",
            moves: ["7g7f", "3c3d"],
            openAt: 1,
        });
        await waitFor(() => expect(importCalls[0]?.gotoPly).toBe(1));
    });
    it("openAt: start は、最初の取り込みだけ開始局面を開く（手が伸びたあとは従来どおり）", async () => {
        const { result, rerender, importCalls } = setupInitialReviewSyncHarness({
            sfen: "startpos",
            moves: ["7g7f"],
            openAt: "start",
        });

        await waitFor(() => expect(result.current.kifMoves).toHaveLength(1));
        expect(importCalls).toHaveLength(1);
        expect(importCalls[0]?.gotoPly).toBe(0);

        await act(async () => {
            rerender({
                review: { sfen: "startpos", moves: ["7g7f", "3c3d"], openAt: "start" },
            });
        });

        await waitFor(() => expect(importCalls).toHaveLength(2));
        // このハーネスの取り込みは末尾で終わるので、2 回目は「末尾を追う」（gotoPly なし）。
        expect(importCalls[1]?.gotoPly).toBeUndefined();
    });

    it("openAt を渡さなければ、最終手を開く（観戦など）", async () => {
        const { result, importCalls } = setupInitialReviewSyncHarness({
            sfen: "startpos",
            moves: ["7g7f"],
        });

        await waitFor(() => expect(result.current.kifMoves).toHaveLength(1));
        expect(importCalls[0]?.gotoPly).toBeUndefined();
    });

    it.each([
        ["手が伸びただけなら見ていた手に留まる", ["7g7f", "3c3d", "2g2f"], 1],
        ["見ていた手順と食い違えば末尾を開く", ["2g2f", "3c3d", "7g7f"], undefined],
    ])("さかのぼって見ている間に棋譜が替わったとき、%s", async (_, moves, gotoPly) => {
        const { result, rerender, importCalls } = setupInitialReviewSyncHarness({
            sfen: "startpos",
            moves: ["7g7f", "3c3d"],
        });
        await waitFor(() => expect(result.current.kifMoves).toHaveLength(2));
        act(() => result.current.goToPly(1));
        rerender({ review: { sfen: "startpos", moves } });
        await waitFor(() => expect(importCalls).toHaveLength(2));
        expect(importCalls[1]?.gotoPly).toBe(gotoPly);
    });
});
