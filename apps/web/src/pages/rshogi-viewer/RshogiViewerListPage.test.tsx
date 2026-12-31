import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchRshogiGameList = vi.fn();
const fetchRshogiGameSearch = vi.fn();
const fetchRshogiGameEvents = vi.fn();
const fetchRshogiLiveGameList = vi.fn();
const navigate = vi.fn();
let currentSearch: Record<string, unknown> = {};
let entryKey = "";
let pathname = "/rshogi-viewer";

vi.mock("@shogi/match-client", () => ({
    fetchRshogiGameList,
    fetchRshogiGameSearch,
    fetchRshogiGameEvents,
    fetchRshogiLiveGameList,
}));

vi.mock("@tanstack/react-router", () => ({
    Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
    useNavigate: () => navigate,
    useRouter: () => ({
        buildLocation: ({ params }: { params: { gameId: string } }) => ({
            href: `/rshogi-viewer/${params.gameId}`,
        }),
        latestLocation: {
            get pathname() {
                return pathname;
            },
        },
    }),
    useLocation: () => ({ pathname, state: { __TSR_key: entryKey, __TSR_index: 0 } }),
    getRouteApi: () => ({ useSearch: () => currentSearch }),
}));

vi.mock("../../components/HeaderNav", () => ({ HeaderNav: () => null }));
vi.mock("../../components/PageHeader", () => ({
    PageHeader: ({ items }: { items: { label: string; to?: string }[] }) => (
        <nav aria-label="パンくず">{items.map((item) => item.label).join(" / ")}</nav>
    ),
}));
vi.mock("../../components/PageContainer", () => ({
    PageContainer: ({ children }: { children: ReactNode }) => <main>{children}</main>,
}));
vi.mock("../../components/PageHeading", () => ({
    PageHeading: ({ title, children }: { title: string; children: ReactNode }) => (
        <div>
            <h1>{title}</h1>
            {children}
        </div>
    ),
}));

const { default: RshogiViewerListPage } = await import("./RshogiViewerListPage");

const game = (gameId: string, extra: Record<string, unknown> = {}) => ({
    gameId,
    senteName: `${gameId}-sente`,
    goteName: `${gameId}-gote`,
    ...extra,
});

describe("RshogiViewerListPage", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        currentSearch = {};
        entryKey = crypto.randomUUID();
        pathname = "/rshogi-viewer";
        fetchRshogiGameList.mockResolvedValue({
            games: [game("recent-1", { source: "upload", event: "WCSC36" })],
        });
        fetchRshogiGameSearch.mockResolvedValue({
            games: [game("search-1", { source: "wdoor" })],
            page: 1,
            pageSize: 20,
            hasNext: false,
            totalCount: 1,
        });
        fetchRshogiGameEvents.mockResolvedValue([{ event: "WCSC36", source: "upload", games: 3 }]);
        fetchRshogiLiveGameList.mockResolvedValue({
            liveGames: [game("live-1", { source: "kifu" })],
        });
    });

    it("終局済みの棋譜と進行中の対局を切り替え、それぞれのページへ遷移する", async () => {
        const { rerender } = render(<RshogiViewerListPage />);
        const row = await screen.findByRole("link", { name: /recent-1-sente/ });
        expect(row.getAttribute("href")).toBe("/rshogi-viewer/recent-1");
        fireEvent.click(row);
        expect(navigate).toHaveBeenCalledWith({
            to: "/rshogi-viewer/$gameId",
            params: { gameId: "recent-1" },
        });

        fireEvent.click(await screen.findByRole("button", { name: "進行中の対局 1" }));
        expect(navigate).toHaveBeenLastCalledWith({
            to: "/rshogi-viewer",
            search: { live: 1 },
            replace: true,
            resetScroll: false,
        });
        currentSearch = { live: 1 };
        rerender(<RshogiViewerListPage />);
        expect(fetchRshogiLiveGameList).toHaveBeenCalledWith(
            expect.objectContaining({ baseUrl: "https://example.test/rshogi" }),
        );
        fireEvent.click(screen.getByRole("button", { name: /☗ live-1-sente vs ☖ live-1-gote/ }));
        expect(navigate).toHaveBeenLastCalledWith({
            to: "/rshogi-viewer/live/$gameId",
            params: { gameId: "live-1" },
        });
    });

    it("追加で読んだ棋譜は、進行中の対局へ切り替えて履歴のキーが変わっても残る", async () => {
        fetchRshogiGameList
            .mockResolvedValueOnce({ games: [game("first")], nextCursor: "c2" })
            .mockResolvedValueOnce({ games: [game("second")], nextCursor: "c3" });
        const { rerender, unmount } = render(<RshogiViewerListPage />);
        fireEvent.click(await screen.findByRole("button", { name: "もっと見る" }));
        await screen.findByRole("link", { name: /second-sente/ });
        currentSearch = { live: 1 };
        entryKey = crypto.randomUUID();
        rerender(<RshogiViewerListPage />);
        currentSearch = {};
        entryKey = crypto.randomUUID();
        rerender(<RshogiViewerListPage />);
        unmount();

        render(<RshogiViewerListPage />);
        expect(await screen.findByRole("link", { name: /second-sente/ })).toBeTruthy();
        expect(fetchRshogiGameList).toHaveBeenCalledTimes(2);
    });

    it("終局済みの棋譜を Ctrl・中クリックで押したときは、ページ内で遷移せずブラウザに任せる", async () => {
        render(<RshogiViewerListPage />);
        const row = await screen.findByRole("link", { name: /recent-1-sente/ });

        expect(fireEvent.click(row, { ctrlKey: true })).toBe(true);
        expect(fireEvent.click(row, { metaKey: true })).toBe(true);
        expect(fireEvent.click(row, { button: 1 })).toBe(true);
        expect(navigate).not.toHaveBeenCalled();
    });

    it("進行中の対局から戻ったら元の行へ戻し、操作を始めた後ならフォーカスを奪わない", async () => {
        currentSearch = { live: 1 };
        const initial = render(<RshogiViewerListPage />);
        fireEvent.click(await screen.findByRole("button", { name: /live-1-sente/ }));
        initial.unmount();
        const returned = render(<RshogiViewerListPage />);
        expect(await screen.findByRole("button", { name: /live-1-sente/ })).toBe(
            document.activeElement,
        );
        returned.unmount();

        let release: (() => void) | undefined;
        fetchRshogiLiveGameList.mockImplementationOnce(async () => {
            await new Promise<void>((resolve) => {
                release = resolve;
            });
            return { liveGames: [game("live-1")] };
        });
        render(<RshogiViewerListPage />);
        const finished = screen.getByRole("button", { name: "終局済みの棋譜" });
        finished.focus();
        release?.();
        await screen.findByRole("button", { name: /live-1-sente/ });
        expect(document.activeElement).toBe(finished);
        finished.blur();
    });

    it("続きまで読んだ進行中の対局から戻ると、その行へ戻し、終局していれば印を替える", async () => {
        currentSearch = { live: 1 };
        fetchRshogiLiveGameList
            .mockResolvedValueOnce({ liveGames: [game("first")], nextCursor: "c2" })
            .mockResolvedValueOnce({ liveGames: [game("second")] })
            .mockResolvedValueOnce({ liveGames: [game("first")] });
        const initial = render(<RshogiViewerListPage />);
        fireEvent.click(await screen.findByRole("button", { name: "もっと見る" }));
        fireEvent.click(await screen.findByRole("button", { name: /second-sente/ }));
        initial.unmount();

        const returned = render(<RshogiViewerListPage />);
        const row = screen.getByRole("button", { name: /second-sente/ });
        expect(document.activeElement).toBe(row);
        await waitFor(() => expect(row.textContent).toContain("終局"));
        returned.unmount();

        entryKey = crypto.randomUUID();
        render(<RshogiViewerListPage />);
        await screen.findByRole("button", { name: /live-1-sente/ });
        expect(screen.queryByRole("button", { name: /second-sente/ })).toBeNull();
    });

    it.each([
        ["押したページが届いて", "press", true],
        ["履歴で移ったページを読めなくて", "history", false],
    ] as const)("棋譜を開き始めた後に、%sも、一覧へ引き戻さない", async (_, by, succeeds) => {
        currentSearch = { name: "RAMU" };
        const page = (number: number) => ({
            games: [game("one")],
            page: number,
            pageSize: 20,
            hasNext: number < 2,
            totalCount: number < 2 ? 21 : 23,
        });
        fetchRshogiGameSearch.mockResolvedValueOnce(page(1));
        const { rerender } = render(<RshogiViewerListPage />);
        await screen.findByRole("link", { name: /one-sente/ });
        let respond: () => void = () => {};
        fetchRshogiGameSearch.mockImplementationOnce(
            () =>
                new Promise((resolve, reject) => {
                    respond = () => (succeeds ? resolve(page(2)) : reject(new Error("failed")));
                }),
        );
        if (by === "press") fireEvent.click(screen.getByRole("button", { name: "次へ" }));
        else {
            currentSearch = { name: "RAMU", page: 2 };
            rerender(<RshogiViewerListPage />);
        }
        fireEvent.click(screen.getByRole("link", { name: /one-sente/ }));
        pathname = "/rshogi-viewer/one";
        await act(async () => respond());
        expect(navigate).toHaveBeenCalledTimes(1);
    });

    it("戻った一覧から追加分の続きを読み込め、新しく開いた一覧は新着から始まる", async () => {
        fetchRshogiGameList
            .mockResolvedValueOnce({ games: [game("first")], nextCursor: "c2" })
            .mockResolvedValueOnce({ games: [game("second")], nextCursor: "c3" })
            .mockResolvedValueOnce({ games: [game("third")] });
        const initial = render(<RshogiViewerListPage />);
        fireEvent.click(await screen.findByRole("button", { name: "もっと見る" }));
        const second = await screen.findByRole("link", { name: /second-sente/ });
        fireEvent.click(second);
        expect(navigate).toHaveBeenCalledWith({
            to: "/rshogi-viewer/$gameId",
            params: { gameId: "second" },
        });
        initial.unmount();

        const restored = render(<RshogiViewerListPage />);
        const restoredSecond = await screen.findByRole("link", { name: /second-sente/ });
        expect(document.activeElement).toBe(restoredSecond);
        expect(fetchRshogiGameList).toHaveBeenCalledTimes(2);
        fireEvent.click(screen.getByRole("button", { name: "もっと見る" }));
        await screen.findByRole("link", { name: /third-sente/ });
        expect(fetchRshogiGameList).toHaveBeenLastCalledWith(
            expect.objectContaining({ cursor: "c3" }),
        );
        restored.unmount();

        entryKey = crypto.randomUUID();
        render(<RshogiViewerListPage />);
        await screen.findByRole("link", { name: /recent-1-sente/ });
        expect(screen.queryByRole("link", { name: /second-sente/ })).toBeNull();
    });

    it("検索に使えない日付は、棋譜を開いて戻っても残り、違う条件や開き直した一覧には出さない。一覧に効いていない名前は残さない", async () => {
        const from = () => screen.getByLabelText<HTMLInputElement>("終局した日（この日から）");
        const initial = render(<RshogiViewerListPage />);
        fireEvent.change(from(), { target: { value: "0020-12-20" } });
        fireEvent.change(screen.getByLabelText("対局者名"), { target: { value: "RA" } });
        initial.unmount();
        const returned = render(<RshogiViewerListPage />);
        expect(from().value).toBe("0020-12-20");
        expect(screen.getByLabelText<HTMLInputElement>("対局者名").value).toBe("");
        returned.unmount();

        currentSearch = { name: "Panda" };
        const other = render(<RshogiViewerListPage />);
        expect(from().value).toBe("");
        other.unmount();

        currentSearch = {};
        entryKey = crypto.randomUUID();
        render(<RshogiViewerListPage />);
        expect(from().value).toBe("");
        await screen.findByRole("link", { name: /recent-1-sente/ });
    });

    it("棋譜へ移り始めて履歴のキーが先に変わっても、戻ると追加で読んだ棋譜が残る", async () => {
        fetchRshogiGameList
            .mockResolvedValueOnce({ games: [game("first")], nextCursor: "c2" })
            .mockResolvedValueOnce({ games: [game("second")], nextCursor: "c3" });
        const listKey = entryKey;
        const { rerender, unmount } = render(<RshogiViewerListPage />);
        fireEvent.click(await screen.findByRole("button", { name: "もっと見る" }));
        await screen.findByRole("link", { name: /second-sente/ });
        entryKey = crypto.randomUUID();
        pathname = "/rshogi-viewer/second";
        rerender(<RshogiViewerListPage />);
        unmount();

        entryKey = listKey;
        pathname = "/rshogi-viewer";
        render(<RshogiViewerListPage />);
        expect(await screen.findByRole("link", { name: /second-sente/ })).toBeTruthy();
        expect(fetchRshogiGameList).toHaveBeenCalledTimes(2);
    });

    it("進行中一覧ページへのリンクは無く、一覧の上に説明文やレーティングへのリンクを置かない", async () => {
        render(<RshogiViewerListPage />);
        await screen.findByRole("link", { name: /recent-1-sente vs.*recent-1-gote/ });

        // 見出しは読み上げ用にだけ残す。レーティングへはメニューから行く。
        expect(screen.getByRole("heading", { level: 1 }).className).toContain("sr-only");
        expect(screen.queryByRole("link", { name: /レーティング/ })).toBeNull();
        const hrefs = screen.queryAllByRole("link").map((link) => link.getAttribute("href"));
        expect(hrefs).not.toContain("/rshogi-viewer/live");
        expect(screen.getByRole("navigation", { name: "パンくず" }).textContent).toBe(
            "ラム将棋 / 観戦",
        );
    });

    it("検索条件を URL のクエリへ反映する", async () => {
        render(<RshogiViewerListPage />);
        await screen.findByRole("link", { name: /recent-1-sente vs.*recent-1-gote/ });

        fireEvent.change(screen.getByLabelText("対局場所"), { target: { value: "floodgate" } });

        expect(navigate).toHaveBeenCalledWith({
            to: "/rshogi-viewer",
            search: { venue: "floodgate" },
            resetScroll: false,
        });
    });

    it("範囲外のページの自動補正は履歴を置き換える", async () => {
        currentSearch = { name: "RAMU", page: 999 };
        fetchRshogiGameSearch.mockResolvedValueOnce({
            games: [],
            page: 999,
            pageSize: 20,
            hasNext: false,
            totalCount: 23,
        });
        render(<RshogiViewerListPage />);
        await waitFor(() =>
            expect(navigate).toHaveBeenCalledWith({
                to: "/rshogi-viewer",
                search: { name: "RAMU", page: 2 },
                replace: true,
                resetScroll: false,
            }),
        );
    });

    it("ページ送りは履歴に残し、ルーターには表示位置を戻させない", async () => {
        currentSearch = { name: "RAMU" };
        fetchRshogiGameSearch.mockResolvedValueOnce({
            games: [],
            page: 1,
            pageSize: 20,
            hasNext: true,
            totalCount: 21,
        });
        render(<RshogiViewerListPage />);

        const next = await screen.findByRole("button", { name: "次へ" });
        fetchRshogiGameSearch.mockResolvedValueOnce({
            games: [],
            page: 2,
            pageSize: 20,
            hasNext: false,
            totalCount: 23,
        });
        fireEvent.click(next);

        await waitFor(() =>
            expect(navigate).toHaveBeenCalledWith({
                to: "/rshogi-viewer",
                search: { name: "RAMU", page: 2 },
                resetScroll: false,
            }),
        );
    });

    it("URL に未知のキーや順の違う条件があっても、ページ送りと判定する", async () => {
        currentSearch = { utm_source: "x", name: "RAMU", venue: "floodgate" };
        fetchRshogiGameSearch.mockResolvedValueOnce({
            games: [],
            page: 1,
            pageSize: 20,
            hasNext: true,
            totalCount: 21,
        });
        render(<RshogiViewerListPage />);

        const next = await screen.findByRole("button", { name: "次へ" });
        fetchRshogiGameSearch.mockResolvedValueOnce({
            games: [],
            page: 2,
            pageSize: 20,
            hasNext: false,
            totalCount: 23,
        });
        fireEvent.click(next);

        await waitFor(() =>
            expect(navigate).toHaveBeenCalledWith({
                to: "/rshogi-viewer",
                search: { venue: "floodgate", name: "RAMU", page: 2 },
                resetScroll: false,
            }),
        );
    });

    it("イベントタグを押すと ?event=<名前> へ遷移する", async () => {
        render(<RshogiViewerListPage />);

        fireEvent.click(
            await screen.findByRole("button", { name: "イベント「WCSC36」で絞り込む" }),
        );

        expect(navigate).toHaveBeenCalledWith({
            to: "/rshogi-viewer",
            search: { event: "WCSC36" },
        });
    });

    it("URL のクエリにある条件で検索し、同じ絞り込みを再現する", async () => {
        currentSearch = { event: "WCSC36", venue: "other" };

        render(<RshogiViewerListPage />);

        await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(1));
        expect(fetchRshogiGameSearch).toHaveBeenCalledWith(
            expect.objectContaining({ event: "WCSC36", source: ["upload"], page: 1 }),
        );
        expect(
            await screen.findByRole("link", { name: /search-1-sente vs.*search-1-gote/ }),
        ).toBeTruthy();
        expect((screen.getByLabelText("対局場所") as HTMLSelectElement).value).toBe("other");
        await waitFor(() =>
            expect((screen.getByLabelText("イベント") as HTMLSelectElement).value).toBe("WCSC36"),
        );
    });

    it("クエリに不正な値が混ざっていても無視して、有効な条件だけで検索する", async () => {
        // TanStack Router は validateSearch が返さなかったキーも素通しで渡してくるので、
        // 画面側でも有効な条件だけを使う。
        currentSearch = { event: "WCSC36", venue: "wdoor", result: "bogus", from: "yesterday" };

        render(<RshogiViewerListPage />);

        await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(1));
        expect(fetchRshogiGameSearch).toHaveBeenCalledWith(
            expect.objectContaining({
                event: "WCSC36",
                source: undefined,
                result: undefined,
                from: undefined,
            }),
        );
        expect((screen.getByLabelText("対局場所") as HTMLSelectElement).value).toBe("");
    });

    it("すべて外すとクエリを空にする", async () => {
        currentSearch = { event: "WCSC36" };
        render(<RshogiViewerListPage />);
        await screen.findByRole("link", { name: /search-1-sente vs.*search-1-gote/ });

        fireEvent.click(screen.getByRole("button", { name: "すべて外す" }));

        expect(navigate).toHaveBeenCalledWith({
            to: "/rshogi-viewer",
            search: {},
            resetScroll: false,
        });
    });

    it("条件を外すときは、ルーターに表示位置を戻させない", async () => {
        currentSearch = { name: "RAMU", venue: "other" };
        render(<RshogiViewerListPage />);

        fireEvent.click(await screen.findByRole("button", { name: "対局者名: RAMU を外す" }));
        expect(navigate).toHaveBeenLastCalledWith({
            to: "/rshogi-viewer",
            search: { venue: "other" },
            resetScroll: false,
        });
    });
});
