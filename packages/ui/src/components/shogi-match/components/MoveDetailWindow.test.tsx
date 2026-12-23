import { applyMoveWithState, createInitialPositionState } from "@shogi/app-core";
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DISPLAY_SETTINGS_STORAGE_KEY } from "../hooks/useBoardPattern";
import { EvalGraphModal } from "./EvalGraphModal";
import { MobileAnalysisSheet } from "./MobileAnalysisSheet";
import { MoveDetailWindow } from "./MoveDetailWindow";

function windowElement(): HTMLElement {
    const element = screen.getByRole("toolbar", { name: "ウィンドウ移動ハンドル" }).parentElement;
    if (!element) throw new Error("ウィンドウが見つからない");
    return element;
}

describe("MoveDetailWindow", () => {
    it("見出しの帯に手の情報を出し、閉じるボタンで閉じる", () => {
        const onClose = vi.fn();
        render(
            <MoveDetailWindow
                move={{
                    ply: 1,
                    kifText: "▲７六歩(77)",
                    displayText: "☗7六歩(77)",
                    usiMove: "7g7f",
                    elapsedMs: 3000,
                }}
                position={createInitialPositionState()}
                onClose={onClose}
            />,
        );
        const toolbar = screen.getByRole("toolbar", { name: "ウィンドウ移動ハンドル" });
        expect(toolbar.textContent).toContain("詳細");
        expect(toolbar.textContent).toContain("1手目");
        expect(toolbar.textContent).toContain("☗7六歩(77)");
        expect(windowElement().style.width).toBe("320px");
        expect(windowElement().className).toContain("z-window");
        fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
        expect(onClose).toHaveBeenCalledTimes(1);
    });
});

describe("EvalGraphModal", () => {
    it("閉じている間は描かず、開くと 600x400 の窓に評価値推移を出す", () => {
        const props = { evalHistory: [], currentPly: 0, onClose: () => {} };
        const { rerender } = render(<EvalGraphModal {...props} open={false} />);
        expect(screen.queryByRole("toolbar")).toBeNull();
        rerender(<EvalGraphModal {...props} open />);
        expect(screen.getByText("評価値推移")).toBeTruthy();
        expect(windowElement().style.width).toBe("600px");
        expect(windowElement().style.height).toBe("400px");
    });
});

describe("読み筋の一覧の表記", () => {
    afterEach(() => localStorage.clear());

    // 角交換の直後。読み筋の最初の手は、直前の手と同じマスの銀で取り返す。
    const moves = ["7g7f", "3c3d", "8h2b+"];
    const position = moves.reduce((current, usi) => {
        const result = applyMoveWithState(current, usi);
        if (!result.ok) throw new Error(usi);
        return result.next;
    }, createInitialPositionState());
    const move = {
        ply: 3,
        kifText: "",
        displayText: "",
        usiMove: "8h2b+",
        evalCp: 0,
        pv: ["3a2b", "2g2f"],
    };
    const nothing = () => {};
    const lists = {
        PC: () => <MoveDetailWindow move={move} position={position} onClose={nothing} />,
        スマホ: () => (
            <MobileAnalysisSheet
                open
                onOpenChange={nothing}
                onCloseAutoFocus={nothing}
                evalHistory={[]}
                currentPly={3}
                totalPly={3}
                move={move}
                position={position}
                onPlySelect={nothing}
                onBack={nothing}
                onForward={nothing}
                onToStart={nothing}
                onToEnd={nothing}
                onBackTen={nothing}
                onForwardTen={nothing}
            />
        ),
    };

    it.each([
        ["PC", "japanese", "☖同　銀(31)→☗2六歩(27)"],
        ["PC", "western", "☖ Sx22→☗ P-26"],
        ["スマホ", "japanese", "☖同　銀(31)→☗2六歩(27)"],
        ["スマホ", "western", "☖ Sx22→☗ P-26"],
    ] as const)("%s の一覧は %s の設定で書く", (place, moveNotation, expected) => {
        localStorage.setItem(DISPLAY_SETTINGS_STORAGE_KEY, JSON.stringify({ moveNotation }));
        render(lists[place]());
        expect(document.body.textContent).toContain(expected);
    });
});
