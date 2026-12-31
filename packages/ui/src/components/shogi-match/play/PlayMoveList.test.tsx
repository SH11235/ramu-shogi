import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { KifMove } from "../utils/kifFormat";
import { PlayMoveList } from "./PlayMoveList";

const sampleMoves: KifMove[] = [
    {
        ply: 1,
        kifText: "▲７六歩(77)",
        displayText: "☗7六歩(77)",
        usiMove: "7g7f",
        elapsedMs: 3200,
        evalCp: 45,
    },
    { ply: 2, kifText: "△３四歩(33)", displayText: "☖3四歩(33)", usiMove: "3c3d" },
];

let kifMoves = sampleMoves;
let currentPly = 2;
const handlePlySelect = vi.fn();

vi.mock("../contexts/NavigationContext", () => ({
    useNavigation: () => ({
        kifMoves,
        navigationState: { currentPly },
        handlePlySelect,
    }),
}));

afterEach(() => {
    cleanup();
    currentPly = 2;
    kifMoves = sampleMoves;
    vi.restoreAllMocks();
    handlePlySelect.mockClear();
});

const rows = (): string[] =>
    within(screen.getByRole("list", { name: "棋譜" }))
        .getAllByRole("listitem")
        .map((item) => item.textContent ?? "");

describe("PlayMoveList", () => {
    it("1 手 1 行で、消費時間を右の列に出す（無い手は —）", () => {
        render(<PlayMoveList selectable={false} />);
        expect(rows()).toEqual(["1☗7六歩(77)3.2秒", "2☖3四歩(33)—"]);
    });

    it("評価値の列は showEval のときだけ出す", () => {
        render(<PlayMoveList selectable={false} showEval />);
        expect(rows()).toEqual(["1☗7六歩(77)3.2秒+45", "2☖3四歩(33)——"]);
    });

    it("対局中は見ている手までを出し、その手に aria-current を付ける", () => {
        currentPly = 1;
        render(<PlayMoveList selectable={false} upToCurrent />);
        expect(rows()).toEqual(["1☗7六歩(77)3.2秒"]);
        expect(screen.queryByRole("button")).toBeNull();
        const current = screen
            .getByRole("list", { name: "棋譜" })
            .querySelector('[aria-current="true"]');
        expect(current?.textContent).toBe("1☗7六歩(77)3.2秒");
    });

    it("終局後は手を押すとその局面へ移る", () => {
        render(<PlayMoveList selectable />);
        fireEvent.click(screen.getByRole("button", { name: /7六歩/ }));
        expect(handlePlySelect).toHaveBeenCalledWith(1);
    });

    /** 一覧は高さ 100px、行は 28px ごと（1 手目の上端は見出しのすぐ下）に並んでいるものとして測る。 */
    function stubLayout() {
        const original = HTMLElement.prototype.getBoundingClientRect;
        return vi
            .spyOn(HTMLElement.prototype, "getBoundingClientRect")
            .mockImplementation(function (this: HTMLElement) {
                const row = this.closest("li");
                const viewport = this.closest<HTMLElement>(".overflow-y-auto");
                if (row && viewport) {
                    const index = [...(row.parentElement?.children ?? [])].indexOf(row);
                    return new DOMRect(0, 28 + index * 28 - viewport.scrollTop, 100, 28);
                }
                if (viewport === this) return new DOMRect(0, 0, 100, 60);
                return original.call(this);
            });
    }
    const viewportOf = () => {
        const viewport = screen.getByRole("list", { name: "棋譜" }).parentElement;
        if (!viewport) throw new Error("棋譜のスクロール領域がありません");
        return viewport;
    };

    it("いまの行が見える所まで、ページは動かさず一覧だけを送る", () => {
        stubLayout();
        const scrollPage = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
        currentPly = 2;
        const { rerender } = render(<PlayMoveList selectable />);
        expect(viewportOf().scrollTop).toBe(24);

        currentPly = 1;
        rerender(<PlayMoveList selectable />);
        expect(viewportOf().scrollTop).toBe(0);
        expect(scrollPage).not.toHaveBeenCalled();
    });

    it("開始局面・一覧にない手では、一覧を先頭に戻す", () => {
        const { rerender } = render(<PlayMoveList selectable={false} />);
        for (const ply of [0, 99]) {
            viewportOf().scrollTop = 37;
            currentPly = ply;
            rerender(<PlayMoveList selectable={false} />);
            expect(viewportOf().scrollTop).toBe(0);
        }
    });

    it("空の一覧に行が現れたら、同じ手数のままでも送る", () => {
        stubLayout();
        currentPly = 2;
        kifMoves = [];
        const { rerender } = render(<PlayMoveList selectable={false} />);
        expect(screen.queryByRole("list", { name: "棋譜" })).toBeNull();

        kifMoves = sampleMoves;
        rerender(<PlayMoveList selectable={false} />);
        expect(viewportOf().scrollTop).toBe(24);
    });

    it("手が進まなくても、一覧の高さが変わったらいまの行を見える所へ戻す", () => {
        stubLayout();
        let notifyResize = () => {};
        vi.stubGlobal(
            "ResizeObserver",
            class {
                constructor(callback: () => void) {
                    notifyResize = callback;
                }
                observe() {}
                disconnect() {}
            },
        );
        render(<PlayMoveList selectable />);
        viewportOf().scrollTop = 0;
        notifyResize();
        expect(viewportOf().scrollTop).toBe(24);
        vi.unstubAllGlobals();
    });
});
