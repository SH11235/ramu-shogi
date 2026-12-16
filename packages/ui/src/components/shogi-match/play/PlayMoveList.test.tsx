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

    it("手数か表示行数が変わったときだけ、いまの行を一番近い位置に送る", () => {
        const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
        const { rerender } = render(<PlayMoveList selectable />);
        const list = screen.getByRole("list", { name: "棋譜" });
        const current = () => list.querySelector('[aria-current="true"]');
        expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
        expect(scroll.mock.contexts[0]).toBe(current());

        rerender(<PlayMoveList selectable showEval />);
        expect(scroll).toHaveBeenCalledTimes(1);

        currentPly = 1;
        rerender(<PlayMoveList selectable showEval />);
        expect(scroll).toHaveBeenCalledTimes(2);
        expect(scroll.mock.contexts[1]).toBe(current());
        expect(current()?.textContent).toContain("7六歩");

        rerender(<PlayMoveList selectable showEval upToCurrent />);
        expect(within(list).getAllByRole("listitem")).toHaveLength(1);
        expect(scroll).toHaveBeenCalledTimes(3);
        expect(scroll.mock.contexts[2]).toBe(current());
    });

    it("開始局面・一覧にない手では、行へ送らず一覧を先頭に戻す", () => {
        const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
        const { rerender } = render(<PlayMoveList selectable={false} />);
        const list = screen.getByRole("list", { name: "棋譜" });
        const viewport = list.parentElement;
        expect(viewport).not.toBeNull();
        if (!viewport) throw new Error("棋譜のスクロール領域がありません");
        scroll.mockClear();

        for (const ply of [0, 99]) {
            viewport.scrollTop = 37;
            currentPly = ply;
            rerender(<PlayMoveList selectable={false} />);
            expect(list.querySelector('[aria-current="true"]')).toBeNull();
            expect(viewport.scrollTop).toBe(0);
            expect(scroll).not.toHaveBeenCalled();
        }
    });

    it("空の一覧は送らず、同じ手数のまま行が現れたら送る", () => {
        kifMoves = [];
        const scroll = vi.spyOn(HTMLElement.prototype, "scrollIntoView");
        const { rerender } = render(<PlayMoveList selectable={false} />);
        expect(screen.queryByRole("list", { name: "棋譜" })).toBeNull();
        expect(scroll).not.toHaveBeenCalled();

        kifMoves = sampleMoves;
        rerender(<PlayMoveList selectable={false} />);
        const list = screen.getByRole("list", { name: "棋譜" });
        expect(scroll).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
        expect(scroll.mock.contexts[0]).toBe(list.querySelector('[aria-current="true"]'));
    });
});
