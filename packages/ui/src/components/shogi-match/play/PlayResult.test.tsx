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
    it("keeps the move count apart from the reason so only the reason is shortened", () => {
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
        const reason = screen.getByText("先手の連続王手の千日手");
        const moves = screen.getByText("・ 12手まで");
        expect(reason.className).toContain("line-clamp-2");
        expect(moves.className).toContain("whitespace-nowrap");
        expect(reason.contains(moves)).toBe(false);
    });
});
