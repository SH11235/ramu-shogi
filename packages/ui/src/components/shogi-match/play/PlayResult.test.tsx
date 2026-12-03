import type { GameResult } from "@shogi/app-core";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PlayScreenConfig } from "../ShogiMatchContext";
import { ShogiMatchProvider } from "../ShogiMatchContext";
import { PlayResultHeadline } from "./PlayResult";

vi.mock("../contexts/MatchStateContext", () => ({
    useMatchState: () => ({ sides: { sente: { role: "human" }, gote: { role: "human" } } }),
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
    });
});
