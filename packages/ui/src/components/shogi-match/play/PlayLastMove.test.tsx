import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { KifMove } from "../utils/kifFormat";
import { lastMoveFit, PlayLastMoveButton } from "./PlayLastMove";

const kifMoves: KifMove[] = [
    { ply: 1, kifText: "▲７六歩(77)", displayText: "☗7六歩(77)", usiMove: "7g7f" },
    { ply: 2, kifText: "△３四歩(33)", displayText: "☖3四歩(33)", usiMove: "3c3d" },
    { ply: 3, kifText: "▲同　角成(88)", displayText: "☗同　角成(88)", usiMove: "8h3d+" },
];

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
    handlePlySelect.mockClear();
});

describe("PlayLastMoveButton", () => {
    it("盤に出している局面までの最後の手を、移動元を省いて手数と並べる", () => {
        render(<PlayLastMoveButton showSearch={false} />);
        const button = screen.getByRole("button", { name: "2手目 ☖3四歩。棋譜を開く" });
        expect(button.textContent).toBe("2☖3四歩›");
    });

    it("「同　」の空きを詰める", () => {
        currentPly = 3;
        render(<PlayLastMoveButton showSearch={false} />);
        expect(screen.getByRole("button").textContent).toBe("3☗同角成›");
    });

    it("開始局面では同じ枠に「開始局面」を出し、押せる部品にしない", () => {
        currentPly = 0;
        const { container } = render(<PlayLastMoveButton showSearch={false} />);
        expect(container.textContent).toBe("開始局面");
        expect(screen.queryByRole("button")).toBeNull();
    });

    it("押すと棋譜を開き、対局中の一覧は押しても局面を動かさない", () => {
        render(<PlayLastMoveButton showSearch={false} />);
        fireEvent.click(screen.getByRole("button", { name: "2手目 ☖3四歩。棋譜を開く" }));
        const sheet = screen.getByRole("dialog", { name: "棋譜" });
        const list = within(sheet).getByRole("list", { name: "棋譜" });
        expect(within(list).getAllByRole("listitem")).toHaveLength(2);
        expect(within(list).queryByRole("button")).toBeNull();
        expect(handlePlySelect).not.toHaveBeenCalled();
    });
});

describe("lastMoveFit", () => {
    it("ふだんの手は手数と並べ、長い手は手数を省き、さらに長い手は文字を小さくする", () => {
        expect(lastMoveFit(2, "☖3四歩")).toEqual({ showPly: true, small: false });
        expect(lastMoveFit(56, "☗3三角成")).toEqual({ showPly: true, small: false });
        expect(lastMoveFit(124, "☗3三角成")).toEqual({ showPly: false, small: false });
        expect(lastMoveFit(31, "☗2二銀不成")).toEqual({ showPly: false, small: false });
        expect(lastMoveFit(124, "☖同銀右上不成")).toEqual({ showPly: false, small: true });
        expect(lastMoveFit(124, "☗3三銀左上不成")).toEqual({ showPly: false, small: true });
    });
});
