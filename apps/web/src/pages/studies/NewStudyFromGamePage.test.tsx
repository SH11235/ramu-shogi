import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { saveLocalGame } from "../../lib/localGames";
import NewStudyFromGamePage from "./NewStudyFromGamePage";

let search: { from?: "games" } = {};
let isLoadingSession = false;
let session: { authenticated: true; user: { id: string } } | null = null;
const navigate = vi.fn();
let pathname = "/studies/new";
let historyState: { __TSR_key: string; __TSR_index: number };
const fetchRshogiGame = vi.fn();
const openStudyFromRshogiGame = vi.fn();
const openStudyFromGameRecord = vi.fn();
const openStudyFromLocalGame = vi.fn();

vi.mock("@tanstack/react-router", () => ({
    getRouteApi: () => ({ useSearch: () => search }),
    useLocation: () => ({ pathname, state: historyState }),
    useNavigate: () => navigate,
}));
vi.mock("@shogi/match-client", () => ({
    fetchRshogiGame: (...args: unknown[]) => fetchRshogiGame(...args),
}));
vi.mock("@shogi/ui/game-viewer/browser", () => ({
    RshogiCsaGameBrowser: ({
        onSelectGame,
        onSelectLiveGame,
        search,
        onSearchChange,
    }: {
        search: { name?: string };
        onSearchChange: (search: { name?: string }) => void;
        onSelectGame: (id: string, element: HTMLElement) => void;
        onSelectLiveGame?: unknown;
    }) => (
        <div>
            {onSelectLiveGame !== undefined && <p>進行中の対局</p>}
            <input
                aria-label="名前"
                defaultValue={search.name}
                onChange={(event) => onSearchChange({ name: event.target.value })}
            />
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
    useAuthSession: () => ({ session, isLoadingSession, sessionError: null }),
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

const saveLocalGameRecord = (): void => {
    const time = { mainMs: 0, byoyomiMs: 0, incrementMs: 0, enabled: false };
    const nnue = { presetKey: null, nnueId: null };
    saveLocalGame({
        id: "local-1",
        startedAt: 1,
        startSfen: "startpos",
        moves: [{ usi: "7g7f" }],
        startPly: 0,
        sides: { sente: { role: "human" }, gote: { role: "human" } },
        players: { sente: "先手", gote: "後手" },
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
        session = null;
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

        fireEvent.click(await screen.findByRole("button", { name: /^あなた vs 相手/ }));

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
        saveLocalGameRecord();
        openStudyFromLocalGame.mockResolvedValue({ studyId: "study-local" });
        render(<NewStudyFromGamePage />);

        // 選べる対局があるので、ログインの案内は 1 行だけにする。
        expect(await screen.findByRole("link", { name: "Googleでログイン" })).toBeTruthy();
        expect(screen.queryByRole("region", { name: "ログインが必要" })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: /^先手 vs 後手/ }));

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
        saveLocalGameRecord();
        vi.spyOn(globalThis, "fetch").mockResolvedValue(
            jsonResponse(200, { games: [], nextCursor: null }),
        );
        const { rerender } = render(<NewStudyFromGamePage />);

        const account = await screen.findByRole("button", { name: "アカウントの棋譜" });
        await waitFor(() => expect(account.getAttribute("aria-pressed")).toBe("true"));
        isLoadingSession = false;
        rerender(<NewStudyFromGamePage />);
        expect(account.getAttribute("aria-pressed")).toBe("true");
        expect(screen.queryByText("先手 vs 後手")).toBeNull();
    });

    it("別のタブで指していると分かる前に押しても、途中の対局をノートにしない", async () => {
        search = { from: "games" };
        vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(401, {}));
        saveLocalGameRecord();
        let answer = (_state: unknown): void => {};
        const query = vi.fn(() => new Promise((resolve) => (answer = resolve)));
        vi.stubGlobal("navigator", { locks: { query } });
        render(<NewStudyFromGamePage />);

        query.mockResolvedValue({ held: [{ name: "ramu-local-game:local-1" }] });
        const row = screen.getByRole<HTMLButtonElement>("button", { name: /^先手 vs 後手/ });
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
        expect(screen.getByRole("button", { name: /^あなた vs 相手/ })).toBeTruthy();
        expect(screen.getByRole("button", { name: "再試行" })).toBeTruthy();
    });

    it("マイ棋譜は、ログインしていなければログインを案内し、戻り先をこの画面にする", async () => {
        search = { from: "games" };
        vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(401, {}));
        render(<NewStudyFromGamePage />);

        const card = await screen.findByRole("region", { name: "ログインが必要" });
        expect(card.textContent).toContain("/studies/new?from=games");
    });

    describe("観戦の棋譜とマイ棋譜の行き来", () => {
        const summary = (id: string, day = 1) => ({
            id,
            visibility: "private",
            source: "online_room",
            participants: [
                { seat: "b", displayNameSnapshot: id },
                { seat: "w", displayNameSnapshot: "相手" },
            ],
            result: null,
            finishedAt: `2026-10-0${day}T00:00:00Z`,
            createdAt: "2026-09-30T00:00:00Z",
        });
        const pages: Record<string, unknown> = {
            "/api/games": { games: [summary("first")], nextCursor: "c2" },
            "/api/games?cursor=c2": { games: [summary("second")], nextCursor: "c3" },
            "/api/games?cursor=c3": { games: [summary("third")], nextCursor: null },
        };
        const row = (name: string) =>
            screen.findByRole("button", { name: new RegExp(`^${name} vs`) });
        const more = async () =>
            fireEvent.click(await screen.findByRole("button", { name: "もっと見る" }));
        /** タブの切り替えと同じく、履歴の同じ場所を新しいキーで置き換える。 */
        const switchTo = (next: typeof search, rerender: (ui: ReactElement) => void): void => {
            search = next;
            historyState = { ...historyState, __TSR_key: crypto.randomUUID() };
            rerender(<NewStudyFromGamePage />);
        };

        it("続きまで読んだアカウントの棋譜は、取り直さずに残り、履歴で戻っても同じところまで読む", async () => {
            search = { from: "games" };
            const fetched = vi
                .spyOn(globalThis, "fetch")
                .mockImplementation(async (input) => jsonResponse(200, pages[String(input)]));
            const { rerender, unmount } = render(<NewStudyFromGamePage />);
            await row("first");
            await more();
            await row("second");
            switchTo({}, rerender);
            expect(screen.queryByRole("button", { name: /^second vs/ })).toBeNull();
            switchTo({ from: "games" }, rerender);
            expect(screen.getByRole("button", { name: /^second vs/ })).toBeTruthy();
            expect(fetched).toHaveBeenCalledTimes(2);

            // 観戦の側で棋譜を開いて戻っても、マイ棋譜の続きの場所は残る。
            switchTo({}, rerender);
            fireEvent.change(screen.getByLabelText("名前"), { target: { value: "RA" } });
            unmount();
            const entry = historyState;
            // 間に、別の履歴の場所で同じ一覧の続きを読んでいても変わらない。
            search = { from: "games" };
            historyState = { __TSR_key: crypto.randomUUID(), __TSR_index: 3 };
            const other = render(<NewStudyFromGamePage />);
            await row("first");
            await more();
            await row("second");
            other.unmount();
            search = {};
            historyState = entry;
            const returned = render(<NewStudyFromGamePage />);
            expect(screen.getByLabelText<HTMLInputElement>("名前").value).toBe("RA");
            switchTo({ from: "games" }, returned.rerender);
            await row("second");
        });

        it("検索の条件は、マイ棋譜へ移って戻っても残る", () => {
            vi.spyOn(globalThis, "fetch").mockResolvedValue(jsonResponse(401, {}));
            const { rerender } = render(<NewStudyFromGamePage />);
            fireEvent.change(screen.getByLabelText("名前"), { target: { value: "RA" } });
            switchTo({ from: "games" }, rerender);
            expect(screen.queryByLabelText("名前")).toBeNull();
            switchTo({}, rerender);
            expect(screen.getByLabelText<HTMLInputElement>("名前").value).toBe("RA");
        });

        it("末尾に / の付いた URL で開いても、棋譜を開いて戻ると検索の条件が残る", () => {
            pathname = "/studies/new/";
            const { unmount } = render(<NewStudyFromGamePage />);
            fireEvent.change(screen.getByLabelText("名前"), { target: { value: "RA" } });
            unmount();
            render(<NewStudyFromGamePage />);
            expect(screen.getByLabelText<HTMLInputElement>("名前").value).toBe("RA");
        });

        it("別のアカウントに替わったら、前のアカウントの棋譜を残さない", async () => {
            search = { from: "games" };
            session = { authenticated: true, user: { id: "user-a" } };
            const fetched = vi
                .spyOn(globalThis, "fetch")
                .mockResolvedValueOnce(jsonResponse(200, pages["/api/games"]))
                .mockResolvedValue(
                    jsonResponse(200, { games: [summary("other")], nextCursor: null }),
                );
            const { rerender } = render(<NewStudyFromGamePage />);
            await row("first");
            session = { authenticated: true, user: { id: "user-b" } };
            rerender(<NewStudyFromGamePage />);
            expect(screen.queryByRole("button", { name: /^first vs/ })).toBeNull();
            await row("other");
            expect(fetched).toHaveBeenCalledTimes(2);
        });

        it("同じ対局者の棋譜は、読み上げの名前でも日時で見分けられる", async () => {
            search = { from: "games" };
            const games = [1, 2].map((day) => ({ ...summary("RAMU", day), id: `g-${day}` }));
            vi.spyOn(globalThis, "fetch").mockResolvedValue(
                jsonResponse(200, { games, nextCursor: null }),
            );
            render(<NewStudyFromGamePage />);
            expect(
                await screen.findByRole("button", { name: /^RAMU vs 相手.*10\/01/ }),
            ).toBeTruthy();
            expect(screen.getByRole("button", { name: /^RAMU vs 相手.*10\/02/ })).toBeTruthy();
        });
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
