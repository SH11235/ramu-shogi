import type { GameRecordSummary } from "@shogi/api-contract";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const useLoaderData = vi.fn();
const useEntryKey = vi.fn<() => string | undefined>();
let pathname = "/games";
const useSearch = vi.fn<() => { from?: "account" | "local" }>();
const navigate = vi.fn();
const invalidate = vi.fn();
const useLocalGames = vi.fn();

vi.mock("@tanstack/react-router", () => ({
    useLocation: (options?: { select: (location: unknown) => unknown }) => {
        const location = { pathname, state: { __TSR_key: useEntryKey(), __TSR_index: 0 } };
        return options ? options.select(location) : location;
    },
    useRouter: () => ({ invalidate }),
    getRouteApi: () => ({ useLoaderData, useSearch, useNavigate: () => navigate }),
    Link: ({ children }: { children: ReactNode }) => <a href="/games/example">{children}</a>,
}));

vi.mock("../../hooks/useLocalGames", () => ({ useLocalGames }));
vi.mock("./LocalGamesSection", () => ({
    LocalGameRows: ({ games }: { games: string[] }) =>
        games.map((name) => <p key={name}>{name}</p>),
}));
vi.mock("../../components/LoginPromptRow", () => ({
    LoginPromptRow: () => <div>ログインの案内</div>,
}));
vi.mock("../../components/AuthRequiredCard", () => ({
    AuthRequiredCard: () => <div>認証が必要です</div>,
}));
vi.mock("../../components/HeaderNav", () => ({ HeaderNav: () => null }));
vi.mock("../../components/PageHeader", () => ({ PageHeader: () => null }));
vi.mock("../../components/PageContainer", () => ({
    PageContainer: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock("../../components/Section", () => ({
    Section: ({ children }: { children: ReactNode }) => <section>{children}</section>,
}));

const { default: GamesPage } = await import("./GamesPage");

function game(id: string, displayName: string): GameRecordSummary {
    return {
        id,
        roomId: null,
        publicId: null,
        source: "online_room",
        visibility: "private",
        status: "finished",
        result: null,
        finishedAt: null,
        createdAt: "2026-07-21T00:00:00.000Z",
        participants: [{ seat: "b", userId: null, displayNameSnapshot: displayName }],
    };
}

describe("GamesPage keyset pagination", () => {
    let loaderData: {
        needsAuth: boolean;
        games: GameRecordSummary[];
        nextCursor: string | null;
        accountFailed?: boolean;
    };

    beforeEach(() => {
        vi.restoreAllMocks();
        useLoaderData.mockReset();
        useEntryKey.mockReset();
        pathname = "/games";
        useSearch.mockReset().mockReturnValue({});
        useLocalGames.mockReset().mockReturnValue({ games: [], inPlay: null });
        navigate.mockReset();
        invalidate.mockReset().mockResolvedValue(undefined);
        loaderData = {
            needsAuth: false,
            games: [game("game-1", "先手1")],
            nextCursor: "opaque+/cursor=",
        };
        useLoaderData.mockImplementation(() => loaderData);
    });

    const moreButton = () => screen.getByRole<HTMLButtonElement>("button", { name: "もっと見る" });

    it("nextCursorで次ページを取得し、既存一覧へ追記する", async () => {
        vi.spyOn(globalThis, "fetch").mockResolvedValue(
            new Response(JSON.stringify({ games: [game("game-2", "先手2")], nextCursor: null }), {
                status: 200,
                headers: { "content-type": "application/json" },
            }),
        );

        render(<GamesPage />);
        fireEvent.click(screen.getByRole("button", { name: "もっと見る" }));

        await screen.findByText("先手2");
        expect(globalThis.fetch).toHaveBeenCalledWith("/api/games?cursor=opaque%2B%2Fcursor%3D", {
            credentials: "same-origin",
            signal: expect.any(AbortSignal),
        });
        expect(screen.getByText("先手1")).toBeTruthy();
        expect(screen.getByText("2件を表示中")).toBeTruthy();
        expect(moreButton().getAttribute("aria-disabled")).toBe("true");
    });

    it("元の履歴で追加ページを再取得し、新しい入口では先頭ページから開く", async () => {
        useEntryKey.mockReturnValue("opened-history");
        const fetch = vi
            .spyOn(globalThis, "fetch")
            .mockResolvedValueOnce(
                Response.json({ games: [game("old", "変更前")], nextCursor: "old-next" }),
            )
            .mockResolvedValueOnce(
                Response.json({ games: [game("new", "最新の棋譜")], nextCursor: "fresh-next" }),
            )
            .mockResolvedValueOnce(
                Response.json({ games: [game("third", "続きの棋譜")], nextCursor: null }),
            );
        const initial = render(<GamesPage />);
        fireEvent.click(screen.getByRole("button", { name: "もっと見る" }));
        await screen.findByText("変更前");
        initial.unmount();
        loaderData = { ...loaderData, nextCursor: "fresh-second" };
        const restored = render(<GamesPage />);
        await screen.findByText("最新の棋譜");
        expect(screen.queryByText("変更前")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "もっと見る" }));
        await screen.findByText("続きの棋譜");
        expect(fetch.mock.calls.slice(1).map(([url]) => url)).toEqual([
            "/api/games?cursor=fresh-second",
            "/api/games?cursor=fresh-next",
        ]);
        restored.unmount();
        useEntryKey.mockReturnValue("new-history");
        render(<GamesPage />);
        expect(screen.getByText("1件を表示中")).toBeTruthy();
        expect(fetch).toHaveBeenCalledTimes(3);
    });
    it("4ページの復元を2ページ目で中断しても、次に戻ると4ページとも読み直す", async () => {
        useEntryKey.mockReturnValue("interrupted-history");
        const next = (id: string, cursor: string | null) =>
            Response.json({ games: [game(id, id)], nextCursor: cursor });
        const fetch = vi
            .spyOn(globalThis, "fetch")
            .mockResolvedValueOnce(next("2枚目", "3"))
            .mockResolvedValueOnce(next("3枚目", "4"))
            .mockResolvedValueOnce(next("4枚目", null));
        const first = render(<GamesPage />);
        for (const label of ["2枚目", "3枚目", "4枚目"]) {
            fireEvent.click(screen.getByRole("button", { name: "もっと見る" }));
            await screen.findByText(label);
        }
        first.unmount();
        fetch
            .mockResolvedValueOnce(next("再取得2", "3"))
            .mockImplementationOnce(() => new Promise<Response>(() => {}));
        const partial = render(<GamesPage />);
        await screen.findByText("再取得2");
        partial.unmount();
        expect(fetch.mock.calls.at(-1)?.[1]?.signal?.aborted).toBe(true);
        fetch
            .mockResolvedValueOnce(next("復帰2", "3"))
            .mockResolvedValueOnce(next("復帰3", "4"))
            .mockResolvedValueOnce(next("復帰4", null));
        render(<GamesPage />);
        await screen.findByText("復帰4");
        expect(screen.getByText("4件を表示中")).toBeTruthy();
    });

    it("追加取得に失敗したら、行を残したまま同じボタンで再試行できる", async () => {
        vi.spyOn(globalThis, "fetch")
            .mockResolvedValueOnce(new Response(null, { status: 503 }))
            .mockResolvedValueOnce(
                Response.json({ games: [game("game-2", "先手2")], nextCursor: null }),
            );

        render(<GamesPage />);
        const button = moreButton();
        fireEvent.click(button);

        expect((await screen.findByRole("alert")).textContent).toBe("続きを読み込めませんでした");
        expect(button.textContent).toBe("再試行");
        fireEvent.click(button);
        expect(await screen.findByText("先手2")).toBeTruthy();
        expect(screen.getByText("先手1")).toBeTruthy();
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("続きを読む間にログインが切れても、見ていた行を残してログインし直せる", async () => {
        vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 401 }));
        useLocalGames.mockReturnValue({ games: ["端末の対局"], inPlay: null });

        render(<GamesPage />);
        moreButton().focus();
        fireEvent.click(moreButton());

        expect((await screen.findByRole("alert")).textContent).toBe("ログインが切れました");
        const link = screen.getByRole("link", { name: "ログインし直す" });
        expect(link.getAttribute("href")).toContain(encodeURIComponent("/games"));
        expect(document.activeElement).toBe(link);
        expect(screen.getByText("先手1")).toBeTruthy();
        expect(screen.queryByText("端末の対局")).toBeNull();
        expect(navigate).not.toHaveBeenCalled();
    });

    it("対局の詳細へ移り始めて履歴のキーが先に変わっても、戻ると追加のページを読み直す", async () => {
        useEntryKey.mockReturnValue("list-entry");
        const fetch = vi
            .spyOn(globalThis, "fetch")
            .mockImplementation(async () =>
                Response.json({ games: [game("second", "続きの棋譜")], nextCursor: null }),
            );
        const { rerender, unmount } = render(<GamesPage />);
        fireEvent.click(moreButton());
        await screen.findByText("続きの棋譜");
        useEntryKey.mockReturnValue("detail-entry");
        pathname = "/games/second";
        rerender(<GamesPage />);
        unmount();

        useEntryKey.mockReturnValue("list-entry");
        pathname = "/games";
        render(<GamesPage />);
        await screen.findByText("続きの棋譜");
        expect(fetch).toHaveBeenCalledTimes(2);
    });

    it("末尾に / の付いた URL で開いても、切り替えて URL が整った後に、読んだページ数を持ち直す", async () => {
        useEntryKey.mockReturnValue("slash-entry");
        pathname = "/games/";
        vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
            Response.json({ games: [game("second", "続きの棋譜")], nextCursor: null }),
        );
        const { rerender, unmount } = render(<GamesPage />);
        fireEvent.click(moreButton());
        await screen.findByText("続きの棋譜");
        useEntryKey.mockReturnValue("switched-entry");
        pathname = "/games";
        rerender(<GamesPage />);
        unmount();

        render(<GamesPage />);
        expect(await screen.findByText("続きの棋譜")).toBeTruthy();
    });

    it("loader再検証時に一覧を置換し、古い追加取得結果を混ぜない", async () => {
        let resolveRequest: ((response: Response) => void) | undefined;
        const pendingRequest = new Promise<Response>((resolve) => {
            resolveRequest = resolve;
        });
        vi.spyOn(globalThis, "fetch").mockReturnValue(pendingRequest);

        const { rerender } = render(<GamesPage />);
        fireEvent.click(screen.getByRole("button", { name: "もっと見る" }));

        loaderData = {
            needsAuth: false,
            games: [game("game-new", "再検証後")],
            nextCursor: null,
        };
        rerender(<GamesPage />);

        await screen.findByText("再検証後");
        expect(screen.queryByText("先手1")).toBeNull();
        expect(moreButton().getAttribute("aria-disabled")).toBe("true");

        resolveRequest?.(
            new Response(
                JSON.stringify({ games: [game("game-stale", "古い追加結果")], nextCursor: null }),
                { status: 200, headers: { "content-type": "application/json" } },
            ),
        );

        await waitFor(() => expect(screen.queryByText("古い追加結果")).toBeNull());
        expect(screen.getByText("1件を表示中")).toBeTruthy();
    });

    it("追加取得中にunmountした場合はrequestをabortする", () => {
        vi.spyOn(globalThis, "fetch").mockReturnValue(new Promise<Response>(() => {}));

        const { unmount } = render(<GamesPage />);
        fireEvent.click(screen.getByRole("button", { name: "もっと見る" }));
        const requestInit = vi.mocked(globalThis.fetch).mock.calls[0]?.[1];
        const signal = requestInit?.signal;
        expect(signal?.aborted).toBe(false);

        unmount();

        expect(signal?.aborted).toBe(true);
    });

    it("アカウントの棋譜とこの端末の対局は、上の切り替えで入れ替わる", () => {
        useLocalGames.mockReturnValue({ games: ["端末の対局"], inPlay: null });
        const { rerender } = render(<GamesPage />);
        expect(screen.getByText("先手1")).toBeTruthy();
        expect(screen.queryByText("端末の対局")).toBeNull();

        fireEvent.click(screen.getByRole("button", { name: "この端末の対局" }));
        expect(navigate).toHaveBeenCalledWith({
            search: { from: "local" },
            replace: true,
            resetScroll: false,
        });
        useSearch.mockReturnValue({ from: "local" });
        rerender(<GamesPage />);
        expect(screen.getByText("端末の対局")).toBeTruthy();
        expect(screen.queryByText("先手1")).toBeNull();
    });

    it("未ログインで端末の対局があれば、端末の対局から見せてログインの案内を添える", () => {
        loaderData = { needsAuth: true, games: [], nextCursor: null };
        useLocalGames.mockReturnValue({ games: ["端末の対局"], inPlay: null });
        render(<GamesPage />);
        expect(screen.getByText("端末の対局")).toBeTruthy();
        expect(screen.getByText("ログインの案内")).toBeTruthy();
        expect(screen.queryByText("認証が必要です")).toBeNull();
    });

    it("アカウントの棋譜を取得できなくても切り替えは残り、欄の中の再試行で取り直す", async () => {
        loaderData = { needsAuth: false, games: [], nextCursor: null, accountFailed: true };
        render(<GamesPage />);
        const alert = screen.getByRole("alert");
        expect(alert.textContent).toContain("マイ棋譜の取得に失敗しました");
        expect(screen.getByRole("button", { name: "この端末の対局" })).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "再試行" }));
        expect(invalidate).toHaveBeenCalledTimes(1);
        await screen.findByRole("alert");
    });
});
