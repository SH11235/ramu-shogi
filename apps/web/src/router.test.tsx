import { createMemoryHistory, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

// lazyRouteComponent が重いページまで先読みすると、エラー画面の検証がタイムアウトする。
vi.mock("@tanstack/react-router", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@tanstack/react-router")>()),
    lazyRouteComponent: () => () => null,
}));
vi.mock("./AppProviders", () => ({ AppProviders: () => <Outlet /> }));
vi.mock("./components/NavDrawer", () => ({ NavDrawer: () => <nav>メニュー</nav> }));
vi.mock("./components/HeaderNav", () => ({ HeaderNav: () => <nav>ヘッダーのナビ</nav> }));

const { router } = await import("./router");

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.title = "ラム将棋";
});

async function show(path: string, history = createMemoryHistory({ initialEntries: [path] })) {
    const testRouter = createRouter({
        ...router.options,
        history,
        defaultPendingMinMs: 0,
    });
    await testRouter.load();
    return render(<RouterProvider router={testRouter} />);
}

describe("観戦の一覧の URL", () => {
    it.each([
        ["?from=2026-10-05&to=2026-10-01", ""],
        ["?name=RAMU&from=2026-02-31&to=2026-03-05", "?name=RAMU&to=2026-03-05"],
        [`?event=${"E".repeat(201)}&venue=unknown&result=draw&page=1`, "?result=draw"],
        ["?live=1&from=2026-10-01&page=2", "?live=1&from=2026-10-01&page=2"],
    ])("%s のうち、一覧に効かない条件を URL からも消す", async (search, shown) => {
        const path = `/rshogi-viewer${search}`;
        const history = createMemoryHistory({ initialEntries: [path] });
        await show(path, history);
        await waitFor(() => expect(history.location.search).toBe(shown));
        expect(history.length).toBe(1);
    });
});

describe("見つからないページ", () => {
    it("存在しない URL に案内と noindex を出し、離れると外す", async () => {
        const view = await show("/no-such-page");
        expect(await screen.findByRole("heading", { name: "ページが見つかりません" })).toBeTruthy();
        expect(document.title).toBe("ページが見つかりません | ラム将棋");
        expect(document.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe(
            "noindex",
        );
        for (const [name, href] of [
            ["AI対局", "/play"],
            ["観戦", "/rshogi-viewer"],
            ["トップ", "/"],
        ]) {
            expect(screen.getByRole("link", { name }).getAttribute("href")).toBe(href);
        }
        expect(screen.getByText("ヘッダーのナビ")).toBeTruthy();
        view.unmount();
        expect(document.querySelector('meta[name="robots"]')).toBeNull();
    });

    it.each([
        [
            "/games/11111111-2222-4333-8444-555555555555",
            "棋譜が見つかりません",
            "マイ棋譜",
            "/games",
        ],
        ["/public/games/missing", "棋譜が見つかりません", "公開棋譜一覧", "/public/games"],
        ["/online/missing", "ルームが見つかりません", "ID を入れ直す", "/online"],
    ])("%s の 404 を案内する", async (path, title, label, href) => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response(null, { status: 404 })),
        );
        await show(path);
        expect(await screen.findByRole("heading", { name: title })).toBeTruthy();
        expect(screen.getByRole("link", { name: label }).getAttribute("href")).toBe(href);
        expect(screen.getByRole("banner")).toBeTruthy();
        expect(document.querySelector('meta[name="robots"]')?.getAttribute("content")).toBe(
            "noindex",
        );
    });

    it("大文字を含む「Create」は作成画面ではなく部屋のルートで探す", async () => {
        const fetchMock = vi.fn(async () => new Response(null, { status: 404 }));
        vi.stubGlobal("fetch", fetchMock);
        await show("/online/Create");
        expect(await screen.findByRole("heading", { name: "ルームが見つかりません" })).toBeTruthy();
        expect(fetchMock).toHaveBeenCalledWith("/api/rooms/Create");
    });

    it("見つからない部屋では、オンライン対局へのパンくずとヘッダーのナビを出す", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response(null, { status: 404 })),
        );
        await show("/online/zzzzzz");
        expect(await screen.findByRole("heading", { name: "ルームが見つかりません" })).toBeTruthy();
        expect(screen.getByRole("link", { name: "オンライン対局" }).getAttribute("href")).toBe(
            "/online",
        );
        expect(screen.getByText("ヘッダーのナビ")).toBeTruthy();
        expect(screen.getByText(/対局が終わってから\s*24 時間たつと消えます/)).toBeTruthy();
        expect(screen.getByRole("link", { name: "ルームを作る" }).getAttribute("href")).toBe(
            "/online/create",
        );
        expect(screen.getByRole("link", { name: "マイ棋譜" }).getAttribute("href")).toBe("/games");
    });

    it("root のエラー画面は provider なしで描画できる", () => {
        const RootError = router.routeTree.options.errorComponent;
        if (!RootError) throw new Error("root errorComponent がありません");
        render(
            <RootError
                error={new Error("root failure")}
                reset={() => {}}
                info={{ componentStack: "" }}
            />,
        );
        expect(screen.getByText("root failure")).toBeTruthy();
        expect(screen.getByRole("button", { name: "再読み込み" })).toBeTruthy();
        expect(screen.queryByRole("banner")).toBeNull();
    });

    it.each(["network", "server"])("ルームの %s エラーに戻り先を出す", async (failure) => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => {
                if (failure === "network") throw new Error("network");
                return new Response(null, { status: 500 });
            }),
        );
        await show("/online/missing");
        expect(await screen.findByRole("button", { name: "再読み込み" })).toBeTruthy();
        expect(screen.getByRole("link", { name: "オンライン対局" }).getAttribute("href")).toBe(
            "/online",
        );
        expect(screen.getByRole("banner")).toBeTruthy();
    });

    it("通信エラーはヘッダーと再読み込みを出す", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => {
                throw new Error("network");
            }),
        );
        await show("/public/games/missing");
        await waitFor(() => expect(screen.getByText(/ネットワークを確認/)).toBeTruthy());
        expect(screen.getByRole("banner")).toBeTruthy();
        expect(screen.getByRole("button", { name: "再読み込み" })).toBeTruthy();
        expect(screen.getByText("ヘッダーのナビ")).toBeTruthy();
        expect(document.querySelector('meta[name="robots"]')).toBeNull();
    });

    it("圏外では再読み込みを押せず、通信が戻ると押せる", async () => {
        const onLine = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => {
                throw new Error("network failure detail");
            }),
        );
        await show("/public/games/missing");
        const reload = await screen.findByRole<HTMLButtonElement>("button", { name: "再読み込み" });
        expect(reload.disabled).toBe(true);
        expect(screen.queryByText(/network failure detail/)).toBeNull();

        onLine.mockReturnValue(true);
        fireEvent(window, new Event("online"));
        expect(reload.disabled).toBe(false);
    });
});
