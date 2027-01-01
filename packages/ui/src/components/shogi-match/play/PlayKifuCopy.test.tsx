import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PlayScreenConfig } from "../ShogiMatchContext";
import { ShogiMatchProvider } from "../ShogiMatchContext";
import { PlayKifuSheetButton } from "./PlayEngineReading";
import { KifuCopyButtons } from "./PlayKifuCopy";

let navigation: { startSfen: string; usiMoves: string[] };
vi.mock("../contexts/MatchStateContext", () => ({
    useMatchState: () => ({ sides: { sente: { role: "human" }, gote: { role: "engine" } } }),
}));
vi.mock("../contexts/NavigationContext", () => ({
    useNavigation: () => ({
        handleCopyKif: () => "KIF-TEXT",
        kifMoves: navigation.usiMoves.map((usiMove, index) => ({
            ply: index + 1,
            kifText: "",
            displayText: "",
            usiMove,
        })),
        kifuTree: { startSfen: navigation.startSfen },
        navigationState: {
            currentPly: navigation.usiMoves.length,
            totalPly: navigation.usiMoves.length,
        },
    }),
}));

const writeText = vi.fn(() => Promise.resolve());

const play = {
    phase: "finished",
    playerNames: { sente: "あなた", gote: "簡易AI" },
} as unknown as PlayScreenConfig;

function renderButtons() {
    render(
        <ShogiMatchProvider config={{ play }}>
            <KifuCopyButtons />
        </ShogiMatchProvider>,
    );
}

/** 見えている結果の文（場所を空けておくための、見えない同じ文は数えない）。 */
const copyResult = () =>
    screen.getAllByText(/コピーしました/).find((element) => !element.closest(".invisible"))
        ?.textContent;

beforeEach(() => {
    writeText.mockClear();
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    navigation = { startSfen: "startpos", usiMoves: ["7g7f", "3c3d"] };
});

describe("KifuCopyButtons", () => {
    it("copies the record in the pressed format", async () => {
        renderButtons();
        await act(async () =>
            fireEvent.click(screen.getByRole("button", { name: "KIF 形式でコピー" })),
        );
        expect(writeText).toHaveBeenLastCalledWith("KIF-TEXT");
        await act(async () =>
            fireEvent.click(screen.getByRole("button", { name: "USI 形式でコピー" })),
        );
        expect(writeText).toHaveBeenLastCalledWith("position startpos moves 7g7f 3c3d");
        await act(async () =>
            fireEvent.click(screen.getByRole("button", { name: "CSA 形式でコピー" })),
        );
        expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining("+7776FU"));
        expect(copyResult()).toBe("CSA をコピーしました");
    });

    it("reports a clipboard rejection and clears the error after a successful retry", async () => {
        renderButtons();
        const usi = screen.getByRole("button", { name: "USI 形式でコピー" });
        writeText.mockRejectedValueOnce(new DOMException("Permission denied", "NotAllowedError"));
        fireEvent.click(usi);
        expect(await screen.findByText(/コピーできませんでした/)).toBeTruthy();
        fireEvent.click(usi);
        expect(await screen.findByText("USI をコピーしました")).toBeTruthy();
        expect(screen.queryByText(/コピーできませんでした/)).toBeNull();
    });

    it("見出しと入れ替えて結果を出し、しばらくすると見出しへ戻す", async () => {
        vi.useFakeTimers();
        try {
            renderButtons();
            const heading = screen.getByText("棋譜をコピー");
            expect(heading.className).not.toContain("invisible");
            await act(async () =>
                fireEvent.click(screen.getByRole("button", { name: "KIF 形式でコピー" })),
            );
            expect(copyResult()).toBe("KIF をコピーしました");
            expect(heading.className).toContain("invisible");
            await act(async () => vi.runAllTimersAsync());
            expect(copyResult()).toBeUndefined();
            expect(heading.className).not.toContain("invisible");
        } finally {
            vi.useRealTimers();
        }
    });

    it("writes the start position for USI and disables CSA when the game did not start from 平手", () => {
        navigation = {
            startSfen: "lnsgkgsnl/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1",
            usiMoves: [],
        };
        renderButtons();
        expect(
            (screen.getByRole("button", { name: "CSA 形式でコピー" }) as HTMLButtonElement)
                .disabled,
        ).toBe(true);
        fireEvent.click(screen.getByRole("button", { name: "USI 形式でコピー" }));
        expect(writeText).toHaveBeenLastCalledWith(
            "position sfen lnsgkgsnl/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1",
        );
    });
});

describe("PlayKifuSheetButton", () => {
    it("shows the copy actions, the reason CSA is disabled, and copy feedback", async () => {
        navigation.usiMoves.push("pass");
        render(
            <ShogiMatchProvider config={{ play }}>
                <PlayKifuSheetButton showReading={false} withCopy />
            </ShogiMatchProvider>,
        );
        fireEvent.click(screen.getByRole("button", { name: "棋譜を表示（3/3）" }));
        const sheet = within(await screen.findByRole("dialog", { name: "棋譜" }));
        expect(sheet.getByRole("button", { name: "KIF 形式でコピー" })).toBeTruthy();
        expect(
            (sheet.getByRole("button", { name: "CSA 形式でコピー" }) as HTMLButtonElement).disabled,
        ).toBe(true);
        expect(
            sheet.getByText("CSA は、平手から指したパスのない棋譜だけコピーできます"),
        ).toBeTruthy();
        const usi = sheet.getByRole("button", { name: "USI 形式でコピー" });
        writeText.mockRejectedValueOnce(new DOMException("Permission denied", "NotAllowedError"));
        fireEvent.click(usi);
        expect(await sheet.findByText(/コピーできませんでした/)).toBeTruthy();
        fireEvent.click(usi);
        expect(await sheet.findByText("USI をコピーしました")).toBeTruthy();
    });
});
