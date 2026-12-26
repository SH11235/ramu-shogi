import type { GameResult } from "@shogi/app-core";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PlayScreenConfig } from "../ShogiMatchContext";
import { ShogiMatchProvider } from "../ShogiMatchContext";
import { PlayResultCard, PlayResultHeadline } from "./PlayResult";

const sides = vi.hoisted(() => ({
    sente: { role: "human" },
    gote: { role: "human" },
}));
vi.mock("../contexts/MatchStateContext", () => ({
    useMatchState: () => ({ sides, displaySettings: { showEngineReading: false } }),
}));
vi.mock("../contexts/NavigationContext", () => ({
    useNavigation: () => ({ handleCopyKif: () => "", kifMoves: [] }),
}));

const PERPETUAL: GameResult = {
    winner: "gote",
    reason: { kind: "perpetual_check", loser: "sente" },
    totalMoves: 12,
};

describe("PlayResultCard singleRow", () => {
    function renderRow(
        openStudy: PlayScreenConfig["openStudy"],
        openInBook: PlayScreenConfig["openInBook"] = null,
    ) {
        const newGame = vi.fn();
        const rematch = vi.fn();
        const openResultDialog = vi.fn();
        const play = {
            gameResult: PERPETUAL,
            newGame,
            rematch,
            openStudy,
            openInBook,
            openResultDialog,
        } as unknown as PlayScreenConfig;
        render(
            <ShogiMatchProvider config={{ play }}>
                <PlayResultCard singleRow hideSummary />
            </ShogiMatchProvider>,
        );
        return { newGame, rematch, openResultDialog };
    }

    it("reopens the result and offers the same play-again and study actions as the sheet", () => {
        const openStudy = vi.fn();
        const { newGame, rematch, openResultDialog } = renderRow(openStudy);
        const result = screen.getByRole("button", { name: "結果" });
        const again = screen.getByRole("button", { name: "もう一局" });
        const study = screen.getByRole("button", { name: "研究ノートで開く" });
        expect(screen.getAllByRole("button")).toEqual([result, again, study]);
        expect(result.getAttribute("data-usage-action")).toBe("play.reopen_result");

        fireEvent.click(result);
        expect(openResultDialog).toHaveBeenCalledTimes(1);

        fireEvent.click(again);
        expect(rematch).toHaveBeenCalledTimes(1);
        expect(newGame).not.toHaveBeenCalled();

        fireEvent.click(study);
        expect(openStudy).toHaveBeenCalledTimes(1);
    });

    it("puts the study and the book in one menu so that the row stays on one line", () => {
        const openStudy = vi.fn();
        const openInBook = vi.fn();
        renderRow(openStudy, openInBook);
        expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
            "結果",
            "もう一局",
            "調べる",
        ]);
        fireEvent.click(screen.getByRole("button", { name: "調べる" }));
        fireEvent.click(screen.getByRole("button", { name: "定跡で見る" }));
        expect(openInBook).toHaveBeenCalledTimes(1);
        fireEvent.click(screen.getByRole("button", { name: "研究ノートで開く" }));
        expect(openStudy).toHaveBeenCalledTimes(1);
    });

    it("keeps the result and play-again actions when study is unavailable", () => {
        renderRow(null);
        expect(screen.getAllByRole("button")).toEqual([
            screen.getByRole("button", { name: "結果" }),
            screen.getByRole("button", { name: "もう一局" }),
        ]);
    });
});

describe("PlayResultCard", () => {
    it("offers the book next to the study, and only when it can be opened", () => {
        const play = { gameResult: PERPETUAL, openStudy: vi.fn(), openInBook: vi.fn() };
        const card = (openInBook: (() => void) | null) => (
            <ShogiMatchProvider
                config={{ play: { ...play, openInBook } as unknown as PlayScreenConfig }}
            >
                <PlayResultCard hideSummary />
            </ShogiMatchProvider>
        );
        const { rerender } = render(card(play.openInBook));
        fireEvent.click(screen.getByRole("button", { name: "定跡で見る" }));
        expect(play.openInBook).toHaveBeenCalledTimes(1);
        rerender(card(null));
        expect(screen.queryByRole("button", { name: "定跡で見る" })).toBeNull();
    });
});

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
