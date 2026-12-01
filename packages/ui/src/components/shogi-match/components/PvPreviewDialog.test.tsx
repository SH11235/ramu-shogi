import { createInitialPositionState } from "@shogi/app-core";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PvPreviewDialog } from "./PvPreviewDialog";

describe("PvPreviewDialog の持ち駒", () => {
    it("盤面の画面と同じく、持っている駒だけを出す", () => {
        const initial = createInitialPositionState();
        const startPosition = {
            ...initial,
            hands: { ...initial.hands, sente: { ...initial.hands.sente, B: 1 } },
        };
        render(
            <PvPreviewDialog
                onClose={() => {}}
                pv={["7g7f"]}
                startPosition={startPosition}
                ply={1}
            />,
        );

        const hands = screen.getAllByTestId("hand-pieces-actual");
        expect(hands).toHaveLength(1);
        const hand = hands[0] as HTMLElement;
        expect(within(hand).getByAltText("先手の角")).toBeDefined();
        expect(within(hand).queryByAltText("先手の飛")).toBeNull();
    });
});

describe("読み筋の評価値", () => {
    it.each([
        [Number.POSITIVE_INFINITY, "[mate +]"],
        [Number.NEGATIVE_INFINITY, "[mate -]"],
        [5, "[mate 5]"],
        [-3, "[mate -3]"],
        [0, "[mate 0]"],
        [Number.NaN, "[+25]"],
        [undefined, "[+25]"],
    ] as const)("mate スコア %s に対する見出しの評価表示は %j", (evalMate, expected) => {
        render(
            <PvPreviewDialog
                onClose={() => {}}
                pv={["7g7f"]}
                startPosition={createInitialPositionState()}
                ply={5}
                evalCp={25}
                evalMate={evalMate}
                flipBoard
            />,
        );
        expect(screen.getByRole("heading").textContent).toBe(`5手目を指した後の読み筋${expected}`);
    });
});

describe("PvPreviewDialog の盤の向き", () => {
    it("開いた画面の盤が反転していれば、後手を手前にして描く", () => {
        render(
            <PvPreviewDialog
                onClose={() => {}}
                pv={["7g7f"]}
                startPosition={createInitialPositionState()}
                ply={1}
                flipBoard
            />,
        );

        const cells = [...screen.getByRole("dialog").querySelectorAll("[data-square]")];
        expect(cells[0]?.getAttribute("data-square")).toBe("1i");
        expect(cells).toHaveLength(81);
        expect(cells.every((cell) => cell.matches(":disabled"))).toBe(true);
        expect(cells[0]?.getAttribute("aria-label")).toContain("先手の香");
    });
});

describe("読み筋の送り", () => {
    it("端まで送ったボタンはフォーカスを保持して次の Tab の候補から外れる", () => {
        render(
            <PvPreviewDialog
                onClose={() => {}}
                pv={["7g7f"]}
                startPosition={createInitialPositionState()}
                ply={0}
            />,
        );

        const start = screen.getByRole("button", { name: "|<" });
        const end = screen.getByRole("button", { name: ">|" });
        for (const [target, reverse] of [
            [end, start],
            [start, end],
        ] as const) {
            target.focus();
            fireEvent.click(target);
            expect(target.matches(":disabled")).toBe(false);
            expect(target.getAttribute("aria-disabled")).toBe("true");
            expect(document.activeElement).toBe(target);
            expect(target.tabIndex).toBe(-1);
            expect(reverse.tabIndex).toBe(0);
        }
    });
});
