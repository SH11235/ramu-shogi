import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { KifMove } from "../utils/kifFormat";
import { ConfirmButton, PlayTurnStatus } from "./PlayControls";

const kifMoves: KifMove[] = [
    { ply: 1, kifText: "▲７六歩(77)", displayText: "☗7六歩(77)", usiMove: "7g7f" },
    { ply: 2, kifText: "△３四歩(33)", displayText: "☖3四歩(33)", usiMove: "3c3d" },
];
let currentPly = 2;
let phase: "playing" | "finished" = "playing";

vi.mock("../contexts/NavigationContext", () => ({
    useNavigation: () => ({ kifMoves, navigationState: { currentPly } }),
}));
vi.mock("../contexts/MatchStateContext", () => ({
    useMatchState: () => ({
        position: { turn: currentPly % 2 === 0 ? "sente" : "gote" },
        sides: { sente: { role: "human" }, gote: { role: "engine" } },
        moves: kifMoves.slice(0, currentPly).map((move) => move.usiMove),
    }),
}));
vi.mock("../ShogiMatchContext", () => ({
    useShogiMatchConfig: () => ({ play: { phase, inCheck: false, startNotice: null } }),
}));

afterEach(() => {
    cleanup();
    currentPly = 2;
    phase = "playing";
});

describe("PlayTurnStatus", () => {
    it("既定では手数を出す", () => {
        render(<PlayTurnStatus />);
        expect(screen.getByRole("status").textContent).toBe("あなたの番です2手経過");
    });

    it("lastMove では、対局中は手数の代わりに直前の手を出し、終局後は手数に戻す", () => {
        const { rerender } = render(<PlayTurnStatus plies="lastMove" />);
        expect(screen.getByRole("status").textContent).toBe("あなたの番です2☖3四歩");
        phase = "finished";
        rerender(<PlayTurnStatus plies="lastMove" />);
        expect(screen.getByRole("status").textContent).toBe("終局2手経過");
    });

    it("hideAfterFirst では 1 手目から手数を出さず、開始局面の印は残す", () => {
        const { rerender } = render(<PlayTurnStatus plies="hideAfterFirst" />);
        expect(screen.getByRole("status").textContent).toBe("あなたの番です");
        currentPly = 0;
        rerender(<PlayTurnStatus plies="hideAfterFirst" />);
        expect(screen.getByRole("status").textContent).toBe("あなたの番です開始局面");
    });
});

describe("ConfirmButton", () => {
    it("確認を開いたまま外されたら、閉じたと知らせる", () => {
        const onOpenChange = vi.fn();
        const { unmount } = render(
            <ConfirmButton
                label="対局をやめる"
                title="対局をやめますか？"
                description="設定の画面に戻ります。"
                actionLabel="やめる"
                onConfirm={vi.fn()}
                onOpenChange={onOpenChange}
            />,
        );
        fireEvent.click(screen.getByRole("button", { name: "対局をやめる" }));
        expect(screen.getByRole("alertdialog")).toBeTruthy();
        expect(onOpenChange).toHaveBeenLastCalledWith(true);
        unmount();
        expect(onOpenChange).toHaveBeenLastCalledWith(false);
    });
});
