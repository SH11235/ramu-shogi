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
    it("puts the move count on its own line so a long reason cannot hide it", () => {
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
        const moves = screen.getByText("12手まで");
        expect(reason).not.toBe(moves);
        expect(reason.contains(moves)).toBe(false);
    });
});
