import { createInitialPositionState } from "@shogi/app-core";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { convertPvToDisplay } from "../utils/kifFormat";
import { PvPreviewDialog } from "./PvPreviewDialog";

function Candidate() {
    const [open, setOpen] = useState(false);
    return (
        <>
            <button type="button" onClick={() => setOpen(true)}>
                候補を確認
            </button>
            {open && (
                <PvPreviewDialog
                    onClose={() => setOpen(false)}
                    pv={["7g7f"]}
                    startPosition={createInitialPositionState()}
                    ply={1}
                />
            )}
        </>
    );
}

it("読み筋の盤面を閉じると開いた候補の操作へ戻る", async () => {
    render(<Candidate />);
    const button = screen.getByRole("button", { name: "候補を確認" });
    button.focus();
    fireEvent.click(button);
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    await waitFor(() => expect(document.activeElement).toBe(button));
});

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
        [Number.POSITIVE_INFINITY, "[☗詰み]"],
        [Number.NEGATIVE_INFINITY, "[☖詰み]"],
        [5, "[☗詰み5手]"],
        [-3, "[☖詰み3手]"],
        [0, "[☗詰み]"],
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
    it("途中の局面から開いた読み筋の始まりを、棋譜の開始局面と書かない", () => {
        render(
            <PvPreviewDialog
                onClose={() => {}}
                startPosition={createInitialPositionState()}
                ply={4}
                pv={["7g7f", "3c3d"]}
            />,
        );
        const dialog = screen.getByRole("dialog");
        expect(within(dialog).getByText("0/2手")).toBeTruthy();
        expect(dialog.textContent).not.toContain("開始局面");
    });

    it("まだ見えていない手が残っている側だけ、読み筋の列の端を薄くする", () => {
        const startPosition = createInitialPositionState();
        const pv = ["7g7f", "3c3d"];
        render(
            <PvPreviewDialog onClose={() => {}} startPosition={startPosition} ply={0} pv={pv} />,
        );
        const [first] = convertPvToDisplay(pv, startPosition);
        const list = screen.getByRole("button", { name: first.displayText }).parentElement;
        if (!list) throw new Error("読み筋のリストがありません");
        Object.defineProperties(list, {
            clientWidth: { value: 100 },
            scrollWidth: { value: 300 },
        });
        const fadedAt = (scrollLeft: number) => {
            list.scrollLeft = scrollLeft;
            fireEvent.scroll(list);
            const mask = list.className.match(/\[mask-image:[^\]]*\]/)?.[0] ?? "";
            return {
                left: /to_left|to_right,transparent/.test(mask),
                right: /to_right.*transparent\)/.test(mask),
            };
        };
        expect(fadedAt(0)).toEqual({ left: false, right: true });
        expect(fadedAt(90)).toEqual({ left: true, right: true });
        expect(fadedAt(200)).toEqual({ left: true, right: false });
    });

    it("手を送ったときだけ選んだ手を見える位置に送り、開始局面で先頭に戻す", () => {
        const startPosition = createInitialPositionState();
        const pv = ["7g7f", "3c3d"];
        const [firstMove, secondMove] = convertPvToDisplay(pv, startPosition);
        const props = { onClose: () => {}, startPosition, ply: 0, pv };
        const scroll = vi
            .spyOn(HTMLElement.prototype, "scrollIntoView")
            .mockImplementation(() => {});
        try {
            const { rerender } = render(<PvPreviewDialog {...props} />);
            const dialog = within(screen.getByRole("dialog"));
            const first = dialog.getByRole("button", { name: firstMove.displayText });
            const second = dialog.getByRole("button", { name: secondMove.displayText });
            const list = first.parentElement;
            if (!list) throw new Error("読み筋のリストがありません");
            expect(scroll).not.toHaveBeenCalled();

            fireEvent.click(first);
            expect(scroll.mock.contexts).toEqual([first]);
            expect(scroll).toHaveBeenLastCalledWith({ block: "nearest", inline: "nearest" });

            rerender(<PvPreviewDialog {...props} evalCp={80} />);
            expect(scroll.mock.contexts).toEqual([first]);

            expect(fireEvent.keyDown(window, { key: "ArrowRight", altKey: true })).toBe(true);
            expect(first.getAttribute("aria-current")).toBe("true");
            fireEvent.keyDown(window, { key: "ArrowRight" });
            expect(scroll.mock.contexts).toEqual([first, second]);
            expect(second.getAttribute("aria-current")).toBe("true");

            fireEvent.keyDown(window, { key: "ArrowLeft" });
            expect(scroll.mock.contexts).toEqual([first, second, first]);
            expect(first.getAttribute("aria-current")).toBe("true");

            list.scrollLeft = 180;
            fireEvent.keyDown(window, { key: "Home" });
            expect(list.scrollLeft).toBe(0);
            expect(scroll.mock.contexts).toEqual([first, second, first]);
        } finally {
            scroll.mockRestore();
        }
    });

    it("同じ指し手を含む読み筋を差し替えても、古い手のボタンを残さない", () => {
        const startPosition = createInitialPositionState();
        const pv = ["5i5h", "5a5b", "5h5i", "5b5a", "5i5h"];
        const [repeatedMove] = convertPvToDisplay(pv, startPosition);
        const replacement = ["7g7f"];
        const [newMove] = convertPvToDisplay(replacement, startPosition);
        const props = { onClose: () => {}, startPosition, ply: 0 };
        const { rerender } = render(<PvPreviewDialog {...props} pv={pv.slice(0, -1)} />);
        const getRepeated = () =>
            within(screen.getByRole("dialog")).queryAllByRole("button", {
                name: repeatedMove.displayText,
            });
        const [prefix] = getRepeated();
        prefix.focus();
        fireEvent.click(prefix);
        rerender(<PvPreviewDialog {...props} pv={pv} />);

        const copies = getRepeated();
        expect(copies).toHaveLength(2);
        expect(copies[0]).toBe(prefix);
        expect(document.activeElement).toBe(prefix);
        expect(prefix.getAttribute("aria-current")).toBe("true");
        fireEvent.click(copies[1]);
        expect(copies[0].hasAttribute("aria-current")).toBe(false);
        expect(copies[1].getAttribute("aria-current")).toBe("true");

        rerender(<PvPreviewDialog {...props} pv={replacement} />);

        expect(getRepeated()).toHaveLength(0);
        const replacementButton = within(screen.getByRole("dialog")).getByRole("button", {
            name: newMove.displayText,
        });
        expect(replacementButton.getAttribute("aria-current")).toBe("true");
    });

    it("端まで送ったボタンはフォーカスを保持して次の Tab の候補から外れる", () => {
        render(
            <PvPreviewDialog
                onClose={() => {}}
                pv={["7g7f"]}
                startPosition={createInitialPositionState()}
                ply={0}
            />,
        );

        const start = screen.getByRole("button", { name: "読み筋の最初へ" });
        const end = screen.getByRole("button", { name: "読み筋の最後へ" });
        expect(screen.getByRole("button", { name: "読み筋を1手戻る" })).toBeDefined();
        expect(screen.getByRole("button", { name: "読み筋を1手進む" })).toBeDefined();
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
