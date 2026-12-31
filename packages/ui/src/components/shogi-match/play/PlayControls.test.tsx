import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { KifMove } from "../utils/kifFormat";
import { ConfirmButton, PlayMatchActions, PlayTurnStatus } from "./PlayControls";

const kifMoves: KifMove[] = [
    { ply: 1, kifText: "▲７六歩(77)", displayText: "☗7六歩(77)", usiMove: "7g7f" },
    { ply: 2, kifText: "△３四歩(33)", displayText: "☖3四歩(33)", usiMove: "3c3d" },
];
let currentPly = 2;
let phase: "playing" | "paused" | "finished" = "playing";
let play: Record<string, unknown> = {};
let gote: { role: string } = { role: "engine" };
let passState: Record<string, unknown> = {};
const newGame = vi.fn();
const handleUndo = vi.fn<() => Promise<void>>();

vi.mock("../contexts/NavigationContext", () => ({
    useNavigation: () => ({ kifMoves, navigationState: { currentPly } }),
}));
vi.mock("../contexts/MatchStateContext", () => ({
    useMatchState: () => ({
        position: {
            turn: currentPly % 2 === 0 ? "sente" : "gote",
            passRights: { sente: 2, gote: 1 },
        },
        sides: { sente: { role: "human" }, gote },
        moves: kifMoves.slice(0, currentPly).map((move) => move.usiMove),
        handleUndo,
        ...passState,
    }),
}));
vi.mock("../contexts/MatchSettingsContext", () => ({
    useMatchSettings: () => ({
        timeSettings: { sente: { enabled: false }, gote: { enabled: false } },
    }),
}));
vi.mock("../ShogiMatchContext", () => ({
    useShogiMatchConfig: () => ({
        play: {
            phase,
            inCheck: false,
            startNotice: null,
            startPly: 0,
            saved: true,
            newGame,
            ...play,
        },
    }),
}));

afterEach(() => {
    cleanup();
    currentPly = 2;
    phase = "playing";
    play = {};
    gote = { role: "engine" };
    passState = {};
});

/** 画面に見えている文（読み上げだけの文は除く）。 */
const shownText = (element: HTMLElement): string => {
    const copy = element.cloneNode(true) as HTMLElement;
    for (const hidden of copy.querySelectorAll(".sr-only")) hidden.remove();
    return copy.textContent ?? "";
};
/** 読み上げる文（見た目だけの短い形は除く）。 */
const spokenText = (element: HTMLElement): string => {
    const copy = element.cloneNode(true) as HTMLElement;
    for (const hidden of copy.querySelectorAll("[aria-hidden]")) hidden.remove();
    return copy.textContent ?? "";
};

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

    it("none では短い形を見せて全文を読み上げ、手数も開始局面の印も出さない（スマホ）", () => {
        for (const ply of [2, 0]) {
            currentPly = ply;
            render(<PlayTurnStatus plies="none" />);
            const status = screen.getByRole("status");
            expect(shownText(status)).toBe("あなたの番");
            expect(spokenText(status)).toBe("あなたの番です");
            cleanup();
        }
        currentPly = 1;
        render(<PlayTurnStatus plies="none" />);
        expect(shownText(screen.getByRole("status"))).toBe("相手の番");
        expect(spokenText(screen.getByRole("status"))).toBe("相手が考えています…");
    });

    it("振り駒の結果は、狭い行では自分の先後を手番の文の頭に置く", () => {
        play = { startNotice: "振り駒の結果、あなたは先手です" };
        currentPly = 0;
        render(<PlayTurnStatus plies="none" />);
        const status = screen.getByRole("status");
        expect(shownText(status)).toBe("先手・あなたの番");
        expect(spokenText(status)).toContain("振り駒の結果、あなたは先手です");
    });

    it("人 対 人の王手は、狭い行では手番の側の名前と短い札にする", () => {
        gote = { role: "human" };
        render(<PlayTurnStatus plies="none" />);
        expect(shownText(screen.getByRole("status"))).toBe("先手の番");
        cleanup();

        play = { inCheck: true };
        render(<PlayTurnStatus plies="none" />);
        expect(shownText(screen.getByRole("status"))).toBe("王手先手");
        expect(spokenText(screen.getByRole("status"))).toContain("先手の番");
    });

    it("一時停止中の案内は、対局を残せているときだけ出す", () => {
        phase = "paused";
        const { rerender } = render(<PlayTurnStatus plies="none" />);
        expect(screen.getByRole("status").textContent).toBe(
            "一時停止中やめても、あとから続きを指せます",
        );
        play = { saved: false };
        rerender(<PlayTurnStatus plies="none" />);
        expect(screen.getByRole("status").textContent).toBe("一時停止中");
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

describe("PlayMatchActions", () => {
    it("対局をやめる確認では、続ける方を「キャンセル」、終える方を「対局をやめる」と書く", () => {
        phase = "paused";
        render(<PlayMatchActions />);
        fireEvent.click(screen.getByRole("button", { name: "対局をやめる" }));
        const dialog = within(screen.getByRole("alertdialog"));
        expect(dialog.getAllByRole("button").map(({ textContent }) => textContent)).toEqual([
            "キャンセル",
            "対局をやめる",
        ]);
        expect(newGame).not.toHaveBeenCalled();
        fireEvent.click(dialog.getByRole("button", { name: "対局をやめる" }));
        expect(newGame).toHaveBeenCalledTimes(1);
    });

    const undo = () => screen.getByRole<HTMLButtonElement>("button", { name: "待った" });

    it("時間無制限の対局でも一時停止できる", () => {
        render(<PlayMatchActions />);
        expect(
            screen.getAllByRole<HTMLButtonElement>("button").map((button) => button.textContent),
        ).toEqual(["待った", "一時停止", "投了"]);
        expect(screen.getByRole<HTMLButtonElement>("button", { name: "一時停止" }).disabled).toBe(
            false,
        );
    });

    it("AI が考えている間は 1 手指していれば、自分の番では 2 手進んでいれば待ったを押せる", () => {
        currentPly = 1;
        const { rerender } = render(<PlayMatchActions />);
        expect(undo().disabled).toBe(false);
        // 引き継いだ棋譜の後の、AI の初手。取り消す自分の手はまだ無い。
        currentPly = 2;
        play = { startPly: 1 };
        rerender(<PlayMatchActions />);
        expect(undo().disabled).toBe(true);
        play = { startPly: 0 };
        rerender(<PlayMatchActions />);
        expect(undo().disabled).toBe(false);
    });

    it("待ったを押してから盤が戻るまで、処理中と示し、続けて押しても 1 度だけ戻す", async () => {
        let finish = () => {};
        handleUndo.mockReturnValue(
            new Promise<void>((resolve) => {
                finish = resolve;
            }),
        );
        render(<PlayMatchActions />);
        fireEvent.click(undo());
        expect(undo().getAttribute("aria-busy")).toBe("true");
        fireEvent.click(undo());
        expect(handleUndo).toHaveBeenCalledOnce();
        await act(async () => finish());
        expect(undo().getAttribute("aria-busy")).toBe("false");
    });

    it.each([
        ["PC", false, "パス"],
        ["スマホ", true, "パス2"],
    ])("残り 1 秒でも、パスは確かめのダイアログを出さずにすぐ指す（%s）", (_, compact, text) => {
        const handlePassMove = vi.fn();
        passState = {
            shouldRenderPassButton: true,
            canMakePassMove: true,
            handlePassMove,
            clocks: {
                sente: { mainMs: 0, byoyomiMs: 1_000 },
                gote: { mainMs: 0, byoyomiMs: 10_000 },
                ticking: "sente",
            },
        };
        render(<PlayMatchActions compact={compact} />);
        const pass = screen.getByRole("button", { name: "パスする" });
        expect(pass.textContent).toBe(text);
        fireEvent.click(pass);
        expect(handlePassMove).toHaveBeenCalledOnce();
        expect(screen.queryByRole("alertdialog")).toBeNull();
    });

    it("押せないパスも、押したことを伝えて理由を知らせられるようにする", () => {
        const handlePassMove = vi.fn();
        passState = {
            shouldRenderPassButton: true,
            canMakePassMove: false,
            passButtonDisabledReason: "in-check",
            handlePassMove,
        };
        render(<PlayMatchActions compact />);
        const pass = screen.getByRole("button", { name: "王手されているためパスできません" });
        expect(pass.getAttribute("aria-disabled")).toBe("true");
        fireEvent.click(pass);
        expect(handlePassMove).toHaveBeenCalledOnce();
    });

    it("PC では一時停止中も待ったを押せないまま残し、再開を一時停止と同じ場所に出す", () => {
        phase = "paused";
        const { rerender } = render(<PlayMatchActions />);
        expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
            "待った",
            "対局を再開",
            "対局をやめる",
        ]);
        expect(undo().disabled).toBe(true);
        rerender(<PlayMatchActions compact />);
        expect(screen.queryByRole("button", { name: "待った" })).toBeNull();
    });
});
