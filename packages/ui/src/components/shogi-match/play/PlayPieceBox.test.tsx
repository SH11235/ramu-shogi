import {
    createInitialPositionState,
    type PieceType,
    type Player,
    type PositionState,
    type Square,
} from "@shogi/app-core";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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
const cancelPositionEditor = vi.fn();
const showSenteSide = vi.fn();
let latest: PositionState;

function Editor({
    canOpenStudy,
    layout,
    studyPosition = null,
}: {
    canOpenStudy: boolean;
    studyPosition?: PlayScreenConfig["studyPosition"];
    layout?: ComponentProps<typeof PlayPositionEditorPanel>["layout"];
}): ReactElement {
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
        showSenteSide,
    });
    const history = usePositionEditHistory({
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
        editPieceType: pieceBox.picked,
        setEditPieceType: setPicked,
        editOwner: owner,
        editPromoted: false,
        placePieceAt: actions.placePieceAt,
        moveProcessingRef: useRef(false),
    });
    const play = {
        phase: "editing",
        studyPosition,
        editTurn: position.turn,
        setEditTurn: noop,
        closePositionEditor,
        openStudy: canOpenStudy ? openStudy : null,
        playerNames: { sente: "あなた", gote: "簡易AI" },
        pieceBox,
        undoEdit: history.undo,
        hasEdits: history.original !== null,
        cancelPositionEditor,
    } as unknown as PlayScreenConfig;
    const matchState = {
        position,
        flipBoard: false,
        sides: { sente: { role: "human" }, gote: { role: "engine" } },
    } as unknown as ComponentProps<typeof MatchStateProvider>;
    return (
        <ShogiMatchProvider config={{ play }}>
            <MatchStateProvider {...matchState}>
                <PlayPositionEditorPanel layout={layout} />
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
const boxStatus = () => screen.getAllByRole("status")[0];
const button = (name: string) => screen.getByRole<HTMLButtonElement>("button", { name });
const reasonOf = (element: HTMLElement) =>
    document.getElementById(element.getAttribute("aria-describedby") ?? "")?.textContent;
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
        expect(boxStatus().textContent).toContain("残り 1");
        press("5d");
        expect(latest.board["5d"]).toMatchObject({ owner: "sente", type: "R" });
        expect(boxStatus().textContent).toBe("");
        expect(latest.hands).toEqual({ sente: {}, gote: {} });
    });

    it("駒台に足して残りが無くなると、選択が外れて盤にも置かない", () => {
        render(<Editor canOpenStudy />);
        openBox();
        press("全部の駒を駒箱へ");
        press("先手の飛、残り2枚");
        press("5e");
        press("後手の駒台に飛を足す");
        expect(boxStatus().textContent).toBe("");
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
        expect(boxStatus().textContent).toBe("");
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
        expect(boxStatus().textContent).toContain("置くマスを押す");

        fireEvent.keyDown(window, { key: "Escape" });

        expect(boxStatus().textContent).toBe("");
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

describe.each(["panel", "bar", "column"] as const)("%s の欄で編集を終える操作", (layout) => {
    const buttonNames = () =>
        within(screen.getByRole("region", { name: "開始局面の編集" }))
            .getAllByRole("button")
            .map((element) => element.getAttribute("aria-label") ?? element.textContent);

    it("対局できない局面でもボタンの並びは変わらず、決める操作だけを止めて理由を結ぶ", () => {
        render(<Editor canOpenStudy layout={layout} />);
        const before = buttonNames();
        expect(button("この局面に決める").disabled).toBe(false);
        openBox();
        press("詰将棋");

        expect(latest.board["5a"]).toEqual({ owner: "gote", type: "K" });
        expect(piecesOnBoard()).toBe(1);
        expect(latest.turn).toBe("sente");
        expect(buttonNames()).toEqual(before);
        expect(button("この局面に決める").disabled).toBe(true);
        for (const name of ["この局面に決める", "研究ノートで調べる"]) {
            expect(reasonOf(button(name))).toBe("先手の玉がないので対局はできません");
        }
        openStudy.mockClear();
        press("研究ノートで調べる");
        expect(openStudy).toHaveBeenCalledOnce();
    });

    it("玉が 1 枚も無ければ、研究もできないと示して両方を止める", () => {
        render(<Editor canOpenStudy layout={layout} />);
        openBox();
        press("全部の駒を駒箱へ");
        expect(button("この局面に決める").disabled).toBe(true);
        expect(button("研究ノートで調べる").disabled).toBe(true);
        expect(reasonOf(button("この局面に決める"))).toMatch(/対局も研究もできません/);
    });

    it("何も変えていなければ、確かめずに編集をやめる", () => {
        render(<Editor canOpenStudy layout={layout} />);
        cancelPositionEditor.mockClear();
        press("編集をやめる");
        expect(cancelPositionEditor).toHaveBeenCalledOnce();
    });

    it("駒を動かしていれば、並べた駒が残らないことを確かめてからやめる", () => {
        render(<Editor canOpenStudy layout={layout} />);
        cancelPositionEditor.mockClear();
        press("後手の駒台に飛を足す");
        press("元に戻す");
        openBox();
        press("双玉");
        press("編集をやめる");
        expect(cancelPositionEditor).not.toHaveBeenCalled();
        const dialog = screen.getByRole("alertdialog");
        expect(dialog.textContent).toContain("並べた駒は残らず、編集を始める前の局面に戻ります。");
        fireEvent.click(within(dialog).getByRole("button", { name: "編集をやめる" }));
        expect(cancelPositionEditor).toHaveBeenCalledOnce();
    });
});

describe("対局できない局面", () => {
    it("二歩の局面では、対局の代わりに研究ノートへ渡す", () => {
        render(<Editor canOpenStudy />);
        openBox();
        press("双玉");
        press("先手の歩、残り18枚");
        press("5e");
        press("5d");
        expect(reasonOf(button("研究ノートで調べる"))).toBe("先手が二歩なので対局はできません");
        openStudy.mockClear();
        press("研究ノートで調べる");
        expect(openStudy).toHaveBeenCalledOnce();
    });

    it("研究ノートが無い画面では、両方を押せなくする", () => {
        render(<Editor canOpenStudy={false} />);
        openBox();
        press("詰将棋");
        expect(button("この局面に決める").disabled).toBe(true);
        expect(button("研究ノートで調べる").disabled).toBe(true);
    });
});

describe("盤の向き", () => {
    it("詰将棋を並べたときだけ、攻め方の先手を手前にする", () => {
        render(<Editor canOpenStudy />);
        showSenteSide.mockClear();
        openBox();
        press("双玉");
        press("全部の駒を駒箱へ");
        expect(showSenteSide).not.toHaveBeenCalled();
        press("詰将棋");
        expect(showSenteSide).toHaveBeenCalledOnce();
    });
});

it("選んだ駒から自分の別の駒を押すと、局面を変えずに選び直す", () => {
    render(<Editor canOpenStudy />);
    const start = latest;
    press("5i");
    press("7g");
    expect(latest).toEqual(start);
    press("5e");
    expect(latest.board["5e"]).toMatchObject({ owner: "sente", type: "P" });
    expect(latest.board["7g"]).toBeNull();
    expect(latest.board["5i"]).toMatchObject({ type: "K" });
});

describe("研究ノートの局面を並べる編集", () => {
    const studyPosition = { creating: false, onCancel: noop };

    it("主ボタンは研究ノートを作るの 1 つで、対局の開始局面を決める操作と相手の名前を出さない", () => {
        openStudy.mockClear();
        render(<Editor canOpenStudy studyPosition={studyPosition} />);

        expect(screen.getByRole("heading", { name: "研究ノートの局面を並べる" })).toBeTruthy();
        expect(screen.queryByRole("button", { name: /決める|研究ノートで調べる/ })).toBeNull();
        expect(screen.queryByText(/あなた|簡易AI|対局/)).toBeNull();
        const turn = screen.getByRole("group", { name: "手番" });
        expect(within(turn).getByRole("button", { name: "先手" })).toBeTruthy();
        expect(within(turn).getByRole("button", { name: "後手" })).toBeTruthy();

        press("この局面で研究ノートを作る");
        expect(openStudy).toHaveBeenCalledOnce();
    });

    it("対局できない片方だけの玉でも作れ、玉が 1 枚も無いときだけ理由を出して止める", () => {
        render(<Editor canOpenStudy studyPosition={studyPosition} />);
        const create = () => button("この局面で研究ノートを作る");
        openBox();
        press("詰将棋");
        expect(create().disabled).toBe(false);
        expect(create().getAttribute("aria-describedby")).toBeNull();

        press("全部の駒を駒箱へ");
        expect(create().disabled).toBe(true);
        expect(reasonOf(create())).toBe("玉を置くと、研究ノートを作れます");
    });

    it("狭い欄でも名前で用途が分かり、作っている間は押せない", () => {
        const { rerender } = render(
            <Editor canOpenStudy layout="bar" studyPosition={studyPosition} />,
        );
        const create = button("この局面で研究ノートを作る");
        expect(create.textContent).toBe("ノートを作る");
        rerender(
            <Editor
                canOpenStudy
                layout="bar"
                studyPosition={{ ...studyPosition, creating: true }}
            />,
        );
        expect(create.disabled).toBe(true);
        expect(create.textContent).toContain("作成中…");
        // 作り始めた後の編集は、ノートに入らない。
        for (const name of ["駒箱", "先手", "後手"])
            expect(button(name).matches(":disabled"), name).toBe(true);
    });
});
