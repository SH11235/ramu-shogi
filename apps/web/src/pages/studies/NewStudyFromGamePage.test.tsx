import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveLocalGame } from "../../lib/localGames";
import NewStudyFromGamePage from "./NewStudyFromGamePage";

let search: { from?: "games" } = {};
let isLoadingSession = false;
const navigate = vi.fn();
let historyState: { __TSR_key: string; __TSR_index: number };
const fetchRshogiGame = vi.fn();
const openStudyFromRshogiGame = vi.fn();
const openStudyFromGameRecord = vi.fn();
const openStudyFromLocalGame = vi.fn();

vi.mock("@tanstack/react-router", () => ({
    getRouteApi: () => ({ useSearch: () => search }),
    useLocation: () => ({ pathname: "/studies/new", state: historyState }),
    useNavigate: () => navigate,
}));
vi.mock("@shogi/match-client", () => ({
    fetchRshogiGame: (...args: unknown[]) => fetchRshogiGame(...args),
}));
vi.mock("@shogi/ui/game-viewer/browser", () => ({
    RshogiCsaGameBrowser: ({
        onSelectGame,
        onSelectLiveGame,
    }: {
        onSelectGame: (id: string, element: HTMLElement) => void;
        onSelectLiveGame?: unknown;
    }) => (
        <div>
            {onSelectLiveGame !== undefined && <p>進行中の対局</p>}
            <button type="button" onClick={(event) => onSelectGame("wdoor-1", event.currentTarget)}>
                RAMU vs Panda
            </button>
        </div>
    ),
}));
vi.mock("../../lib/studyEntry", () => ({
    canOpenGameRecordAsStudy: () => true,
    openStudyFromRshogiGame: (...args: unknown[]) => openStudyFromRshogiGame(...args),
    openStudyFromLocalGame: (...args: unknown[]) => openStudyFromLocalGame(...args),
    openStudyFromGameRecord: (...args: unknown[]) => openStudyFromGameRecord(...args),
}));
vi.mock("../../hooks/useAuthSession", () => ({
    useAuthSession: () => ({ session: null, isLoadingSession, sessionError: null }),
}));
vi.mock("../../components/HeaderNav", () => ({ HeaderNav: () => null }));
vi.mock("../../components/PageHeader", () => ({ PageHeader: () => null }));
vi.mock("../../components/AuthRequiredCard", () => ({
    AuthRequiredCard: ({ nextPath }: { nextPath: string }) => (
        <section aria-label="ログインが必要">
            <p>{nextPath}</p>
        </section>
    ),
}));

const jsonResponse = (status: number, body: unknown): Response =>
    ({ status, ok: status >= 200 && status < 300, json: async () => body }) as Response;

const saveAliceVsBob = (): void => {
    const time = { mainMs: 0, byoyomiMs: 0, incrementMs: 0, enabled: false };
    const nnue = { presetKey: null, nnueId: null };
    saveLocalGame({
        id: "local-1",
        startedAt: 1,
        startSfen: "startpos",
        moves: [{ usi: "7g7f" }],
        startPly: 0,
        sides: { sente: { role: "human" }, gote: { role: "human" } },
        players: { sente: "Alice", gote: "Bob" },
        nnue: { sente: nnue, gote: nnue },
        timeSettings: { sente: time, gote: time },
        searchLimits: { sente: { kind: "clock" }, gote: { kind: "clock" } },
        engineThreads: { sente: 0, gote: 0 },
        clocks: { sente: time, gote: time },
        hintCount: 0,
        result: null,
    });
};

describe("NewStudyFromGamePage", () => {
    beforeEach(() => {
        localStorage.clear();
        search = {};
        isLoadingSession = false;
        historyState = { __TSR_key: crypto.randomUUID(), __TSR_index: 1 };
        navigate.mockResolvedValue(undefined);
    });
    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
        navigate.mockReset();
        fetchRshogiGame.mockReset();
        openStudyFromRshogiGame.mockReset();
        openStudyFromGameRecord.mockReset();
    });

    it("観戦の棋譜は、選ぶと棋譜を読んでそのまま研究ノートで開く（進行中の対局は出さない）", async () => {
        const game = { meta: { gameId: "wdoor-1" }, csa: "V2" };
        fetchRshogiGame.mockResolvedValue(game);
        openStudyFromRshogiGame.mockResolvedValue({ studyId: "study-1" });
        render(<NewStudyFromGamePage />);

        expect(screen.queryByText("進行中の対局")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "RAMU vs Panda" }));

        await waitFor(() =>
            expect(navigate).toHaveBeenCalledWith({
                to: "/studies/$studyId",
                params: { studyId: "study-1" },
            }),
        );
        expect(fetchRshogiGame.mock.calls[0][0]).toBe("wdoor-1");
        expect(openStudyFromRshogiGame).toHaveBeenCalledWith(game);
    });

    it("マイ棋譜は、選ぶと対局の詳細を読んでそのまま研究ノートで開く", async () => {
        search = { from: "games" };
        const detail = { id: "g-1", moves: ["7g7f"], initialSfen: "startpos" };
        vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
            String(input) === "/api/games"
                ? jsonResponse(200, {
                      games: [
                          {
                              id: "g-1",
                              visibility: "private",
                              source: "online_room",
                              participants: [
                                  { seat: "sente", displayNameSnapshot: "あなた" },
                                  { seat: "gote", displayNameSnapshot: "相手" },
                              ],
                              result: null,
                              finishedAt: null,
                              createdAt: "2026-10-01T00:00:00Z",
                          },
                      ],
                      nextCursor: null,
                  })
                : jsonResponse(200, { game: detail }),
        );
        openStudyFromGameRecord.mockResolvedValue({ studyId: "study-2" });
        render(<NewStudyFromGamePage />);

        fireEvent.click(
            await screen.findByRole("button", { name: "あなた 対 相手を研究ノートで開く" }),
        );

        await waitFor(() =>
            expect(navigate).toHaveBeenCalledWith({
                to: "/studies/$studyId",
                params: { studyId: "study-2" },
            }),
        );
        expect(openStudyFromGameRecord).toHaveBeenCalledWith(detail);
    });

    it("この端末の対局は、ログインしていなくても選んで研究ノートで開ける", async () => {
        search = { from: "games" };
        vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(401, {}));
        saveAliceVsBob();
        openStudyFromLocalGame.mockResolvedValue({ studyId: "study-local" });
        render(<NewStudyFromGamePage />);

        // 選べる対局があるので、ログインの案内は 1 行だけにする。
        expect(await screen.findByRole("link", { name: "Googleでログイン" })).toBeTruthy();
        expect(screen.queryByRole("region", { name: "ログインが必要" })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: /を研究ノートで開く$/ }));

        await waitFor(() =>
            expect(navigate).toHaveBeenCalledWith({
                to: "/studies/$studyId",
                params: { studyId: "study-local" },
            }),
        );
        expect(openStudyFromLocalGame.mock.calls[0][0].record.id).toBe("local-1");
    });

    it("ログイン状態より先にアカウントの棋譜が届いても、この端末の対局を先に出さない", async () => {
        search = { from: "games" };
        isLoadingSession = true;
        saveAliceVsBob();
        vi.spyOn(globalThis, "fetch").mockResolvedValue(
            jsonResponse(200, { games: [], nextCursor: null }),
        );
        const { rerender } = render(<NewStudyFromGamePage />);

        const account = await screen.findByRole("button", { name: "アカウントの棋譜" });
        await waitFor(() => expect(account.getAttribute("aria-pressed")).toBe("true"));
        isLoadingSession = false;
        rerender(<NewStudyFromGamePage />);
        expect(account.getAttribute("aria-pressed")).toBe("true");
        expect(screen.queryByText(/Alice/)).toBeNull();
    });

    it("別のタブで指していると分かる前に押しても、途中の対局をノートにしない", async () => {
        search = { from: "games" };
        vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(401, {}));
        saveAliceVsBob();
        let answer = (_state: unknown): void => {};
        const query = vi.fn(() => new Promise((resolve) => (answer = resolve)));
        vi.stubGlobal("navigator", { locks: { query } });
        render(<NewStudyFromGamePage />);

        query.mockResolvedValue({ held: [{ name: "ramu-local-game:local-1" }] });
        const row = screen.getByRole<HTMLButtonElement>("button", { name: /を研究ノートで開く$/ });
        expect(row.disabled).toBe(false);
        fireEvent.click(row);
        await act(async () => answer({ held: [{ name: "ramu-local-game:local-1" }] }));

        expect(row.disabled).toBe(true);
        expect(openStudyFromLocalGame).not.toHaveBeenCalled();
        expect((await screen.findByRole("alert")).textContent).toContain("別のタブで対局中");
        vi.unstubAllGlobals();
    });

    it("マイ棋譜の続きを読めなかったときは、表示済みの対局を残して押し直せるようにする", async () => {
        search = { from: "games" };
        const summary = {
            id: "g-1",
            visibility: "private",
            source: "online_room",
            participants: [
                { seat: "sente", displayNameSnapshot: "あなた" },
                { seat: "gote", displayNameSnapshot: "相手" },
            ],
            result: null,
            finishedAt: null,
            createdAt: "2026-10-01T00:00:00Z",
        };
        vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
            String(input) === "/api/games"
                ? jsonResponse(200, { games: [summary], nextCursor: "c-2" })
                : jsonResponse(500, {}),
        );
        render(<NewStudyFromGamePage />);

        fireEvent.click(await screen.findByRole("button", { name: "もっと見る" }));

        expect((await screen.findByRole("alert")).textContent).toContain(
            "続きを読み込めませんでした",
        );
        expect(
            screen.getByRole("button", { name: "あなた 対 相手を研究ノートで開く" }),
        ).toBeTruthy();
        expect(screen.getByRole("button", { name: "再試行" })).toBeTruthy();
    });

    it("マイ棋譜は、ログインしていなければログインを案内し、戻り先をこの画面にする", async () => {
        search = { from: "games" };
        vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(401, {}));
        render(<NewStudyFromGamePage />);

        const card = await screen.findByRole("region", { name: "ログインが必要" });
        expect(card.textContent).toContain("/studies/new?from=games");
    });

    it("タブを切り替えると、URL に選んだ棋譜の種類を残す", () => {
        vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(401, {}));
        render(<NewStudyFromGamePage />);

        fireEvent.click(screen.getByRole("tab", { name: "マイ棋譜" }));
        expect(navigate).toHaveBeenCalledWith({
            to: "/studies/new",
            search: { from: "games" },
            replace: true,
        });
    });
});
