import {
    createInitialPositionState,
    type PieceType,
    type Player,
    type PositionState,
    type Square,
} from "@shogi/app-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type ComponentProps, type ReactElement, useRef, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MatchStateProvider } from "../contexts/MatchStateContext";
import { useEditModeActions } from "../hooks/useEditModeActions";
import { useMoveExecution } from "../hooks/useMoveExecution";
import { usePieceBox } from "../hooks/usePieceBox";
import { usePositionEditHistory } from "../hooks/usePositionEditHistory";
import type { PlayScreenConfig } from "../ShogiMatchContext";
import { ShogiMatchProvider } from "../ShogiMatchContext";
import { LegalMoveCache } from "../utils/legalMoveCache";
import { PlayPositionEditorPanel } from "./PlayControls";

vi.stubGlobal(
    "ResizeObserver",
    class {
        observe() {}
        unobserve() {}
        disconnect() {}
    },
);

afterEach(cleanup);

const noop = () => {};
const openStudy = vi.fn();
const closePositionEditor = vi.fn();
let latest: PositionState;

function Editor({ canOpenStudy }: { canOpenStudy: boolean }): ReactElement {
    const [position, setPosition] = useState(createInitialPositionState);
    const positionRef = useRef(position);
    const [owner, setOwner] = useState<Player>("sente");
    const [picked, setPicked] = useState<PieceType | null>(null);
    const [fromSquare, setFromSquare] = useState<Square | null>(null);
    latest = position;
    const shared = {
        position,
        navigation: { reset: noop } as never,
        clearLegalCache: noop,
        setLastMove: noop,
        setSelection: noop,
        setMessage: noop,
        setLastAddedBranchInfo: noop,
        setEditFromSquare: setFromSquare,
    };
    const actions = useEditModeActions({
        ...shared,
        positionRef,
        editVersionRef: useRef(0),
        isEditMode: true,
        isMatchRunning: false,
        matchEndedRef: useRef(false),
        stopTicking: noop,
        refreshStartSfen: async () => "",
        setPosition,
        setInitialBoard: noop,
        setIsMatchRunning: noop,
    });
    const pieceBox = usePieceBox({
        editAllowed: true,
        position,
        positionRef,
        owner,
        setOwner,
        picked,
        setPicked,
        fromSquare,
        setFromSquare,
        applyEditedPosition: actions.applyEditedPosition,
        setPiecePromotion: actions.setPiecePromotion,
    });
    const undoEdit = usePositionEditHistory({
        editing: true,
        position,
        applyEditedPosition: actions.applyEditedPosition,
    });
    const execution = useMoveExecution({
        ...shared,
        isEditMode: true,
        isReviewMode: false,
        isPaused: false,
        positionReady: true,
        startSfen: "",
        moves: [],
        fetchLegalMoves: async () => [],
        legalCache: new LegalMoveCache(),
        setCanPassLegal: noop,
        getPassRightsOption: () => ({}),
        updateClocksForNextTurn: noop,
        endIfFlaggedBeforeMove: () => false,
        turnStartTimeRef: useRef(0),
        isEngineTurn: () => false,
        selection: null,
        promotionSelection: null,
        setPromotionSelection: noop,
        editFromSquare: fromSquare,
        editTool: "place",
        editPieceType: pieceBox.picked,
        setEditPieceType: setPicked,
        editOwner: owner,
        editPromoted: false,
        placePieceAt: actions.placePieceAt,
        moveProcessingRef: useRef(false),
    });
    const play = {
        phase: "editing",
        editTurn: position.turn,
        setEditTurn: noop,
        closePositionEditor,
        resetToStartpos: noop,
        openStudy: canOpenStudy ? openStudy : null,
        playerNames: { sente: "あなた", gote: "簡易AI" },
        pieceBox,
        undoEdit,
    } as unknown as PlayScreenConfig;
    const matchState = {
        position,
        flipBoard: false,
        sides: { sente: { role: "human" }, gote: { role: "engine" } },
    } as unknown as ComponentProps<typeof MatchStateProvider>;
    return (
        <ShogiMatchProvider config={{ play }}>
            <MatchStateProvider {...matchState}>
                <PlayPositionEditorPanel />
                {(["後手の駒台に飛を足す", "後手の駒台を空にする"] as const).map((label, index) => (
                    <button
                        key={label}
                        type="button"
                        onClick={() =>
                            actions.applyEditedPosition({
                                ...position,
                                hands: { ...position.hands, gote: index === 0 ? { R: 1 } : {} },
                            })
                        }
                    >
                        {label}
                    </button>
                ))}
                {(["5a", "5i", "5e", "5d", "7g"] as const).map((square) => (
                    <button
                        key={square}
                        type="button"
                        onClick={() => void execution.handleSquareSelect(square)}
                    >
                        {square}
                    </button>
                ))}
            </MatchStateProvider>
        </ShogiMatchProvider>
    );
}

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const openBox = () => press("駒箱");
const piecesOnBoard = () => Object.values(latest.board).filter(Boolean).length;

describe("駒箱", () => {
    it("平手では空で、全部の駒を戻すと先手の玉から歩まで選べる", () => {
        render(<Editor canOpenStudy />);
        openBox();
        const pawn = screen.getByRole<HTMLButtonElement>("button", { name: "先手の歩、残り0枚" });
        expect(pawn.disabled).toBe(true);

        press("全部の駒を駒箱へ");

        expect(piecesOnBoard()).toBe(0);
        expect(screen.getByRole("button", { name: "先手の歩、残り18枚" })).toBeTruthy();
        expect(screen.getByRole("button", { name: "先手の玉、残り1枚" })).toBeTruthy();
    });

    it("押すだけで続けて置け、置き切ると選択が外れる", () => {
        render(<Editor canOpenStudy />);
        openBox();
        press("全部の駒を駒箱へ");
        press("先手の飛、残り2枚");
        expect(screen.queryByRole("button", { name: "双玉" })).toBeNull();

        press("5e");
        expect(latest.board["5e"]).toMatchObject({ owner: "sente", type: "R" });
        expect(screen.getByRole("status").textContent).toContain("残り 1");
        press("5d");
        expect(latest.board["5d"]).toMatchObject({ owner: "sente", type: "R" });
        expect(screen.getByRole("status").textContent).toBe("");
        expect(latest.hands).toEqual({ sente: {}, gote: {} });
    });

    it("駒台に足して残りが無くなると、選択が外れて盤にも置かない", () => {
        render(<Editor canOpenStudy />);
        openBox();
        press("全部の駒を駒箱へ");
        press("先手の飛、残り2枚");
        press("5e");
        press("後手の駒台に飛を足す");
        expect(screen.getByRole("status").textContent).toBe("");
        press("後手の駒台を空にする");
        press("5d");
        expect(latest.board["5d"]).toBeNull();
    });

    it("駒のあるマスを押すと、消さずにその駒を選び、成る・駒箱へ戻すができる", () => {
        render(<Editor canOpenStudy />);
        openBox();
        press("詰将棋");
        press("先手の歩、残り18枚");
        press("5e");
        press("5e");
        expect(latest.board["5e"]).toMatchObject({ type: "P" });

        press("成る");
        expect(latest.board["5e"]?.promoted).toBe(true);
        expect(screen.getByRole("status").textContent).toBe("");
        press("5e");
        press("駒箱へ");
        expect(latest.board["5e"]).toBeNull();
        expect(latest.hands).toEqual({ sente: {}, gote: {} });
    });

    it("Escape で選んだ駒を放す", () => {
        render(<Editor canOpenStudy />);
        openBox();
        press("双玉");
        press("先手の角、残り2枚");
        expect(screen.getByRole("status").textContent).toContain("置くマスを押す");

        fireEvent.keyDown(window, { key: "Escape" });

        expect(screen.getByRole("status").textContent).toBe("");
        press("5e");
        expect(latest.board["5e"]).toBeNull();
    });
});

describe("編集を元に戻す", () => {
    const undoButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "元に戻す" });

    it("全部の駒を駒箱へ入れても、並べていた局面へ 1 つずつ戻せる", () => {
        render(<Editor canOpenStudy />);
        expect(undoButton().disabled).toBe(true);
        const start = latest;
        press("後手の駒台に飛を足す");
        const withRook = latest;
        openBox();
        press("全部の駒を駒箱へ");
        expect(piecesOnBoard()).toBe(0);

        press("元に戻す");
        expect(latest).toEqual(withRook);
        fireEvent.keyDown(window, { key: "z", ctrlKey: true });
        expect(latest).toEqual(start);
        expect(undoButton().disabled).toBe(true);
    });

    it("戻したあとに編集すると、その編集から戻せる", () => {
        render(<Editor canOpenStudy />);
        openBox();
        press("双玉");
        press("元に戻す");
        const start = latest;
        press("詰将棋");
        press("元に戻す");
        expect(latest).toEqual(start);
        expect(undoButton().disabled).toBe(true);
    });
});

describe("玉の無い局面", () => {
    it("詰将棋の形では、決めるボタンの場所が研究ノートに替わる", () => {
        render(<Editor canOpenStudy />);
        expect(screen.getByRole("button", { name: "この局面に決める" })).toBeTruthy();
        openBox();
        press("詰将棋");

        expect(latest.board["5a"]).toEqual({ owner: "gote", type: "K" });
        expect(piecesOnBoard()).toBe(1);
        expect(latest.turn).toBe("sente");
        expect(screen.queryByRole("button", { name: /この局面に決める/ })).toBeNull();
        press(/研究ノートで調べる.*先手の玉がないので対局はできません/);
        expect(openStudy).toHaveBeenCalledOnce();
    });

    it("二歩の局面では、対局の代わりに研究ノートへ渡す", () => {
        render(<Editor canOpenStudy />);
        openBox();
        press("双玉");
        press("先手の歩、残り18枚");
        press("5e");
        press("5d");
        openStudy.mockClear();
        press(/研究ノートで調べる.*先手が二歩なので対局はできません/);
        expect(openStudy).toHaveBeenCalledOnce();
    });

    it("玉が 1 枚も無ければ、決める操作を止めて、研究もできないと示す", () => {
        render(<Editor canOpenStudy />);
        openBox();
        press("全部の駒を駒箱へ");
        const primary = screen.getByRole<HTMLButtonElement>("button", {
            name: /この局面に決める.*対局も研究もできません/,
        });
        expect(primary.disabled).toBe(true);
    });

    it("研究ノートが無い画面では、対局できない理由を添えて押せなくする", () => {
        render(<Editor canOpenStudy={false} />);
        openBox();
        press("詰将棋");
        const primary = screen.getByRole<HTMLButtonElement>("button", { name: /この局面に決める/ });
        expect(primary.disabled).toBe(true);
    });
});
