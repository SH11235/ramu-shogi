import type { PlayRecord } from "@shogi/ui/record/play";
import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { LocalGame } from "../../lib/localGames";

const navigate = vi.fn();
const requestResume = vi.fn();
let games: LocalGame[] = [];
let inPlay = new Set<string>();

vi.mock("@tanstack/react-router", () => ({
    getRouteApi: () => ({ useParams: () => ({ localId: "g" }) }),
    useNavigate: () => navigate,
}));
vi.mock("../../hooks/useLocalGames", () => ({ useLocalGames: () => ({ games, inPlay }) }));
vi.mock("../../lib/playHandoff", () => ({ requestResume: (id: string) => requestResume(id) }));
vi.mock("../../lib/studyEntry", () => ({ openStudyFromLocalGame: vi.fn() }));
vi.mock("../../components/HeaderNav", () => ({ HeaderNav: () => null }));
vi.mock("../../components/PageHeader", () => ({ PageHeader: () => null }));
vi.mock("../../components/NotFoundPage", () => ({
    NotFoundPage: ({ title }: { title: string }) => <h1>{title}</h1>,
}));
vi.mock("../../components/OpenStudyButton", () => ({
    OpenStudyButton: ({ variant }: { variant: string }) => (
        <button type="button" data-variant={variant}>
            研究ノートで開く
        </button>
    ),
}));
vi.mock("@shogi/ui/record/review", () => ({
    PlayRecordReview: (slots: Record<"heading" | "actions" | "details", ReactNode>) => (
        <>
            {slots.heading}
            {slots.actions}
            {slots.details}
        </>
    ),
}));

const { default: LocalGamePage } = await import("./LocalGamePage");

function gameWith(result: PlayRecord["result"]): LocalGame {
    const time = { mainMs: 0, byoyomiMs: 0, incrementMs: 0, enabled: false };
    const nnue = { presetKey: null, nnueId: null };
    const clock = { mainMs: 0, byoyomiMs: 0 };
    return {
        updatedAt: 0,
        record: {
            id: "g",
            startedAt: 0,
            startSfen: "startpos",
            moves: [{ usi: "7g7f" }],
            startPly: 0,
            sides: { sente: { role: "human" }, gote: { role: "engine", engineId: "wasm" } },
            players: { sente: "あなた", gote: "簡易AI" },
            nnue: { sente: nnue, gote: nnue },
            timeSettings: { sente: time, gote: time },
            searchLimits: { sente: { kind: "clock" }, gote: { kind: "clock" } },
            engineThreads: { sente: 0, gote: 0 },
            clocks: { sente: clock, gote: clock },
            hintCount: 0,
            result,
        },
    };
}

const resumeButton = () =>
    screen.queryByRole<HTMLButtonElement>("button", { name: "続きから指す" });
const studyVariant = () =>
    screen.getByRole("button", { name: "研究ノートで開く" }).getAttribute("data-variant");

beforeEach(() => {
    vi.clearAllMocks();
    inPlay = new Set();
});

describe("LocalGamePage", () => {
    it("指しかけの対局では、続きから指すのを主な操作にする", () => {
        games = [gameWith(null)];
        render(<LocalGamePage />);
        expect(studyVariant()).toBe("outline");
        const resume = resumeButton();
        if (!resume) throw new Error("続きから指すボタンがありません");
        fireEvent.click(resume);
        expect(requestResume).toHaveBeenCalledWith("g");
        expect(navigate).toHaveBeenCalledWith({ to: "/play" });
    });

    it("終局した対局では、研究ノートで開くのを主な操作にする", () => {
        games = [
            gameWith({
                winner: "gote",
                reason: { kind: "resignation", loser: "sente" },
                totalMoves: 1,
            }),
        ];
        render(<LocalGamePage />);
        expect(studyVariant()).toBe("primary");
        expect(resumeButton()).toBeNull();
    });

    it("別のタブで対局中なら、続きから指せず、削除もできない", () => {
        games = [gameWith(null)];
        inPlay = new Set(["g"]);
        render(<LocalGamePage />);
        expect(screen.getByText("別のタブで対局中")).toBeTruthy();
        expect(resumeButton()?.disabled).toBe(true);
        const remove = screen.getByRole<HTMLButtonElement>("button", { name: "削除" });
        expect(remove.disabled).toBe(true);
        expect(document.getElementById(remove.getAttribute("aria-describedby") ?? "")).toBe(
            screen.getByText("別のタブで対局中"),
        );
    });

    it("端末に無い対局は、無いことを知らせる", () => {
        games = [];
        render(<LocalGamePage />);
        expect(screen.getByRole("heading").textContent).toBe("この対局は、この端末にありません");
    });
});
