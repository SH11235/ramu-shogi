import type { GameResult } from "@shogi/app-core";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PlayScreenConfig } from "../ShogiMatchContext";
import { ShogiMatchProvider } from "../ShogiMatchContext";
import { PlayResultHeadline } from "./PlayResult";

const sides = vi.hoisted(() => ({
    sente: { role: "human" },
    gote: { role: "human" },
}));
vi.mock("../contexts/MatchStateContext", () => ({
    useMatchState: () => ({ sides }),
}));

const PERPETUAL: GameResult = {
    winner: "gote",
    reason: { kind: "perpetual_check", loser: "sente" },
    totalMoves: 12,
};

describe("PlayResultHeadline", () => {
    it("shows the reason without the side and the move count on its own line", () => {
        const play = {
            gameResult: PERPETUAL,
            hintCount: 0,
            playerNames: { sente: "先手", gote: "後手" },
        } as unknown as PlayScreenConfig;
        render(
            <ShogiMatchProvider config={{ play }}>
                <PlayResultHeadline />
            </ShogiMatchProvider>,
        );
        // 勝敗は見出しで分かるので、狭い幅でも「千日手」まで読めるよう側の名前を省く。
        const reason = screen.getByText("連続王手の千日手");
        const moves = screen.getByText("12手まで");
        expect(reason).not.toBe(moves);
        expect(reason.contains(moves)).toBe(false);
        // 省かれても全文を確かめられるよう、title と読み上げには名前つきの全文を渡す。
        const full = screen.getByText("先手の連続王手の千日手");
        expect(full.className).toContain("sr-only");
        expect(reason.closest("p")?.getAttribute("title")).toBe("先手の連続王手の千日手");
        expect(screen.getByText("☖勝").getAttribute("aria-hidden")).toBe("true");
    });

    it("keeps the hint count out of the row and has a short headline for narrow widths", () => {
        sides.gote.role = "engine";
        const play = {
            gameResult: PERPETUAL,
            hintCount: 1,
            playerNames: { sente: "あなた", gote: "簡易AI" },
        } as unknown as PlayScreenConfig;
        render(
            <ShogiMatchProvider config={{ play }}>
                <PlayResultHeadline />
            </ShogiMatchProvider>,
        );
        expect(screen.getByText("12手まで").textContent).toBe("12手まで");
        expect(screen.queryByText(/ヒント/)).toBeNull();
        // 短い形への切り替えは結果の欄の幅（コンテナクエリ）で決め、読み上げは常に長い形にする。
        expect(screen.getByRole("heading", { name: "あなたの負け" })).toBeTruthy();
        expect(screen.getByText("負け").className).toContain("@max-[15rem]:inline");
        sides.gote.role = "human";
    });
});
