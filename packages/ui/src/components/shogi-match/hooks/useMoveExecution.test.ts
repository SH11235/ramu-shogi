import {
    type BoardState,
    createEmptyHands,
    getAllSquares,
    type Piece,
    type PositionState,
    type Square,
} from "@shogi/app-core";
import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Message, PromotionSelection, Selection } from "../types";
import { buildLegalCacheKey, LegalMoveCache } from "../utils/legalMoveCache";
import { useMoveExecution } from "./useMoveExecution";

/** 先手番。先手は 5九玉・2八飛・7七歩と持ち駒の歩・金、後手は 5一玉・3三歩。 */
function createPosition(): PositionState {
    const board = Object.fromEntries(getAllSquares().map((sq) => [sq, null])) as BoardState;
    const place = (square: string, piece: Piece) => {
        board[square as Square] = piece;
    };
    place("5i", { owner: "sente", type: "K" });
    place("2h", { owner: "sente", type: "R" });
    place("7g", { owner: "sente", type: "P" });
    place("5a", { owner: "gote", type: "K" });
    place("3c", { owner: "gote", type: "P" });
    const hands = createEmptyHands();
    hands.sente.P = 1;
    hands.sente.G = 1;
    return { board, hands, turn: "sente", ply: 1 };
}

/** この局面で合法とする手（テストに使う分だけ）。7 筋は二歩なので歩を打てない。 */
const LEGAL_MOVES = ["P*5e", "G*5e", "G*7e", "2h2e", "2h2c", "2h2c+", "7g7f"];

type Mode = "review" | "match";

const START_SFEN = "sfen-of-test-position";

interface SetupOptions {
    /** 渡すと、キャッシュを先に埋めずに、合法手をこの関数へ取りに行く */
    fetchLegalMoves?: (sfen: string, moves: string[]) => Promise<string[]>;
    /** 指す前に時間切れだったかを返す（渡すと、対局の手を適用する前に聞かれる） */
    endIfFlaggedBeforeMove?: (mover: "sente" | "gote") => boolean;
}

function setup(mode: Mode, options: SetupOptions = {}, position = createPosition()) {
    const addMove = vi.fn();
    const onHumanMoveApplied = vi.fn();
    const moveProcessingRef = { current: false };
    const legalCache = new LegalMoveCache();
    if (!options.fetchLegalMoves) {
        legalCache.set(buildLegalCacheKey(START_SFEN, [], {}), new Set(LEGAL_MOVES));
    }

    const hook = renderHook(
        ({ startSfen, moves }: { startSfen: string; moves: string[] }) => {
            const [selection, setSelection] = useState<Selection | null>(null);
            const [promotionSelection, setPromotionSelection] = useState<PromotionSelection | null>(
                null,
            );
            const [message, setMessage] = useState<Message | null>(null);
            const execution = useMoveExecution({
                position,
                navigation: {
                    addMove,
                    tree: { nodes: new Map(), currentNodeId: "root" } as never,
                },
                isEditMode: false,
                isReviewMode: mode === "review",
                isPaused: false,
                positionReady: true,
                startSfen,
                moves,
                fetchLegalMoves: options.fetchLegalMoves,
                legalCache,
                clearLegalCache: () => legalCache.clear(),
                setCanPassLegal: () => {},
                getPassRightsOption: () => ({}),
                updateClocksForNextTurn: () => {},
                endIfFlaggedBeforeMove: options.endIfFlaggedBeforeMove,
                turnStartTimeRef: { current: 0 },
                isEngineTurn: () => false,
                selection,
                setSelection,
                promotionSelection,
                setPromotionSelection,
                setLastMove: () => {},
                setMessage,
                setLastAddedBranchInfo: () => {},
                editFromSquare: null,
                setEditFromSquare: () => {},
                editPieceType: null,
                setEditPieceType: () => {},
                editOwner: "sente",
                editPromoted: false,
                placePieceAt: () => false,
                moveProcessingRef,
                onHumanMoveApplied,
            });
            return { ...execution, selection, message, promotionSelection };
        },
        { initialProps: { startSfen: START_SFEN, moves: [] as string[] } },
    );

    return {
        addMove,
        onHumanMoveApplied,
        moveProcessingRef,
        legalCache,
        /** 開始局面を読み込み直す（呼び出し側と同じく、合法手キャッシュも捨てる） */
        loadStartSfen: (startSfen: string) => {
            legalCache.clear();
            hook.rerender({ startSfen, moves: [] });
        },
        /** 棋譜の別の手数へ移る（待った・棋譜の移動・相手の手） */
        moveTo: (moves: string[]) => hook.rerender({ startSfen: START_SFEN, moves }),
        current: () => hook.result.current,
        selectHand: (piece: "P" | "G") => act(() => hook.result.current.handleHandSelect(piece)),
        selectSquare: (square: string) =>
            act(async () => {
                await hook.result.current.handleSquareSelect(square);
            }),
    };
}

describe.each<Mode>(["review", "match"])("useMoveExecution: 持ち駒の選択（%s）", (mode) => {
    it("選択中の持ち駒をもう一度押すと、選択が外れる", () => {
        const t = setup(mode);
        t.selectHand("P");
        expect(t.current().selection).toEqual({ kind: "hand", piece: "P" });

        t.selectHand("P");
        expect(t.current().selection).toBeNull();
    });

    it("別の持ち駒を押すと、そちらに選択が移る", () => {
        const t = setup(mode);
        t.selectHand("P");
        t.selectHand("G");
        expect(t.current().selection).toEqual({ kind: "hand", piece: "G" });
    });

    it("持ち駒を選んだまま自分の盤上の駒を押すと、その駒に選択が移る", async () => {
        const t = setup(mode);
        t.selectHand("P");
        await t.selectSquare("2h");

        expect(t.current().selection).toEqual({ kind: "square", square: "2h" });
        expect(t.current().message).toBeNull();
        expect(t.addMove).not.toHaveBeenCalled();

        // 選び直した駒はそのまま動かせる。
        await t.selectSquare("2e");
        expect(t.addMove).toHaveBeenCalledTimes(1);
        expect(t.addMove.mock.calls[0]?.[0]).toBe("2h2e");
        expect(t.current().selection).toBeNull();
    });

    it("盤上の駒を選んだまま持ち駒を押すと、持ち駒に選択が移る", async () => {
        const t = setup(mode);
        await t.selectSquare("2h");
        t.selectHand("G");
        expect(t.current().selection).toEqual({ kind: "hand", piece: "G" });
    });

    it("盤上の駒を選んだまま自分の別の駒を押すと、その駒に選択が移る", async () => {
        const t = setup(mode);
        await t.selectSquare("2h");
        await t.selectSquare("7g");

        expect(t.current().selection).toEqual({ kind: "square", square: "7g" });
        expect(t.current().message).toBeNull();
        expect(t.addMove).not.toHaveBeenCalled();
    });

    it("打てないマスを押すと、打たずにその旨を出し、選択は残る（盤上の駒と同じ）", async () => {
        const t = setup(mode);
        // 二歩になるマス
        t.selectHand("P");
        await t.selectSquare("7e");
        expect(t.addMove).not.toHaveBeenCalled();
        expect(t.current().message).toEqual({ text: "二歩になります", type: "error" });
        expect(t.current().selection).toEqual({ kind: "hand", piece: "P" });

        // 相手の駒があるマス
        t.selectHand("G");
        await t.selectSquare("3c");
        expect(t.addMove).not.toHaveBeenCalled();
        expect(t.current().message).toEqual({ text: "そこには打てません", type: "error" });
        expect(t.current().selection).toEqual({ kind: "hand", piece: "G" });

        // 残った選択は、もう一度押せば外れる。
        t.selectHand("G");
        expect(t.current().selection).toBeNull();
    });

    it("盤上の駒を選んだまま動かせないマスを押すと、その旨を出し、選択は残る", async () => {
        const t = setup(mode);
        await t.selectSquare("2h");
        await t.selectSquare("9a");
        expect(t.addMove).not.toHaveBeenCalled();
        expect(t.current().message).toEqual({ text: "そこには動かせません", type: "error" });
        expect(t.current().selection).toEqual({ kind: "square", square: "2h" });

        await t.selectSquare("2h");
        expect(t.current().selection).toBeNull();
    });

    it("打てるマスを押すと、持ち駒を打って選択が外れる", async () => {
        const t = setup(mode);
        t.selectHand("P");
        await t.selectSquare("5e");

        expect(t.addMove).toHaveBeenCalledTimes(1);
        expect(t.addMove.mock.calls[0]?.[0]).toBe("P*5e");
        expect(t.current().selection).toBeNull();
    });
});

describe.each<Mode>(["review", "match"])("useMoveExecution: 王手を受けている局面（%s）", (mode) => {
    it("王手を放置する手は、王手を受けるよう知らせる", async () => {
        const position = createPosition();
        position.board["5e" as Square] = { owner: "gote", type: "R" };
        const t = setup(mode, {}, position);
        t.selectHand("G");
        await t.selectSquare("9e");
        expect(t.current().message?.text).toBe("王手を受けてください");
        await t.selectSquare("2h");
        await t.selectSquare("2f");
        expect(t.current().message?.text).toBe("王手を受けてください");
        expect(t.addMove).not.toHaveBeenCalled();
    });
});

describe("useMoveExecution: 掴んで離した駒", () => {
    it("いまの選択によらず、渡した駒で指す", async () => {
        const t = setup("match");
        t.selectHand("G");
        await act(async () =>
            t.current().handleSquareSelect("7f", false, { kind: "square", square: "7g" }),
        );
        expect(t.addMove.mock.calls[0]?.[0]).toBe("7g7f");
        expect(t.current().selection).toBeNull();
    });
});

describe("useMoveExecution: 合法手キャッシュと局面の入れ替え", () => {
    it("取得中に別の開始局面へ入れ替えたら、後から届いた前の局面の合法手を使わない", async () => {
        const pending = new Map<string, (moves: string[]) => void>();
        const fetchLegalMoves = vi.fn(
            (sfen: string) =>
                new Promise<string[]>((resolve) => {
                    pending.set(sfen, resolve);
                }),
        );
        const t = setup("review", { fetchLegalMoves });

        // 局面 A の合法手を取りに行き、応答が届く前に局面 B を読み込む。
        const legalOfA = t.current().getLegalSet();
        t.loadStartSfen("sfen-of-position-b");
        // A の応答が後から届く。
        await act(async () => {
            pending.get(START_SFEN)?.(["7g7f"]);
            await legalOfA;
        });

        // B で駒を選ぶと、A の応答ではなく B の合法手を取りに行く。
        const legalOfB = t.current().getLegalSet();
        await act(async () => {
            pending.get("sfen-of-position-b")?.(["2h2e"]);
            await legalOfB;
        });

        expect(fetchLegalMoves).toHaveBeenCalledTimes(2);
        expect([...((await legalOfB) ?? [])]).toEqual(["2h2e"]);
        // B の合法手はキャッシュに残り、3 回目は取りに行かない。
        expect([...((await t.current().getLegalSet()) ?? [])]).toEqual(["2h2e"]);
        expect(fetchLegalMoves).toHaveBeenCalledTimes(2);
    });
});

describe.each<Mode>(["review", "match"])(
    "useMoveExecution: 選んだ後に局面が替わったとき（%s）",
    (mode) => {
        it("前の局面で選びかけた成り・不成では指さず、選択をやめる", async () => {
            const t = setup(mode);
            await t.selectSquare("2h");
            await t.selectSquare("2c");
            expect(t.current().promotionSelection).toEqual({ from: "2h", to: "2c" });

            t.moveTo(["7g7f"]);
            act(() => t.current().handlePromotionChoice(true));

            expect(t.addMove).not.toHaveBeenCalled();
            expect(t.current().promotionSelection).toBeNull();
            expect(t.current().selection).toBeNull();
        });

        it.each([
            ["盤の駒", "square"],
            ["持ち駒", "hand"],
        ] as const)("合法手を調べている間に局面が替わったら、%sの手を指さない", async (_, kind) => {
            let resolveLegal!: (moves: string[]) => void;
            const t = setup(mode, {
                fetchLegalMoves: () =>
                    new Promise((resolve) => {
                        resolveLegal = resolve;
                    }),
            });
            if (kind === "hand") t.selectHand("G");
            else await t.selectSquare("2h");

            let selecting!: Promise<void>;
            act(() => {
                selecting = t.current().handleSquareSelect(kind === "hand" ? "5e" : "2e");
            });
            t.moveTo(["7g7f"]);
            await act(async () => {
                resolveLegal(LEGAL_MOVES);
                await selecting;
            });

            expect(t.addMove).not.toHaveBeenCalled();
            expect(t.current().message).toBeNull();
        });
    },
);

describe.each<Mode>(["review", "match"])("useMoveExecution: 成りの選択（%s）", (mode) => {
    it("合法手を調べている間に別の駒を選んでも、選択の札を出すときは動かす駒を選んでいる", async () => {
        let resolve: (moves: string[]) => void = () => {};
        const t = setup(mode, {
            fetchLegalMoves: () =>
                new Promise((done) => {
                    resolve = done;
                }),
        });
        await t.selectSquare("2h");
        let moving: Promise<void> | undefined;
        act(() => {
            moving = t.current().handleSquareSelect("2c");
        });
        await t.selectSquare("7g");
        await act(async () => {
            resolve(LEGAL_MOVES);
            await moving;
        });
        expect(t.current().promotionSelection).toEqual({ from: "2h", to: "2c" });
        expect(t.current().selection).toEqual({ kind: "square", square: "2h" });
    });

    it.each(["別の駒", "持ち駒"])(
        "選んでいる間に%sを押すと、選びかけた手は指せない",
        async (other) => {
            const t = setup(mode);
            await t.selectSquare("2h");
            await t.selectSquare("2c");
            expect(t.current().promotionSelection).toEqual({ from: "2h", to: "2c" });
            if (other === "持ち駒") t.selectHand("G");
            else await t.selectSquare("7g");
            expect(t.current().promotionSelection).toBeNull();
            act(() => t.current().handlePromotionChoice(true));
            expect(t.addMove).not.toHaveBeenCalled();
        },
    );
});

describe("useMoveExecution: 待ったの処理中", () => {
    it("成り・不成を決めても指さず、選択をやめる", async () => {
        const t = setup("match");
        await t.selectSquare("2h");
        await t.selectSquare("2c");
        t.moveProcessingRef.current = true;

        act(() => t.current().handlePromotionChoice(false));

        expect(t.addMove).not.toHaveBeenCalled();
        expect(t.current().promotionSelection).toBeNull();
    });

    it("合法手を調べている間に待ったが始まったら、その手を指さない", async () => {
        let resolveLegal!: (moves: string[]) => void;
        const t = setup("match", {
            fetchLegalMoves: () =>
                new Promise((resolve) => {
                    resolveLegal = resolve;
                }),
        });
        await t.selectSquare("2h");
        let selecting!: Promise<void>;
        act(() => {
            selecting = t.current().handleSquareSelect("2c");
        });
        t.moveProcessingRef.current = true;
        await act(async () => {
            resolveLegal(LEGAL_MOVES);
            await selecting;
        });

        expect(t.addMove).not.toHaveBeenCalled();
        expect(t.current().promotionSelection).toBeNull();
    });
});

describe("useMoveExecution: 人が指したときの知らせ（駒音）", () => {
    it("対局中に盤の駒を動かすと知らせる", async () => {
        const t = setup("match");
        await t.selectSquare("7g");
        await t.selectSquare("7f");
        expect(t.addMove).toHaveBeenCalledTimes(1);
        expect(t.onHumanMoveApplied).toHaveBeenCalledTimes(1);
    });

    it("対局中に持ち駒を打つと知らせる", async () => {
        const t = setup("match");
        t.selectHand("G");
        await t.selectSquare("5e");
        expect(t.onHumanMoveApplied).toHaveBeenCalledTimes(1);
    });

    it("成るかどうかを選ぶまでは知らせず、選んだら 1 回だけ知らせる", async () => {
        const t = setup("match");
        await t.selectSquare("2h");
        await t.selectSquare("2c");
        expect(t.current().promotionSelection).not.toBeNull();
        expect(t.onHumanMoveApplied).not.toHaveBeenCalled();

        act(() => t.current().handlePromotionChoice(true));
        expect(t.addMove).toHaveBeenCalledTimes(1);
        expect(t.onHumanMoveApplied).toHaveBeenCalledTimes(1);
    });

    it("検討モードの手では知らせない", async () => {
        const t = setup("review");
        await t.selectSquare("7g");
        await t.selectSquare("7f");
        expect(t.addMove).toHaveBeenCalledTimes(1);
        expect(t.onHumanMoveApplied).not.toHaveBeenCalled();
    });

    it("指せない手では知らせない", async () => {
        const t = setup("match");
        t.selectHand("P");
        await t.selectSquare("7e");
        expect(t.onHumanMoveApplied).not.toHaveBeenCalled();
    });
});

describe("useMoveExecution: 時間切れのあとの手", () => {
    it("指す前に時間が切れていた手は、棋譜に足さない", async () => {
        const flagged = vi.fn(() => true);
        const t = setup("match", { endIfFlaggedBeforeMove: flagged });
        await t.selectSquare("7g");
        await t.selectSquare("7f");
        expect(flagged).toHaveBeenCalledWith("sente");
        expect(t.addMove).not.toHaveBeenCalled();
        expect(t.onHumanMoveApplied).not.toHaveBeenCalled();
    });

    it("時間内の手は、そのまま棋譜に足す", async () => {
        const t = setup("match", { endIfFlaggedBeforeMove: () => false });
        await t.selectSquare("7g");
        await t.selectSquare("7f");
        expect(t.addMove).toHaveBeenCalledTimes(1);
    });
});
