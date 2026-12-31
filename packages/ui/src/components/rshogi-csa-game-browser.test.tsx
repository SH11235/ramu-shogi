import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ReactElement, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UsageTrackingProvider } from "../providers/UsageContext";
import type { RshogiGameBrowserSearch } from "./rshogi-csa-game-browser";

const fetchRshogiGameList = vi.fn();
const fetchRshogiGameSearch = vi.fn();
const fetchRshogiGameEvents = vi.fn();
const fetchRshogiLiveGameList = vi.fn();

vi.mock("@shogi/match-client", () => ({
    fetchRshogiGameList,
    fetchRshogiGameSearch,
    fetchRshogiGameEvents,
    fetchRshogiLiveGameList,
}));

const { RshogiCsaGameBrowser, normalizeRshogiGameBrowserSearch } = await import(
    "./rshogi-csa-game-browser"
);

const game = (gameId: string, extra: Record<string, unknown> = {}) => ({
    gameId,
    senteName: `${gameId}-sente`,
    goteName: `${gameId}-gote`,
    ...extra,
});

/** 一覧を送る欄。jsdom は高さを持たないので、送った量は試験の側で入れる。 */
const listScroller = (): HTMLElement => {
    const scroller = document.querySelector<HTMLElement>("[data-list-scroll]");
    if (!scroller) throw new Error("一覧の欄がありません");
    return scroller;
};

const noGames = { games: [], page: 1, pageSize: 20, hasNext: false, totalCount: 0 };

const onSelectGame = vi.fn();
const onSelectLiveGame = vi.fn();
const onSearchChange = vi.fn();

/** Web の URL クエリ / Desktop の state と同じく、条件を保持して渡し直す呼び出し側。 */
function Harness({ initial = {} }: { initial?: RshogiGameBrowserSearch }): ReactElement {
    const [search, setSearch] = useState<RshogiGameBrowserSearch>(initial);
    return (
        <RshogiCsaGameBrowser
            apiBaseUrl="https://example.test/rshogi"
            search={search}
            onSearchChange={(next, options) => {
                if (options) onSearchChange(next, options);
                else onSearchChange(next);
                setSearch(next);
            }}
            onSelectGame={onSelectGame}
            onSelectLiveGame={onSelectLiveGame}
        />
    );
}

/** 対局者名の欄で Enter を押したとき。 */
const submitForm = (): void => {
    fireEvent.submit(screen.getByRole("form", { name: "棋譜検索" }));
};

/** 実際のクリックと同じく、欄からボタンへフォーカスを移してから押す。 */
const press = (button: HTMLElement): void => {
    act(() => button.focus());
    fireEvent.click(button);
};

/** 条件の欄を一覧の横に置けない画面にする。 */
const stubNarrowScreen = (): void => {
    vi.stubGlobal("matchMedia", () => ({
        matches: false,
        addEventListener: () => {},
        removeEventListener: () => {},
    }));
};

/** 条件の欄を一覧の横に置けない画面から始め、置ける画面との間を行き来できるようにする。 */
const stubResizableScreen = (): ((isWide: boolean) => void) => {
    let isWide = false;
    const listeners = new Set<(event: { matches: boolean }) => void>();
    vi.stubGlobal("matchMedia", () => ({
        get matches() {
            return isWide;
        },
        addEventListener: (_type: string, listener: (event: { matches: boolean }) => void) =>
            listeners.add(listener),
        removeEventListener: (_type: string, listener: (event: { matches: boolean }) => void) =>
            listeners.delete(listener),
    }));
    return (next) =>
        act(() => {
            isWide = next;
            for (const listener of listeners) listener({ matches: next });
        });
};

/** 年だけを打った日付の欄など、値が空のまま入力の途中にする（jsdom は途中の文字を持たない）。 */
const setBadInput = (input: HTMLElement, badInput: boolean): void => {
    Object.defineProperty(input, "validity", { configurable: true, value: { badInput } });
};

const gameIds = (): string[] =>
    within(screen.getByRole("list", { name: "棋譜一覧" }))
        .getAllByRole("listitem")
        .map((item) => item.getAttribute("data-game-id") ?? "");

describe("RshogiCsaGameBrowser", () => {
    afterEach(() => vi.unstubAllGlobals());

    beforeEach(() => {
        vi.resetAllMocks();
        fetchRshogiGameList.mockResolvedValue({
            games: [game("recent-1", { source: "kifu" })],
            nextCursor: "cursor-2",
        });
        fetchRshogiGameSearch.mockResolvedValue({
            games: [game("search-1", { source: "wdoor", event: "floodgate-300-10F" })],
            page: 1,
            pageSize: 20,
            hasNext: true,
            totalCount: 23,
        });
        fetchRshogiGameEvents.mockResolvedValue([
            { event: "WCSC36", source: "upload", games: 120 },
            { event: "floodgate-300-10F", source: "wdoor", games: 40 },
            { event: "floodgate-300-10F", source: "upload", games: 2 },
        ]);
        fetchRshogiLiveGameList.mockResolvedValue({ liveGames: [] });
    });

    it("検索結果から開いた棋譜へは、先に出している新着の同じ棋譜ではなく、検索結果の行に戻す", async () => {
        let respond: () => void = () => {};
        fetchRshogiGameSearch.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    respond = () =>
                        resolve({
                            games: [game("shared"), game("other")],
                            page: 1,
                            pageSize: 20,
                            hasNext: false,
                            totalCount: 2,
                        });
                }),
        );
        const orders: string[][] = [];
        const returnTo = (element: HTMLElement | null) => {
            if (element) orders.push(gameIds());
        };
        render(
            <RshogiCsaGameBrowser
                apiBaseUrl="https://example.test/rshogi"
                initialRecentGames={{ games: [game("recent-1"), game("shared")] }}
                returnFocus={{ gameId: "shared", live: false, ref: returnTo }}
                search={{ name: "RAMU" }}
                onSearchChange={onSearchChange}
                onSelectGame={onSelectGame}
            />,
        );
        expect(gameIds()).toEqual(["recent-1", "shared"]);
        expect(orders).toEqual([]);

        await act(async () => respond());
        await waitFor(() => expect(orders.length).toBeGreaterThan(0));
        expect(orders[0]).toEqual(["shared", "other"]);
    });

    describe("進行中の対局と終局済み一覧の統合", () => {
        const liveChoice = (name: string | RegExp = /^進行中の対局/) =>
            screen.getByRole("button", { name });

        it("進行中の対局へ切り替えると一覧を入れ替え、条件を持ったまま戻れる", async () => {
            fetchRshogiLiveGameList.mockResolvedValue({
                liveGames: [game("live-1", { source: "kifu" })],
            });
            render(<Harness initial={{ name: "RAMU" }} />);

            await screen.findByText("23件中 1-20件");
            await waitFor(() => expect(liveChoice("進行中の対局 1")).toBeTruthy());
            const row = screen.getByRole("button", { name: /search-1-sente vs.*search-1-gote/ });
            fireEvent.click(row);
            expect(onSelectGame).toHaveBeenCalledWith("search-1", row);

            fireEvent.click(liveChoice());
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { name: "RAMU", live: 1 },
                { replace: true, keepScroll: true },
            );
            expect(screen.queryByRole("form", { name: "棋譜検索" })).toBeNull();
            const liveRow = screen.getByRole("button", { name: /☗ live-1-sente vs ☖ live-1-gote/ });
            fireEvent.click(liveRow);
            expect(onSelectLiveGame).toHaveBeenCalledWith("live-1", liveRow);
            expect(onSelectGame).toHaveBeenCalledTimes(1);

            fireEvent.click(screen.getByRole("button", { name: "終局済みの棋譜" }));
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { name: "RAMU" },
                { replace: true, keepScroll: true },
            );
            expect(gameIds()).toEqual(["search-1"]);
        });

        it("切り替えは進行中の対局が届く前から 0 件でも同じ場所にある", async () => {
            render(<Harness />);

            expect(liveChoice("進行中の対局")).toBeTruthy();
            await waitFor(() => expect(liveChoice("進行中の対局 0")).toBeTruthy());
            fireEvent.click(liveChoice());
            expect(await screen.findByText("進行中の対局はありません。")).toBeTruthy();
        });

        it("進行中の一覧で開いたときは、使わない新着順の一覧を取得しない", async () => {
            render(<Harness initial={{ live: 1 }} />);
            await screen.findByText("進行中の対局はありません。");
            expect(fetchRshogiGameList).not.toHaveBeenCalled();

            fireEvent.click(screen.getByRole("button", { name: "終局済みの棋譜" }));
            await waitFor(() => expect(gameIds()).toEqual(["recent-1"]));
        });

        it.each([
            {
                name: "失敗",
                openedPage: undefined,
                answer: () => Promise.reject(new Error("failed")),
                corrected: { name: "RAMU" },
            },
            {
                name: "押したページ",
                openedPage: undefined,
                answer: () =>
                    Promise.resolve({
                        games: [game("b")],
                        page: 2,
                        pageSize: 20,
                        hasNext: true,
                        totalCount: 41,
                    }),
                corrected: { name: "RAMU", page: 2 },
            },
            {
                name: "ページの直し",
                openedPage: 3,
                answer: () =>
                    Promise.resolve({
                        games: [game("b")],
                        page: 2,
                        pageSize: 20,
                        hasNext: false,
                        totalCount: 23,
                    }),
                corrected: { name: "RAMU", page: 2 },
            },
        ])(
            "ページの応答を待つ間に進行中へ切り替えたら、$name が届いても進行中のまま",
            async (c) => {
                let respond: () => void = () => {};
                fetchRshogiGameSearch
                    .mockResolvedValueOnce({
                        games: [game("a")],
                        page: 1,
                        pageSize: 20,
                        hasNext: true,
                        totalCount: 23,
                    })
                    .mockImplementationOnce(async () => {
                        await new Promise<void>((resolve) => {
                            respond = resolve;
                        });
                        return c.answer();
                    });
                const view = render(<Harness initial={{ name: "RAMU" }} />);
                await screen.findByText("23件中 1-20件");
                if (c.openedPage) {
                    view.unmount();
                    render(<Harness initial={{ name: "RAMU", page: c.openedPage }} />);
                } else fireEvent.click(screen.getByRole("button", { name: "次へ" }));
                fireEvent.click(liveChoice());
                await act(async () => respond());

                expect(onSearchChange).toHaveBeenLastCalledWith(
                    { ...c.corrected, live: 1 },
                    {
                        replace: true,
                        keepScroll: true,
                        ...(c.corrected.page && { isResponse: true }),
                    },
                );
                expect(liveChoice().getAttribute("aria-pressed")).toBe("true");
            },
        );

        it("進行中の一覧の取得に失敗しても終局済みの一覧は表示し、理由は進行中の側だけに出す", async () => {
            fetchRshogiLiveGameList.mockRejectedValue(new Error("live API down"));

            render(<Harness />);

            await screen.findByRole("button", { name: /recent-1-sente vs.*recent-1-gote/ });
            expect(screen.queryByRole("alert")).toBeNull();

            fireEvent.click(liveChoice());
            const alert = await screen.findByRole("alert");
            expect(alert.textContent).not.toContain("live API down");
            expect(within(alert).getByRole("button", { name: "再試行" })).toBeTruthy();
        });

        it("進行中の対局の行き先を渡さない画面では、切り替えを出さず取得もしない", async () => {
            render(
                <RshogiCsaGameBrowser
                    search={{ live: 1 }}
                    onSearchChange={onSearchChange}
                    onSelectGame={onSelectGame}
                />,
            );
            await waitFor(() => expect(gameIds()).toEqual(["recent-1"]));
            expect(screen.queryByRole("button", { name: /進行中の対局/ })).toBeNull();
            expect(fetchRshogiLiveGameList).not.toHaveBeenCalled();
        });
    });

    describe("対局場所フィルタ", () => {
        it("選択肢は「すべて / rshogi サーバー / Floodgate / その他」", async () => {
            render(<Harness />);
            await screen.findByText("もっと見る");

            const select = screen.getByLabelText("対局場所") as HTMLSelectElement;
            expect([...select.options].map((option) => option.textContent)).toEqual([
                "すべて",
                "rshogi サーバー",
                "Floodgate",
                "その他",
            ]);
        });

        it.each([
            ["rshogi", ["kifu", "floodgate"]],
            ["floodgate", ["wdoor"]],
            ["other", ["upload"]],
        ])(
            "対局場所 %s を選ぶと、決定を押さなくても検索 API に source=%j を渡す",
            async (venue, sources) => {
                render(<Harness />);
                await screen.findByText("もっと見る");

                fireEvent.change(screen.getByLabelText("対局場所"), { target: { value: venue } });

                await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(1));
                expect(fetchRshogiGameSearch).toHaveBeenCalledWith(
                    expect.objectContaining({ source: sources, page: 1, pageSize: 20 }),
                );
                expect(onSearchChange).toHaveBeenCalledWith({ venue }, { keepScroll: true });
            },
        );
    });

    describe("イベントタグ", () => {
        it("イベントの選択肢を件数つきで出し、同名のイベントは件数を合算する", async () => {
            render(<Harness />);

            await waitFor(() => {
                const select = screen.getByLabelText("イベント") as HTMLSelectElement;
                expect([...select.options].map((option) => option.textContent)).toEqual([
                    "すべて",
                    "Floodgate 5分 + 1手10秒加算（42局）",
                    "WCSC36（120局）",
                ]);
            });
        });

        it("同じ名前のイベントは局数が入れ替わっても順を変えない", async () => {
            const shared = { title: "共通の大会名" };
            const optionValues = async () => {
                let values: string[] = [];
                await waitFor(() => {
                    const select = screen.getByLabelText("イベント") as HTMLSelectElement;
                    values = [...select.options].map((option) => option.value);
                    expect(values).toHaveLength(3);
                });
                return values;
            };
            fetchRshogiGameEvents.mockResolvedValue([
                { event: "B-event", source: "upload", games: 9, meta: shared },
                { event: "A-event", source: "upload", games: 10, meta: shared },
            ]);
            const first = render(<Harness />);
            expect(await optionValues()).toEqual(["", "A-event", "B-event"]);
            first.unmount();

            fetchRshogiGameEvents.mockResolvedValue([
                { event: "B-event", source: "upload", games: 10, meta: shared },
                { event: "A-event", source: "upload", games: 9, meta: shared },
            ]);
            render(<Harness />);
            expect(await optionValues()).toEqual(["", "A-event", "B-event"]);
        });

        it("イベントの選択肢は件数ではなく名前の順に並べ、数字は数として比べる", async () => {
            fetchRshogiGameEvents.mockResolvedValue([
                { event: "DR10", source: "upload", games: 1 },
                { event: "DR2", source: "upload", games: 50 },
                { event: "DR4", source: "upload", games: 30 },
                { event: "DR3", source: "upload", games: 40 },
            ]);
            render(<Harness />);

            await waitFor(() => {
                const select = screen.getByLabelText("イベント") as HTMLSelectElement;
                expect([...select.options].map((option) => option.value)).toEqual([
                    "",
                    "DR2",
                    "DR3",
                    "DR4",
                    "DR10",
                ]);
            });
        });

        it("イベントを選ぶと event を完全一致で渡す", async () => {
            render(<Harness />);
            await screen.findByText("WCSC36（120局）");

            fireEvent.change(screen.getByLabelText("イベント"), { target: { value: "WCSC36" } });

            await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(1));
            expect(fetchRshogiGameSearch).toHaveBeenCalledWith(
                expect.objectContaining({ event: "WCSC36", source: undefined }),
            );
            expect(onSearchChange).toHaveBeenCalledWith({ event: "WCSC36" }, { keepScroll: true });
        });

        it.each([true, false])(
            "API にない大会を表示中の棋譜から補い、選んで検索できる（API 失敗: %s）",
            async (apiFails) => {
                if (apiFails) {
                    fetchRshogiGameEvents.mockRejectedValue(new Error("events API down"));
                } else {
                    fetchRshogiGameEvents.mockResolvedValue([
                        { event: "DR10", source: "upload", games: 12 },
                    ]);
                }
                fetchRshogiGameList.mockResolvedValue({
                    games: [
                        game("tagged-1", { event: "DR10" }),
                        game("tagged-2", { event: "DR2" }),
                        game("tagged-3", { event: "DR2" }),
                        game("untagged"),
                    ],
                });

                render(<Harness />);
                const select = screen.getByRole<HTMLSelectElement>("combobox", {
                    name: "イベント",
                });
                await waitFor(() =>
                    expect([...select.options].map((option) => option.textContent)).toEqual([
                        "すべて",
                        "DR2",
                        apiFails ? "DR10" : "DR10（12局）",
                    ]),
                );

                fireEvent.change(select, { target: { value: "DR2" } });

                await waitFor(() =>
                    expect(fetchRshogiGameSearch).toHaveBeenCalledWith(
                        expect.objectContaining({ event: "DR2" }),
                    ),
                );
            },
        );

        it("カードのタグを押すとそのイベントで絞り込み、単局ページへは進まない", async () => {
            fetchRshogiGameList.mockResolvedValue({
                games: [game("tagged-1", { source: "upload", event: "WCSC36" })],
            });
            render(<Harness />);

            const tag = await screen.findByRole("button", {
                name: "イベント「WCSC36」で絞り込む",
            });
            fireEvent.click(tag);

            expect(onSearchChange).toHaveBeenCalledWith({ event: "WCSC36" });
            expect(onSelectGame).not.toHaveBeenCalled();
            await waitFor(() =>
                expect(fetchRshogiGameSearch).toHaveBeenCalledWith(
                    expect.objectContaining({ event: "WCSC36" }),
                ),
            );
            expect((screen.getByLabelText("イベント") as HTMLSelectElement).value).toBe("WCSC36");
        });

        it.each([
            ["200 文字を超える", "E".repeat(201)],
            ["端に空白のある", " WCSC36"],
        ])(
            "条件にできない%s名前は、選択肢に出さず、行のタグも押せない形で出す",
            async (_label, event) => {
                fetchRshogiGameEvents.mockResolvedValue([
                    { event, source: "upload", games: 3 },
                    { event: "E".repeat(200), source: "upload", games: 1 },
                ]);
                fetchRshogiGameList.mockResolvedValue({
                    games: [
                        game("tagged-1", { source: "upload", event }),
                        game("other", { event }),
                    ],
                });
                render(<Harness />);
                await screen.findByRole("option", { name: `${"E".repeat(200)}（1局）` });
                await waitFor(() => expect(gameIds()).toEqual(["tagged-1", "other"]));
                const select = screen.getByLabelText<HTMLSelectElement>("イベント");
                expect([...select.options].map(({ value }) => value)).toEqual([
                    "",
                    "E".repeat(200),
                ]);
                expect(screen.queryByRole("button", { name: /で絞り込む/ })).toBeNull();
                expect(
                    screen.getByRole("list", { name: "棋譜一覧" }).textContent?.split(event),
                ).toHaveLength(3);
            },
        );

        it("イベント一覧の取得に失敗しても一覧と検索は使える", async () => {
            fetchRshogiGameEvents.mockRejectedValue(new Error("events API down"));

            render(<Harness initial={{ event: "WCSC36" }} />);

            await screen.findByText("23件中 1-20件");
            expect(screen.queryByText("events API down")).toBeNull();
            expect(screen.queryByRole("alert")).toBeNull();
            // 一覧に無いイベントでも、今の条件は選択肢として見える。
            const select = screen.getByLabelText("イベント") as HTMLSelectElement;
            expect(select.value).toBe("WCSC36");
            expect(fetchRshogiGameSearch).toHaveBeenCalledWith(
                expect.objectContaining({ event: "WCSC36" }),
            );
        });
    });

    describe("大会（イベント）のメタデータ", () => {
        const WCSC_META = {
            title: "第36回世界コンピュータ将棋選手権",
            organizer: "コンピュータ将棋協会",
            officialUrl: "https://example.org/wcsc36/",
            kifuSourceUrl: "https://example.org/wcsc36/kifu/",
            termsNote: "対局プログラム名と対局日時、大会名を明記",
        };
        const eventsWithMeta = [
            { event: "WCSC36", source: "upload", games: 120, meta: WCSC_META },
            { event: "floodgate-300-10F", source: "wdoor", games: 40 },
            { event: "floodgate-300-10F", source: "upload", games: 2 },
        ];
        const metaLine = () => screen.queryByTestId("rshogi-event-links");

        it("イベントで絞り込んでいるとき、条件の欄に主催・公式ページ・棋譜の出典を出す", async () => {
            fetchRshogiGameEvents.mockResolvedValue(eventsWithMeta);

            render(<Harness initial={{ event: "WCSC36" }} />);

            await screen.findByText("23件中 1-20件");
            const line = await screen.findByTestId("rshogi-event-links");
            expect(line.textContent).toBe(
                "主催: コンピュータ将棋協会大会の公式ページ ↗（新しいタブで開く）棋譜の出典 ↗（新しいタブで開く）",
            );
            const official = within(line).getByRole("link", {
                name: /^大会の公式ページ\s*（新しいタブで開く）$/,
            });
            expect(official.getAttribute("href")).toBe(WCSC_META.officialUrl);
            expect(official.getAttribute("target")).toBe("_blank");
            expect(official.getAttribute("rel")).toBe("noopener noreferrer");
            const kifuSource = within(line).getByRole("link", {
                name: /^棋譜の出典\s*（新しいタブで開く）$/,
            });
            expect(kifuSource.getAttribute("href")).toBe(WCSC_META.kifuSourceUrl);
            expect(kifuSource.getAttribute("rel")).toBe("noopener noreferrer");
            expect(screen.getByRole("form", { name: "棋譜検索" }).contains(line)).toBe(true);
            // 利用条件のメモは出さない
            expect(screen.queryByText(/大会名を明記/)).toBeNull();
        });

        it("イベントで絞り込んでいないとき・メタの無いイベントで絞り込んだときは、行を出さない", async () => {
            fetchRshogiGameEvents.mockResolvedValue(eventsWithMeta);

            const first = render(<Harness />);
            await screen.findByRole("button", { name: /recent-1-sente vs.*recent-1-gote/ });
            await waitFor(() => expect(fetchRshogiGameEvents).toHaveBeenCalled());
            expect(metaLine()).toBeNull();
            first.unmount();

            render(<Harness initial={{ event: "floodgate-300-10F" }} />);
            await screen.findByText("23件中 1-20件");
            await screen.findByRole("option", {
                name: /第36回世界コンピュータ将棋選手権/,
                hidden: true,
            });
            expect(metaLine()).toBeNull();
        });

        it("メタに対応していない古いサーバーでは、これまでと同じ表示になる", async () => {
            render(<Harness initial={{ event: "WCSC36" }} />);

            await screen.findByText("23件中 1-20件");
            await screen.findByRole("option", { name: "WCSC36（120局）", hidden: true });
            expect(metaLine()).toBeNull();
            expect(screen.queryByRole("link")).toBeNull();
        });

        it("イベント一覧の取得に失敗したときは、行を出さず、一覧はそのまま使える", async () => {
            fetchRshogiGameEvents.mockRejectedValue(new Error("events API down"));

            render(<Harness initial={{ event: "WCSC36" }} />);

            await screen.findByText("23件中 1-20件");
            expect(metaLine()).toBeNull();
            expect(screen.queryByRole("alert")).toBeNull();
        });

        it("イベントの選択肢は正式名称をラベルにし、値はタグのままにする", async () => {
            fetchRshogiGameEvents.mockResolvedValue(eventsWithMeta);

            render(<Harness initial={{ event: "WCSC36" }} />);

            const option = (await screen.findByRole("option", {
                name: "第36回世界コンピュータ将棋選手権（120局）",
                hidden: true,
            })) as HTMLOptionElement;
            expect(option.value).toBe("WCSC36");
            // メタの無いイベントはタグのまま
            const plain = screen.getByRole("option", {
                name: "Floodgate 5分 + 1手10秒加算（42局）",
                hidden: true,
            }) as HTMLOptionElement;
            expect(plain.value).toBe("floodgate-300-10F");
        });

        it("イベントで絞り込んだ一覧では、どの行も同じになるイベントのタグを出さない", async () => {
            const tagged = (id: string, event: string) => game(id, { source: "upload", event });
            fetchRshogiGameList.mockResolvedValue({
                games: [tagged("a", "WCSC36"), tagged("b", "DR10")],
            });
            let finish: ((page: unknown) => void) | undefined;
            fetchRshogiGameSearch.mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        finish = resolve;
                    }),
            );
            const tags = () =>
                within(screen.getByRole("list", { name: "棋譜一覧" }))
                    .queryAllByRole("button", { name: /で絞り込む$/ })
                    .map((button) => button.textContent);
            render(<Harness />);
            await waitFor(() => expect(tags()).toEqual(["WCSC36", "DR10"]));

            fireEvent.change(screen.getByLabelText("イベント"), { target: { value: "WCSC36" } });
            // 結果が届くまでは前の一覧なので、タグも残す。
            await waitFor(() => expect(finish).toBeDefined());
            expect(tags()).toEqual(["WCSC36", "DR10"]);

            finish?.({
                games: [tagged("c", "WCSC36")],
                page: 1,
                pageSize: 20,
                hasNext: false,
                totalCount: 1,
            });
            await waitFor(() => expect(gameIds()).toEqual(["c"]));
            expect(tags()).toEqual([]);
        });
    });

    describe("外から渡された条件 (URL のクエリなど)", () => {
        it("同じ検索条件の再描画では検索し直さず、条件変更で前の検索を中止する", async () => {
            const browser = (name: string) => (
                <RshogiCsaGameBrowser
                    apiBaseUrl="https://example.test/rshogi"
                    search={{ name }}
                    onSearchChange={onSearchChange}
                    onSelectGame={onSelectGame}
                    onSelectLiveGame={onSelectLiveGame}
                />
            );
            let finishOldSearch!: (value: unknown) => void;
            fetchRshogiGameSearch.mockReturnValueOnce(
                new Promise((resolve) => {
                    finishOldSearch = resolve;
                }),
            );
            const view = render(browser("RAMU"));
            const first = fetchRshogiGameSearch.mock.calls[0][0].signal;
            view.rerender(browser("RAMU"));
            expect(first.aborted).toBe(false);
            expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(1);

            view.rerender(browser("COCO"));
            expect(first.aborted).toBe(true);
            await screen.findByText("23件中 1-20件");
            expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(2);
            expect(fetchRshogiGameSearch).toHaveBeenLastCalledWith(
                expect.objectContaining({ name: "COCO" }),
            );
            await act(async () => {
                finishOldSearch({
                    games: [game("stale")],
                    page: 1,
                    pageSize: 20,
                    hasNext: false,
                    totalCount: 1,
                });
            });
            expect(gameIds()).toEqual(["search-1"]);
            submitForm();
            await screen.findByText("23件中 1-20件");
            expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(3);
        });

        it("最初から条件があれば検索結果を出し、フォームにも反映する", async () => {
            render(<Harness initial={{ venue: "floodgate", event: "floodgate-300-10F" }} />);

            await screen.findByText("23件中 1-20件");
            expect(fetchRshogiGameSearch).toHaveBeenCalledWith(
                expect.objectContaining({
                    source: ["wdoor"],
                    event: "floodgate-300-10F",
                    page: 1,
                }),
            );
            expect((screen.getByLabelText("対局場所") as HTMLSelectElement).value).toBe(
                "floodgate",
            );
            expect(gameIds()).toEqual(["search-1"]);
            expect(screen.queryByText("もっと見る")).toBeNull();
        });

        it("逆の範囲で開くと、日付を使わず、欄にも出さない", async () => {
            render(<Harness initial={{ from: "2026-10-05", to: "2026-10-01" }} />);
            await screen.findByText("もっと見る");
            expect(fetchRshogiGameSearch).not.toHaveBeenCalled();
            expect(
                screen
                    .getAllByLabelText<HTMLInputElement>(/^終局した日（/)
                    .map(({ value }) => value),
            ).toEqual(["", ""]);
        });

        it("日付の条件は終了日の範囲 (ms) に直して渡す", async () => {
            render(<Harness initial={{ from: "2026-10-01", to: "2026-10-02" }} />);

            await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(1));
            expect(fetchRshogiGameSearch).toHaveBeenCalledWith(
                expect.objectContaining({
                    from: new Date(2026, 9, 1).getTime(),
                    to: new Date(2026, 9, 3).getTime() - 1,
                }),
            );
        });
    });

    describe("条件の欄", () => {
        const name = () => screen.getByLabelText<HTMLInputElement>("対局者名");
        const from = () => screen.getByLabelText<HTMLInputElement>("終局した日（この日から）");
        const to = () => screen.getByLabelText<HTMLInputElement>("終局した日（この日まで）");
        const fill = (input: HTMLElement, value: string) =>
            fireEvent.change(input, { target: { value } });
        const REVERSED = "日付の前後が逆です。";
        const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

        beforeEach(() => {
            vi.useFakeTimers();
        });
        afterEach(() => {
            vi.useRealTimers();
        });

        it("日付は手を止めてから検索し、年を打っている途中の日付では検索しない", async () => {
            render(<Harness />);
            await wait(0);

            fill(from(), "0202-10-01");
            await wait(2000);
            expect(onSearchChange).not.toHaveBeenCalled();
            fill(from(), "2026-10-01");
            await wait(500);
            expect(onSearchChange).not.toHaveBeenCalled();
            await wait(200);
            expect(onSearchChange.mock.calls).toEqual([
                [{ from: "2026-10-01" }, { keepScroll: true }],
            ]);

            // 同じ欄を続けて直した分は、「戻る」1 回で直す前に戻る。
            fill(to(), "2026-10-20");
            await wait(700);
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { from: "2026-10-01", to: "2026-10-20" },
                { keepScroll: true, replace: true },
            );
            fireEvent.blur(to());
            fill(to(), "2026-10-31");
            await wait(700);
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { from: "2026-10-01", to: "2026-10-31" },
                { keepScroll: true },
            );
        });

        it("日付の欄を離れるか Enter を押せば、待たずに検索する", async () => {
            render(<Harness />);
            await wait(0);
            fill(from(), "2026-10-01");
            fireEvent.blur(from(), { relatedTarget: to() });
            expect(onSearchChange).not.toHaveBeenCalled();
            fireEvent.blur(from());
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { from: "2026-10-01" },
                { keepScroll: true },
            );
            await wait(1000);
            fill(to(), "2026-10-02");
            submitForm();
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { from: "2026-10-01", to: "2026-10-02" },
                { keepScroll: true },
            );
            await wait(1000);
            expect(onSearchChange).toHaveBeenCalledTimes(2);
        });

        it("途中の日付で欄を離れると、効いている日付に戻すか、途中だと伝える", async () => {
            render(<Harness initial={{ from: "2026-10-01" }} />);
            await wait(0);
            fill(from(), "0002-10-01");
            fill(to(), "0002-10-01");
            fireEvent.blur(to());
            expect(from().value).toBe("2026-10-01");
            expect(screen.getByText("日付の入力が途中です。")).toBeTruthy();
            await wait(1000);
            expect(onSearchChange).not.toHaveBeenCalled();
        });

        it("片側の日付が途中の間は、もう片側の日付も効かせず、両方がそろうと検索する", async () => {
            render(<Harness />);
            await wait(0);
            fill(from(), "2026-10-01");
            await wait(300);
            fill(to(), "0002-10-20");
            await wait(2000);
            expect(onSearchChange).not.toHaveBeenCalled();
            fill(screen.getByLabelText("終わり方"), "resignation");
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { result: "resignation" },
                { keepScroll: true },
            );
            fill(to(), "2026-10-20");
            await wait(700);
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { result: "resignation", from: "2026-10-01", to: "2026-10-20" },
                { keepScroll: true },
            );
            expect(onSearchChange).toHaveBeenCalledTimes(2);
        });

        it("片側を打ちかけて消すと、手を止めたところで、もう片側の日付で検索する", async () => {
            render(<Harness />);
            await wait(0);
            fill(from(), "2026-10-01");
            setBadInput(to(), true);
            fireEvent.keyUp(to(), { key: "2" });
            await wait(2000);
            expect(onSearchChange).not.toHaveBeenCalled();
            setBadInput(to(), false);
            fireEvent.keyUp(to(), { key: "Backspace" });
            await wait(700);
            expect(onSearchChange.mock.calls).toEqual([
                [{ from: "2026-10-01" }, { keepScroll: true }],
            ]);
        });

        it("片側が途中のまま欄を離れると、どちらの日付も効かせずに伝え、× で両方消せる", async () => {
            render(<Harness />);
            await wait(0);
            fill(from(), "2026-10-01");
            setBadInput(to(), true);
            fireEvent.blur(to());
            await wait(2000);
            expect(screen.getByRole("alert").textContent).toBe("日付の入力が途中です。");
            expect(onSearchChange).not.toHaveBeenCalled();
            press(screen.getByRole("button", { name: "終局した日 を外す" }));
            await wait(2000);
            expect(from().value + to().value).toBe("");
            expect(screen.queryByRole("alert")).toBeNull();
            expect(onSearchChange).not.toHaveBeenCalled();
        });

        it("効いている日付に戻せる側だけが途中なら、欄を離れるとすぐ、直した側で検索する", async () => {
            render(<Harness initial={{ from: "2026-10-01", to: "2026-10-31" }} />);
            await wait(0);
            fill(from(), "2026-10-10");
            fill(to(), "");
            setBadInput(to(), true);
            fireEvent.blur(to());
            expect(to().value).toBe("2026-10-31");
            expect(screen.queryByRole("alert")).toBeNull();
            expect(onSearchChange.mock.calls).toEqual([
                [{ from: "2026-10-10", to: "2026-10-31" }, { keepScroll: true }],
            ]);
        });

        it("途中の日付を残して進行中の対局へ切り替えて戻っても、残った側の日付で検索せず、誤りを出す", async () => {
            render(<Harness />);
            await wait(0);
            fill(from(), "2026-10-01");
            setBadInput(to(), true);
            fireEvent.blur(to());
            press(screen.getByRole("button", { name: /^進行中の対局/ }));
            await wait(2000);
            press(screen.getByRole("button", { name: "終局済みの棋譜" }));
            await wait(2000);
            expect(onSearchChange.mock.calls.map(([search]) => search)).toEqual([{ live: 1 }, {}]);
            expect(from().value).toBe("2026-10-01");
            expect(screen.getByRole("alert").textContent).toBe("日付の入力が途中です。");

            // 途中だと伝えている日付は、ほかの条件の操作では効かない。
            fill(screen.getByLabelText("終わり方"), "resignation");
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { result: "resignation" },
                { keepScroll: true },
            );
            fill(name(), "RAMU");
            submitForm();
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { name: "RAMU", result: "resignation" },
                { keepScroll: true },
            );
            expect(from().value).toBe("2026-10-01");
            expect(screen.getByRole("alert").textContent).toBe("日付の入力が途中です。");

            fill(to(), "2026-10-20");
            await wait(700);
            expect(screen.queryByRole("alert")).toBeNull();
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { name: "RAMU", result: "resignation", from: "2026-10-01", to: "2026-10-20" },
                { keepScroll: true },
            );
        });

        it.each([
            ["年の途中の日付", { from: "0020-12-20", to: "" }, "日付の入力が途中です。"],
            ["片側が途中だった日付", { from: "2026-10-01", to: "" }, "日付の入力が途中です。"],
            ["逆の日付", { from: "2026-10-05", to: "2026-10-01" }, REVERSED],
        ])(
            "棋譜から戻ると、%sは誤りと一緒に残し、勝手に検索しない",
            async (_label, dates, error) => {
                render(
                    <RshogiCsaGameBrowser
                        search={{}}
                        initialDraft={{
                            conditionsKey: "{}",
                            values: { name: "", result: "", venue: "", event: "", ...dates },
                        }}
                        onSearchChange={onSearchChange}
                        onSelectGame={onSelectGame}
                    />,
                );
                expect({ from: from().value, to: to().value }).toEqual(dates);
                expect(screen.getByRole("alert").textContent).toBe(error);
                await wait(2000);
                expect(onSearchChange).not.toHaveBeenCalled();
            },
        );

        it("逆の日付では検索せずに一覧を残し、直すと検索する", async () => {
            render(<Harness initial={{ from: "2026-10-05" }} />);
            await wait(0);
            fill(to(), "2026-10-01");
            await wait(700);
            const alert = screen.getByRole("alert");
            expect(alert.textContent).toBe(REVERSED);
            expect(to().getAttribute("aria-invalid")).toBe("true");
            expect(to().getAttribute("aria-describedby")).toBe(alert.id);
            expect(onSearchChange).not.toHaveBeenCalled();
            expect(gameIds()).toEqual(["search-1"]);

            fill(to(), "2026-10-06");
            expect(screen.queryByText(REVERSED)).toBeNull();
            await wait(700);
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { from: "2026-10-05", to: "2026-10-06" },
                { keepScroll: true },
            );
        });

        it("名前は打っている間は検索せず、欄を離れると検索する", async () => {
            render(<Harness />);
            await wait(0);
            act(() => name().focus());
            fill(name(), " RAMU ");
            await wait(2000);
            expect(onSearchChange).not.toHaveBeenCalled();
            act(() => name().blur());
            expect(onSearchChange.mock.calls).toEqual([[{ name: "RAMU" }, { keepScroll: true }]]);
            act(() => name().focus());
            act(() => name().blur());
            expect(onSearchChange).toHaveBeenCalledTimes(1);
        });

        it("名前を消すと、欄を離れなくても条件が外れ、続けて打ち直した名前と「戻る」1 回分にまとまる", async () => {
            render(<Harness initial={{ name: "Panda" }} />);
            await wait(0);
            act(() => name().focus());
            fill(name(), "");
            await wait(500);
            expect(onSearchChange).not.toHaveBeenCalled();
            await wait(200);
            expect(onSearchChange).toHaveBeenLastCalledWith({}, { keepScroll: true });
            expect(document.activeElement).toBe(name());
            fill(name(), "RAMU");
            submitForm();
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { name: "RAMU" },
                { keepScroll: true, replace: true },
            );
            fill(name(), "COCO");
            submitForm();
            expect(onSearchChange).toHaveBeenLastCalledWith({ name: "COCO" }, { keepScroll: true });
        });

        it("検索のボタンを押すと 1 回だけ検索し、消えるボタンから結果の欄へフォーカスを移す", async () => {
            render(<Harness />);
            await wait(0);
            act(() => name().focus());
            fill(name(), "RAMU");
            press(screen.getByRole("button", { name: "検索" }));
            expect(onSearchChange).toHaveBeenCalledTimes(1);
            expect(document.activeElement).toBe(screen.getByRole("region", { name: "検索結果" }));
        });

        it("対局者名が空なら、虫めがねを押しても Enter を押しても、ページも記録も変えない", async () => {
            const track = vi.fn();
            fetchRshogiGameSearch.mockResolvedValue({ ...noGames, games: [game("p2")], page: 2 });
            render(
                <UsageTrackingProvider track={track}>
                    <Harness initial={{ result: "resignation", page: 2 }} />
                </UsageTrackingProvider>,
            );
            await wait(0);
            const status = screen.getByRole("status");
            fill(name(), "  ");
            press(screen.getByRole("button", { name: "検索" }));
            act(() => name().focus());
            submitForm();
            act(() => from().focus());
            submitForm();
            await wait(0);
            expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(1);
            expect(onSearchChange).not.toHaveBeenCalled();
            expect(track).not.toHaveBeenCalled();
            expect(status.textContent).toBe("");
        });

        it("対局者名が空でも、日付の欄で Enter を押すと、効いている日付で取り直す", async () => {
            render(<Harness initial={{ from: "2026-10-01" }} />);
            await wait(0);
            act(() => from().focus());
            submitForm();
            expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(2);
        });

        it("空白だけの対局者名は、欄を離れると空に戻す", async () => {
            render(<Harness />);
            await wait(0);
            act(() => name().focus());
            fill(name(), "  ");
            act(() => name().blur());
            expect(name().value).toBe("");
            expect(onSearchChange).not.toHaveBeenCalled();
        });

        it.each([
            ["年の途中の日付", { この日から: "0020-12-20" }],
            ["逆の日付", { この日から: "2026-12-20", この日まで: "2026-12-10" }],
            ["正しい日付", { この日から: "2026-12-20" }],
        ] as [string, Record<string, string>][])(
            "%sを入れてすぐ × を押すと、検索せずに空へ戻る",
            async (_label, dates) => {
                render(<Harness />);
                await wait(0);
                for (const [side, value] of Object.entries(dates)) {
                    const input = screen.getByLabelText(`終局した日（${side}）`);
                    act(() => input.focus());
                    fill(input, value);
                }
                press(screen.getByRole("button", { name: "終局した日 を外す" }));
                await wait(2000);
                expect(from().value + to().value).toBe("");
                expect(screen.queryByRole("alert")).toBeNull();
                expect(screen.queryByRole("button", { name: "終局した日 を外す" })).toBeNull();
                expect(onSearchChange).not.toHaveBeenCalled();
            },
        );

        it("名前を打ちかけて日付の × を押すと、日付だけを外し、名前は効かせて残す", async () => {
            render(<Harness initial={{ from: "2026-12-01" }} />);
            await wait(0);
            act(() => name().focus());
            fill(name(), "QQ");
            press(screen.getByRole("button", { name: "終局した日 を外す" }));
            await wait(1000);
            expect(onSearchChange).toHaveBeenLastCalledWith({ name: "QQ" }, { keepScroll: true });
            expect(name().value).toBe("QQ");
            expect(from().value).toBe("");
        });

        it("年だけ打って離れた日付も、× と「すべて外す」で消せる", async () => {
            render(<Harness />);
            await wait(0);
            const leaveUnfinished = () => {
                setBadInput(from(), true);
                act(() => from().focus());
                act(() => from().blur());
                expect(screen.getByRole("alert").textContent).toBe("日付の入力が途中です。");
            };
            for (const button of ["終局した日 を外す", "すべて外す"]) {
                leaveUnfinished();
                const input = from();
                press(screen.getByRole("button", { name: button }));
                expect(screen.queryByRole("alert")).toBeNull();
                // 途中の文字は値に出ないので、欄ごと作り直して消す。
                expect(from()).not.toBe(input);
            }
            leaveUnfinished();
            press(screen.getByRole("button", { name: /^進行中の対局/ }));
            press(screen.getByRole("button", { name: "終局済みの棋譜" }));
            expect(screen.queryByRole("alert")).toBeNull();
        });

        it("離れて効かせた名前が search に届く前に進行中の対局へ切り替えても、名前を落とさない", async () => {
            render(
                <RshogiCsaGameBrowser
                    search={{ name: "Panda", page: 2 }}
                    onSearchChange={onSearchChange}
                    onSelectGame={onSelectGame}
                    onSelectLiveGame={onSelectLiveGame}
                />,
            );
            await wait(0);
            act(() => name().focus());
            fill(name(), "RAMU");
            press(screen.getByRole("button", { name: /^進行中の対局/ }));
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { name: "RAMU", live: 1 },
                { replace: true, keepScroll: true },
            );
        });

        it("別の条件を選ぶと、打ちかけの名前も効かせる。逆の日付は効かせない", async () => {
            render(<Harness />);
            await wait(0);
            fill(name(), " RAMU ");
            fill(from(), "2026-10-05");
            fill(to(), "2026-10-01");
            fill(screen.getByLabelText("終わり方"), "resignation");
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { name: "RAMU", result: "resignation" },
                { keepScroll: true },
            );
            expect(screen.getByRole("alert").textContent).toBe(REVERSED);
            expect(from().value).toBe("2026-10-05");
        });

        it("閉じた選択欄をキーで続けて送っても、「戻る」は 1 回分にまとめる", async () => {
            render(<Harness />);
            await wait(0);
            fill(screen.getByLabelText("終わり方"), "resignation");
            await wait(300);
            fill(screen.getByLabelText("終わり方"), "time_expired");
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { result: "time_expired" },
                { keepScroll: true, replace: true },
            );
            await wait(1500);
            fill(screen.getByLabelText("終わり方"), "draw");
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { result: "draw" },
                { keepScroll: true },
            );
        });

        it("検索するたびに、利用状況を 1 回だけ数える", async () => {
            const track = vi.fn();
            render(
                <UsageTrackingProvider track={track}>
                    <Harness />
                </UsageTrackingProvider>,
            );
            await wait(0);
            submitForm();
            expect(track).not.toHaveBeenCalled();
            fill(screen.getByLabelText("対局者名"), "RAMU");
            submitForm();
            fill(screen.getByLabelText("対局場所"), "floodgate");
            await wait(0);
            fireEvent.click(screen.getByRole("button", { name: "対局場所: Floodgate を外す" }));
            fireEvent.click(screen.getByRole("button", { name: "すべて外す" }));
            expect(track.mock.calls).toEqual([
                ["ui_action", { action: "viewer.search" }],
                ["ui_action", { action: "viewer.search" }],
            ]);
        });
    });

    describe("条件の欄が一覧の横に入らない画面", () => {
        const openFilters = async () => {
            const button = document.querySelector<HTMLButtonElement>(
                '[data-usage-action="viewer.search_detail"]',
            );
            if (!button) throw new Error("条件の箱がありません");
            fireEvent.click(button);
            return { button, sheet: await screen.findByRole("dialog") };
        };
        beforeEach(stubNarrowScreen);

        it("今の条件を 1 つの箱に全部出し、欄は開くまで置かない", async () => {
            render(
                <Harness
                    initial={{
                        venue: "floodgate",
                        name: "RAMU",
                        event: "WCSC36",
                        result: "resignation",
                        from: "2026-10-01",
                        to: "2026-12-31",
                    }}
                />,
            );
            await screen.findByText("23件中 1-20件");
            expect(screen.queryByLabelText("対局者名")).toBeNull();
            const { button, sheet } = await openFilters();
            expect(button.textContent).toBe(
                "適用中の条件 5 件 RAMU投了2026/10/01〜12/31FloodgateWCSC36",
            );
            expect(within(sheet).getByLabelText<HTMLInputElement>("対局者名").value).toBe("RAMU");
        });

        it("決定するまで検索せず、閉じると変えた値を捨てる", async () => {
            render(<Harness />);
            await screen.findByText("もっと見る");
            const { button, sheet } = await openFilters();
            fireEvent.change(within(sheet).getByLabelText("終わり方"), {
                target: { value: "resignation" },
            });
            fireEvent.click(within(sheet).getByRole("button", { name: "キャンセル" }));
            await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
            await waitFor(() => expect(document.activeElement).toBe(button));
            expect(onSearchChange).not.toHaveBeenCalled();

            const reopened = (await openFilters()).sheet;
            const result = within(reopened).getByLabelText<HTMLSelectElement>("終わり方");
            expect(result.value).toBe("");
            fireEvent.change(result, { target: { value: "resignation" } });
            fireEvent.change(within(reopened).getByLabelText("対局者名"), {
                target: { value: "RAMU" },
            });
            submitForm();
            expect(onSearchChange.mock.calls).toEqual([[{ name: "RAMU", result: "resignation" }]]);
            await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
            await waitFor(() =>
                expect(document.activeElement).toBe(
                    screen.getByRole("region", { name: "検索結果" }),
                ),
            );
        });

        it("逆の日付で決定すると、面を開いたまま理由を出す", async () => {
            render(<Harness />);
            await screen.findByText("もっと見る");
            const { sheet } = await openFilters();
            fireEvent.change(within(sheet).getByLabelText("終局した日（この日から）"), {
                target: { value: "2026-10-05" },
            });
            fireEvent.change(within(sheet).getByLabelText("終局した日（この日まで）"), {
                target: { value: "2026-10-01" },
            });
            expect(within(sheet).queryByRole("alert")).toBeNull();
            submitForm();
            expect(within(sheet).getByRole("alert").textContent).toBe("日付の前後が逆です。");
            expect(onSearchChange).not.toHaveBeenCalled();
            fireEvent.click(within(sheet).getByRole("button", { name: "終局した日 を外す" }));
            expect(within(sheet).queryByRole("alert")).toBeNull();
        });

        it("面で出した日付の誤りを、欄が一覧の横に入る大きさへ持ち越さない", async () => {
            const setWide = stubResizableScreen();
            render(<Harness />);
            await screen.findByText("もっと見る");
            const { sheet } = await openFilters();
            for (const [side, value] of [
                ["この日から", "2026-10-05"],
                ["この日まで", "2026-10-01"],
            ])
                fireEvent.change(within(sheet).getByLabelText(`終局した日（${side}）`), {
                    target: { value },
                });
            submitForm();
            expect(within(sheet).getByRole("alert")).toBeTruthy();
            setWide(true);
            expect(screen.getByLabelText<HTMLInputElement>("終局した日（この日から）").value).toBe(
                "",
            );
            expect(screen.queryByRole("alert")).toBeNull();
        });

        it("面を開いたまま広げ、条件を変えて狭く戻しても、入れかけの面を出し直さない", async () => {
            const setWide = stubResizableScreen();
            render(<Harness />);
            await screen.findByText("もっと見る");
            const { sheet } = await openFilters();
            fireEvent.change(within(sheet).getByLabelText("対局者名"), {
                target: { value: "RAMU" },
            });
            setWide(true);
            expect(screen.getByLabelText<HTMLInputElement>("対局者名").value).toBe("");
            fireEvent.change(screen.getByLabelText("終わり方"), {
                target: { value: "resignation" },
            });
            setWide(false);
            expect(screen.queryByRole("dialog")).toBeNull();
            const reopened = (await openFilters()).sheet;
            expect(within(reopened).getByLabelText<HTMLInputElement>("対局者名").value).toBe("");
            expect(within(reopened).getByLabelText<HTMLSelectElement>("終わり方").value).toBe(
                "resignation",
            );
        });

        it("面を開いたまま履歴で条件が変わったら、前の条件の面を閉じる", async () => {
            const view = (search: RshogiGameBrowserSearch) => (
                <RshogiCsaGameBrowser
                    search={search}
                    onSearchChange={onSearchChange}
                    onSelectGame={onSelectGame}
                />
            );
            const { rerender } = render(view({ name: "RAMU" }));
            await screen.findByText("23件中 1-20件");
            await openFilters();
            rerender(view({ name: "RAMU", page: 2 }));
            expect(screen.getByRole("dialog")).toBeTruthy();
            rerender(view({ result: "resignation" }));
            await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        });

        it("面で選んだイベントは、後ろの一覧が入れ替わっても選択肢に残る", async () => {
            let respond: () => void = () => {};
            fetchRshogiGameSearch.mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        respond = () => resolve(noGames);
                    }),
            );
            render(
                <RshogiCsaGameBrowser
                    initialRecentGames={{ games: [game("recent-1", { event: "DR2" })] }}
                    search={{ result: "resignation" }}
                    onSearchChange={onSearchChange}
                    onSelectGame={onSelectGame}
                />,
            );
            const { sheet } = await openFilters();
            const event = within(sheet).getByLabelText<HTMLSelectElement>("イベント");
            fireEvent.change(event, { target: { value: "DR2" } });
            expect(event.value).toBe("DR2");
            await act(async () => respond());
            expect(event.value).toBe("DR2");
        });

        it("すべて外すと、面を開かずに新着順の一覧へ戻る", async () => {
            render(<Harness initial={{ name: "RAMU", result: "resignation" }} />);
            await screen.findByText("23件中 1-20件");
            fireEvent.click(screen.getByRole("button", { name: "すべて外す" }));
            expect(onSearchChange).toHaveBeenLastCalledWith({}, { keepScroll: true });
            await waitFor(() => expect(gameIds()).toEqual(["recent-1"]));
        });
    });

    describe("新着順の一覧と検索の切り分け", () => {
        it("検索条件つきで開いたときは新着順の一覧を取得しない", async () => {
            render(<Harness initial={{ event: "WCSC36" }} />);

            await screen.findByText("23件中 1-20件");
            expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(1);
            expect(fetchRshogiGameList).not.toHaveBeenCalled();
        });

        it("検索をやめたときに、未取得なら新着順の一覧を取得する", async () => {
            render(<Harness initial={{ event: "WCSC36" }} />);
            await screen.findByText("23件中 1-20件");

            fireEvent.click(screen.getByRole("button", { name: "すべて外す" }));

            await waitFor(() => expect(fetchRshogiGameList).toHaveBeenCalledTimes(1));
            await waitFor(() => expect(gameIds()).toEqual(["recent-1"]));
            expect(screen.getByText("もっと見る")).toBeTruthy();
        });

        it("取得済みの新着順の一覧は、検索から戻っても取り直さない", async () => {
            render(<Harness />);
            await screen.findByText("もっと見る");

            fireEvent.change(screen.getByLabelText("対局者名"), { target: { value: "RAMU" } });
            submitForm();
            await screen.findByText("23件中 1-20件");
            fireEvent.click(screen.getByRole("button", { name: "すべて外す" }));

            await waitFor(() => expect(gameIds()).toEqual(["recent-1"]));
            expect(fetchRshogiGameList).toHaveBeenCalledTimes(1);
        });

        it("検索に入った後で新着順の一覧の取得が失敗しても、検索結果にエラーを出さない", async () => {
            let rejectRecent: (error: Error) => void = () => {};
            fetchRshogiGameList.mockImplementation(
                () =>
                    new Promise((_resolve, reject) => {
                        rejectRecent = reject;
                    }),
            );
            render(<Harness />);
            await waitFor(() => expect(fetchRshogiGameList).toHaveBeenCalledTimes(1));
            const recentSignal = fetchRshogiGameList.mock.calls[0]?.[0]?.signal as AbortSignal;

            // 新着順の一覧が返る前に検索する。
            fireEvent.change(screen.getByLabelText("対局者名"), { target: { value: "RAMU" } });
            submitForm();
            await screen.findByText("23件中 1-20件");
            expect(recentSignal.aborted).toBe(true);

            await act(async () => {
                rejectRecent(new Error("新着一覧の取得に失敗"));
                await Promise.resolve();
            });

            expect(screen.queryByRole("alert")).toBeNull();
            expect(screen.queryByText("新着一覧の取得に失敗")).toBeNull();
            expect(gameIds()).toEqual(["search-1"]);
        });

        it("検索に入った後で届いた新着順の一覧が、検索結果を上書きしない", async () => {
            let resolveRecent: (page: unknown) => void = () => {};
            fetchRshogiGameList.mockImplementation(
                () =>
                    new Promise((resolve) => {
                        resolveRecent = resolve;
                    }),
            );
            render(<Harness />);
            await waitFor(() => expect(fetchRshogiGameList).toHaveBeenCalledTimes(1));

            fireEvent.change(screen.getByLabelText("対局者名"), { target: { value: "RAMU" } });
            submitForm();
            await screen.findByText("23件中 1-20件");

            await act(async () => {
                resolveRecent({ games: [game("late-recent")], nextCursor: "cursor-9" });
                await Promise.resolve();
            });

            expect(gameIds()).toEqual(["search-1"]);
            expect(screen.queryByText("もっと見る")).toBeNull();
        });

        it("検索のエラーを、検索をやめた後の新着順の一覧に持ち越さない", async () => {
            fetchRshogiGameSearch.mockRejectedValueOnce(new Error("検索に失敗"));
            render(<Harness />);
            await screen.findByText("もっと見る");

            fireEvent.change(screen.getByLabelText("対局者名"), { target: { value: "RAMU" } });
            submitForm();
            expect((await screen.findByRole("alert")).textContent).toBe(
                "棋譜検索に失敗しました再試行",
            );

            fireEvent.click(screen.getByRole("button", { name: "すべて外す" }));

            await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
            expect(gameIds()).toEqual(["recent-1"]);
        });
    });

    describe("検索とページ送り", () => {
        it("条件入力と検索実行で検索結果とページ番号方式へ切り替える", async () => {
            render(<Harness />);
            await screen.findByText("もっと見る");

            fireEvent.change(screen.getByLabelText("対局者名"), { target: { value: "RAMU" } });
            submitForm();

            await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(1));
            expect(fetchRshogiGameSearch).toHaveBeenCalledWith(
                expect.objectContaining({
                    baseUrl: "https://example.test/rshogi",
                    name: "RAMU",
                    page: 1,
                    pageSize: 20,
                }),
            );
            expect(await screen.findByText("23件中 1-20件")).toBeTruthy();
            expect(gameIds()).toEqual(["search-1"]);
            expect(screen.queryByText("もっと見る")).toBeNull();
        });

        it("検索に失敗したら、サーバーの内部の文は出さず、欄の中の再試行で同じ条件を取り直す", async () => {
            fetchRshogiGameSearch.mockRejectedValueOnce(new Error("HTTP 500 Internal"));
            render(<Harness />);
            await screen.findByText("もっと見る");

            fireEvent.change(screen.getByLabelText("対局者名"), { target: { value: "RAMU" } });
            submitForm();

            const alert = await screen.findByRole("alert");
            expect(alert.textContent).toBe("棋譜検索に失敗しました再試行");
            expect(screen.queryByText(/HTTP 500/)).toBeNull();
            fireEvent.click(within(alert).getByRole("button", { name: "再試行" }));
            await waitFor(() => expect(gameIds()).toEqual(["search-1"]));
            expect(fetchRshogiGameSearch).toHaveBeenLastCalledWith(
                expect.objectContaining({ name: "RAMU", page: 1 }),
            );
            expect(screen.queryByRole("alert")).toBeNull();
        });

        it("検索しているあいだは前の行を残し、結果が届いたら入れ替えて先頭から見せる", async () => {
            let finish: ((page: unknown) => void) | undefined;
            fetchRshogiGameSearch.mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        finish = resolve;
                    }),
            );
            render(<Harness />);
            await screen.findByText("もっと見る");
            listScroller().scrollTop = 500;

            fireEvent.change(screen.getByLabelText("対局者名"), { target: { value: "RAMU" } });
            submitForm();
            await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(1));
            expect(gameIds()).toEqual(["recent-1"]);
            expect(screen.queryByText("この条件に合う棋譜はありません。")).toBeNull();
            expect(listScroller().scrollTop).toBe(500);

            finish?.({
                games: [game("found")],
                page: 1,
                pageSize: 20,
                hasNext: false,
                totalCount: 1,
            });
            await waitFor(() => expect(gameIds()).toEqual(["found"]));
            expect(listScroller().scrollTop).toBe(0);
        });

        it("入力中の条件と実行済み条件を分離して次ページと前ページを取得する", async () => {
            fetchRshogiGameSearch
                .mockResolvedValueOnce({
                    games: [game("search-1")],
                    page: 1,
                    pageSize: 20,
                    hasNext: true,
                    totalCount: 23,
                })
                .mockResolvedValueOnce({
                    games: [game("search-2")],
                    page: 2,
                    pageSize: 20,
                    hasNext: false,
                    totalCount: 23,
                })
                .mockResolvedValueOnce({
                    games: [game("search-1-returned")],
                    page: 1,
                    pageSize: 20,
                    hasNext: true,
                    totalCount: 23,
                });

            render(<Harness />);
            await screen.findByText("もっと見る");

            fireEvent.change(screen.getByLabelText("対局者名"), { target: { value: "RAMU" } });
            submitForm();
            await screen.findByText("23件中 1-20件");

            fireEvent.change(screen.getByLabelText("対局者名"), { target: { value: "OTHER" } });
            listScroller().scrollTop = 500;
            fireEvent.click(screen.getByRole("button", { name: "次へ" }));

            await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(2));
            expect(fetchRshogiGameSearch).toHaveBeenNthCalledWith(
                2,
                expect.objectContaining({ name: "RAMU", page: 2, pageSize: 20 }),
            );
            expect(await screen.findByText("23件中 21-23件")).toBeTruthy();
            expect(gameIds()).toEqual(["search-2"]);
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { name: "RAMU", page: 2 },
                { keepScroll: true, isResponse: true },
            );
            await waitFor(() =>
                expect(document.activeElement).toBe(
                    screen.getByRole("region", { name: "検索結果" }),
                ),
            );
            expect(listScroller().scrollTop).toBe(0);

            fireEvent.click(screen.getByRole("button", { name: "前へ" }));

            await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(3));
            expect(fetchRshogiGameSearch).toHaveBeenNthCalledWith(
                3,
                expect.objectContaining({ name: "RAMU", page: 1, pageSize: 20 }),
            );
            expect(await screen.findByText("23件中 1-20件")).toBeTruthy();
            expect(gameIds()).toEqual(["search-1-returned"]);
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { name: "RAMU" },
                { keepScroll: true, isResponse: true },
            );
            expect((screen.getByLabelText("対局者名") as HTMLInputElement).value).toBe("OTHER");
        });

        const isInactive = (name: string): boolean =>
            screen.getByRole("button", { name }).getAttribute("aria-disabled") === "true";

        it("複数ページの結果は、総件数を表示して読み上げる", async () => {
            fetchRshogiGameSearch.mockResolvedValueOnce({
                games: Array.from({ length: 20 }, (_, index) => game(`found-${index}`)),
                page: 1,
                pageSize: 20,
                hasNext: true,
                totalCount: 23,
            });
            render(<Harness />);
            await screen.findByText("もっと見る");
            fireEvent.change(screen.getByLabelText("対局者名"), { target: { value: "RAMU" } });
            submitForm();

            await screen.findByText("23件中 1-20件");
            expect(screen.getByRole("status").textContent).toBe("検索結果は 23 件です。");
            expect(isInactive("次へ")).toBe(false);
        });

        it("1 ページに収まる結果は件数だけを出し、ページ送りを出さない", async () => {
            fetchRshogiGameSearch.mockResolvedValueOnce({
                games: Array.from({ length: 7 }, (_, index) => game(`found-${index}`)),
                page: 1,
                pageSize: 20,
                hasNext: false,
                totalCount: 7,
            });
            render(<Harness initial={{ name: "RAMU" }} />);

            expect(await screen.findByText("7件")).toBeTruthy();
            expect(screen.queryByRole("button", { name: "前へ" })).toBeNull();
            expect(screen.queryByRole("button", { name: "次へ" })).toBeNull();
        });

        it("途中のページは前後へ進め、最後のページで次へを止め、先頭の読み上げを残さない", async () => {
            const lastPage = 3;
            fetchRshogiGameSearch.mockImplementation(async ({ page = 1 }) => ({
                games: [game(`page-${page}`)],
                page,
                pageSize: 20,
                hasNext: page < lastPage,
                totalCount: 47,
            }));
            render(<Harness />);
            await screen.findByText("もっと見る");
            fireEvent.change(screen.getByLabelText("対局者名"), { target: { value: "RAMU" } });
            submitForm();

            await screen.findByText("47件中 1-20件");
            const status = screen.getByRole("status");
            expect(status.textContent).toBe("検索結果は 47 件です。");
            expect([isInactive("前へ"), isInactive("次へ")]).toEqual([true, false]);

            fireEvent.click(screen.getByRole("button", { name: "次へ" }));
            await screen.findByText("47件中 21-40件");
            await waitFor(() =>
                expect([isInactive("前へ"), isInactive("次へ")]).toEqual([false, false]),
            );
            expect(status.textContent).toBe("");

            fireEvent.click(screen.getByRole("button", { name: "次へ" }));
            await screen.findByText("47件中 41-47件");
            await waitFor(() =>
                expect([isInactive("前へ"), isInactive("次へ")]).toEqual([false, true]),
            );
            expect(status.textContent).toBe("");
        });

        it("ページを移ると足の範囲が読み上げの欄の中で変わり、条件を変えた結果では件数だけを読み上げる", async () => {
            fetchRshogiGameSearch.mockImplementation(async ({ page = 1 }) => ({
                games: [game(`page-${page}`)],
                page,
                pageSize: 20,
                hasNext: page < 3,
                totalCount: 47,
            }));
            render(<Harness initial={{ name: "RAMU" }} />);
            const range = await screen.findByText("47件中 1-20件");
            expect(range.getAttribute("aria-live")).toBe("polite");

            fireEvent.click(screen.getByRole("button", { name: "次へ" }));
            // 要素を作り直すと、変わった文が読み上げられない。
            await waitFor(() => expect(range.textContent).toBe("47件中 21-40件"));
            expect(range.isConnected).toBe(true);

            fireEvent.change(screen.getByLabelText("対局者名"), { target: { value: "OTHER" } });
            submitForm();
            expect(await screen.findByText("47件中 1-20件")).not.toBe(range);
            expect(screen.getByRole("status").textContent).toBe("検索結果は 47 件です。");
        });

        it("先頭のページへ戻る検索では、URL を合わせた後も結果の読み上げを残す", async () => {
            fetchRshogiGameSearch.mockImplementation(async ({ page = 1 }) => ({
                games: [game(`page-${page}`)],
                page,
                pageSize: 20,
                hasNext: page < 3,
                totalCount: 47,
            }));
            render(<Harness initial={{ name: "RAMU", page: 3 }} />);
            await screen.findByText("47件中 41-47件");
            submitForm();
            await screen.findByText("47件中 1-20件");
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { name: "RAMU" },
                { keepScroll: true, isResponse: true },
            );
            expect(screen.getByRole("status").textContent).toBe("検索結果は 47 件です。");
        });

        it("次の条件の結果を待つ間は、出しているページのボタンを押せない形で残し、0 件なら消す", async () => {
            let finish: ((page: unknown) => void) | undefined;
            render(<Harness initial={{ name: "RAMU" }} />);
            await screen.findByText("23件中 1-20件");
            fetchRshogiGameSearch.mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        finish = resolve;
                    }),
            );
            fireEvent.change(screen.getByLabelText("対局者名"), { target: { value: "OTHER" } });
            submitForm();
            await waitFor(() => expect(finish).toBeDefined());
            expect([isInactive("前へ"), isInactive("次へ")]).toEqual([true, true]);
            await act(async () => finish?.(noGames));
            expect(screen.queryByRole("button", { name: "次へ" })).toBeNull();
        });

        it("0 件や 1 ページの結果から履歴で次のページへ移れなくても、足から取り直せる", async () => {
            const props = {
                apiBaseUrl: "https://example.test/rshogi",
                onSearchChange,
                onSelectGame,
            };
            fetchRshogiGameSearch
                .mockResolvedValueOnce(noGames)
                .mockRejectedValueOnce(new Error("failed"))
                .mockImplementationOnce(() => new Promise(() => {}));
            const { rerender } = render(
                <RshogiCsaGameBrowser {...props} search={{ name: "RAMU" }} />,
            );
            await screen.findByText("この条件に合う棋譜はありません。");
            expect(screen.queryByRole("button", { name: "次へ" })).toBeNull();
            rerender(<RshogiCsaGameBrowser {...props} search={{ name: "RAMU", page: 2 }} />);
            await screen.findByRole("alert");
            rerender(<RshogiCsaGameBrowser {...props} search={{ name: "RAMU" }} />);
            const retry = screen.getByRole("button", { name: "再試行" });
            retry.focus();
            fireEvent.click(retry);
            await waitFor(() =>
                expect(fetchRshogiGameSearch).toHaveBeenLastCalledWith(
                    expect.objectContaining({ name: "RAMU", page: 2 }),
                ),
            );
            expect(document.activeElement).toBe(retry);
        });

        it("URL のページから検索し、条件変更で先頭に戻る", async () => {
            fetchRshogiGameSearch.mockResolvedValueOnce({
                games: [game("initial-page-two")],
                page: 2,
                pageSize: 20,
                hasNext: false,
                totalCount: 23,
            });
            render(<Harness initial={{ name: "RAMU", page: 2 }} />);
            await waitFor(() =>
                expect(fetchRshogiGameSearch).toHaveBeenCalledWith(
                    expect.objectContaining({ name: "RAMU", page: 2 }),
                ),
            );
            await screen.findByText("23件中 21-23件");
            await act(async () => {
                await fetchRshogiGameSearch.mock.results.at(-1)?.value;
            });
            expect(document.activeElement).not.toBe(
                screen.getByRole("region", { name: "検索結果" }),
            );
            fireEvent.change(screen.getByLabelText("対局者名"), { target: { value: "OTHER" } });
            submitForm();
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { name: "OTHER" },
                { keepScroll: true },
            );
            await waitFor(() =>
                expect(fetchRshogiGameSearch).toHaveBeenLastCalledWith(
                    expect.objectContaining({ name: "OTHER", page: 1 }),
                ),
            );
        });

        it("次のページを待つ間に対局者名を打ち始めたら、結果が届いてもフォーカスを移さず、打ちかけの名前で検索しない", async () => {
            const result = {
                games: [game("one")],
                page: 1,
                pageSize: 20,
                hasNext: true,
                totalCount: 43,
            };
            let respond: () => void = () => {};
            fetchRshogiGameSearch.mockResolvedValueOnce(result).mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        respond = () => resolve({ ...result, games: [game("two")], page: 2 });
                    }),
            );
            render(<Harness initial={{ result: "resignation" }} />);
            await screen.findByText("43件中 1-20件");
            press(screen.getByRole("button", { name: "次へ" }));
            const input = screen.getByLabelText("対局者名");
            act(() => input.focus());
            fireEvent.change(input, { target: { value: "RA" } });
            await act(async () => respond());
            expect(await screen.findByText("43件中 21-40件")).toBeTruthy();
            expect(document.activeElement).toBe(input);
            expect((input as HTMLInputElement).value).toBe("RA");
            expect(onSearchChange).toHaveBeenCalledExactlyOnceWith(
                { result: "resignation", page: 2 },
                { keepScroll: true, isResponse: true },
            );
            expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(2);
        });

        it("ページ取得に失敗しても前の結果から再試行できる", async () => {
            fetchRshogiGameSearch
                .mockResolvedValueOnce({
                    games: [game("one")],
                    page: 1,
                    pageSize: 20,
                    hasNext: true,
                    totalCount: 23,
                })
                .mockRejectedValueOnce(new Error("failed"))
                .mockResolvedValueOnce({
                    games: [game("two")],
                    page: 2,
                    pageSize: 20,
                    hasNext: false,
                    totalCount: 23,
                });
            render(<Harness initial={{ name: "RAMU" }} />);
            await screen.findByText("23件中 1-20件");
            fireEvent.click(screen.getByRole("button", { name: "次へ" }));
            expect((await screen.findByRole("alert")).textContent).toBe("棋譜検索に失敗しました");
            expect(onSearchChange).not.toHaveBeenCalled();
            expect(gameIds()).toEqual(["one"]);
            fireEvent.click(screen.getByRole("button", { name: "再試行" }));
            await screen.findByText("23件中 21-23件");
            expect(gameIds()).toEqual(["two"]);
            expect(onSearchChange).toHaveBeenCalledExactlyOnceWith(
                { name: "RAMU", page: 2 },
                { keepScroll: true, isResponse: true },
            );
            expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(3);
        });

        it("離れたページの取得に失敗したら、再試行で隣ではなくそのページを取り直す", async () => {
            const page = (number: number) => ({
                games: [game(`page-${number}`)],
                page: number,
                pageSize: 20,
                hasNext: true,
                totalCount: 100,
            });
            fetchRshogiGameSearch
                .mockResolvedValueOnce(page(3))
                .mockRejectedValueOnce(new Error("failed"))
                .mockResolvedValueOnce(page(1));
            render(<Harness initial={{ name: "RAMU", page: 3 }} />);
            await screen.findByText("100件中 41-60件");
            submitForm();
            await screen.findByRole("alert");
            expect(gameIds()).toEqual(["page-3"]);

            fireEvent.click(screen.getByRole("button", { name: "再試行" }));
            await screen.findByText("100件中 1-20件");
            expect(fetchRshogiGameSearch).toHaveBeenLastCalledWith(
                expect.objectContaining({ name: "RAMU", page: 1 }),
            );
        });

        it("範囲外のページを最終ページへ移す", async () => {
            fetchRshogiGameSearch
                .mockResolvedValueOnce({
                    games: [],
                    page: 999,
                    pageSize: 20,
                    hasNext: false,
                    totalCount: 23,
                })
                .mockResolvedValueOnce({
                    games: [game("last")],
                    page: 2,
                    pageSize: 20,
                    hasNext: false,
                    totalCount: 23,
                });
            render(<Harness initial={{ name: "RAMU", page: 999 }} />);
            await screen.findByText("23件中 21-23件");
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { name: "RAMU", page: 2 },
                { replace: true, keepScroll: true, isResponse: true },
            );
            expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(2);
            await act(async () => {
                await fetchRshogiGameSearch.mock.results.at(-1)?.value;
            });
        });

        it("サーバーが丸めたページに URL を合わせる", async () => {
            fetchRshogiGameSearch.mockResolvedValueOnce({
                games: [game("last")],
                page: 2,
                pageSize: 20,
                hasNext: false,
                totalCount: 23,
            });
            render(<Harness initial={{ name: "RAMU", page: 999 }} />);
            await screen.findByText("23件中 21-23件");
            await waitFor(() =>
                expect(onSearchChange).toHaveBeenLastCalledWith(
                    { name: "RAMU", page: 2 },
                    { replace: true, keepScroll: true, isResponse: true },
                ),
            );
            await act(async () => {
                await fetchRshogiGameSearch.mock.results.at(-1)?.value;
            });
        });

        it("URL補正後に同じ条件で再検索し、画面を離れると通信を中止する", async () => {
            fetchRshogiGameSearch
                .mockResolvedValueOnce({
                    games: [game("last")],
                    page: 1,
                    pageSize: 20,
                    hasNext: false,
                    totalCount: 1,
                })
                .mockImplementationOnce(() => new Promise(() => {}));
            const view = render(<Harness initial={{ name: "RAMU", page: 999 }} />);
            await screen.findByText("1件");
            await waitFor(() =>
                expect(onSearchChange).toHaveBeenLastCalledWith(
                    { name: "RAMU" },
                    { replace: true, keepScroll: true, isResponse: true },
                ),
            );
            expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(1);

            submitForm();
            await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(2));
            expect(onSearchChange).toHaveBeenCalledTimes(1);
            const retry = fetchRshogiGameSearch.mock.calls[1][0];
            expect(retry.signal.aborted).toBe(false);

            view.unmount();
            expect(retry.signal.aborted).toBe(true);
        });

        it("範囲外のページから再取得した結果が届くまでフォーカスしない", async () => {
            let resolveLast: (value: unknown) => void = () => {};
            fetchRshogiGameSearch
                .mockResolvedValueOnce({
                    games: [game("old")],
                    page: 1,
                    pageSize: 20,
                    hasNext: true,
                    totalCount: 23,
                })
                .mockResolvedValueOnce({
                    games: [],
                    page: 2,
                    pageSize: 20,
                    hasNext: false,
                    totalCount: 1,
                })
                .mockImplementationOnce(
                    () =>
                        new Promise((resolve) => {
                            resolveLast = resolve;
                        }),
                );
            render(<Harness initial={{ name: "RAMU" }} />);
            await screen.findByText("23件中 1-20件");
            fireEvent.click(screen.getByRole("button", { name: "次へ" }));
            await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(3));
            expect(document.activeElement).not.toBe(
                screen.getByRole("region", { name: "検索結果" }),
            );
            await act(async () => {
                resolveLast({
                    games: [game("new")],
                    page: 1,
                    pageSize: 20,
                    hasNext: false,
                    totalCount: 1,
                });
            });
            await waitFor(() =>
                expect(document.activeElement).toBe(
                    screen.getByRole("region", { name: "検索結果" }),
                ),
            );
        });

        it("履歴移動で中断したボタン操作は後の移動でフォーカスしない", async () => {
            fetchRshogiGameSearch.mockImplementation(({ page }: { page: number }) =>
                page === 2
                    ? new Promise(() => {})
                    : Promise.resolve({
                          games: [game("one")],
                          page: 1,
                          pageSize: 20,
                          hasNext: true,
                          totalCount: 23,
                      }),
            );
            const props = {
                apiBaseUrl: "https://example.test/rshogi",
                onSelectGame,
                onSearchChange,
            };
            const { rerender } = render(
                <RshogiCsaGameBrowser {...props} search={{ name: "RAMU" }} />,
            );
            await screen.findByText("23件中 1-20件");
            fireEvent.click(screen.getByRole("button", { name: "次へ" }));
            rerender(<RshogiCsaGameBrowser {...props} search={{ name: "RAMU", page: 2 }} />);
            await waitFor(() =>
                expect(fetchRshogiGameSearch).toHaveBeenLastCalledWith(
                    expect.objectContaining({ page: 2 }),
                ),
            );
            rerender(<RshogiCsaGameBrowser {...props} search={{ name: "RAMU" }} />);
            await waitFor(() =>
                expect(fetchRshogiGameSearch).toHaveBeenLastCalledWith(
                    expect.objectContaining({ page: 1 }),
                ),
            );
            fetchRshogiGameSearch.mockResolvedValueOnce({
                games: [game("two")],
                page: 2,
                pageSize: 20,
                hasNext: false,
                totalCount: 23,
            });
            rerender(<RshogiCsaGameBrowser {...props} search={{ name: "RAMU", page: 2 }} />);
            await screen.findByText("23件中 21-23件");
            await act(async () => {
                await fetchRshogiGameSearch.mock.results.at(-1)?.value;
            });
            expect(document.activeElement).not.toBe(
                screen.getByRole("region", { name: "検索結果" }),
            );
        });

        it("0 件なら、件数もページ送りも出さない", async () => {
            fetchRshogiGameSearch.mockResolvedValueOnce({
                games: [],
                page: 1,
                pageSize: 20,
                hasNext: false,
                totalCount: 0,
            });
            render(<Harness initial={{ name: "RAMU" }} />);
            await screen.findByText("この条件に合う棋譜はありません。");
            expect(document.querySelector("[data-list-footer]")?.textContent).toBe("");
            expect(screen.queryByRole("button", { name: "次へ" })).toBeNull();
        });

        it("条件は欄ごとに 1 つずつ外せる。日付は範囲ごと外す", async () => {
            render(
                <Harness
                    initial={{
                        venue: "floodgate",
                        name: "RAMU",
                        event: "WCSC36",
                        result: "resignation",
                        from: "2026-10-01",
                        to: "2026-10-02",
                    }}
                />,
            );
            await screen.findByText("23件中 1-20件");
            expect(
                screen
                    .getAllByRole("button", { name: /を外す$/ })
                    .map((button) => button.getAttribute("aria-label")),
            ).toEqual([
                "対局者名: RAMU を外す",
                "イベント: WCSC36 を外す",
                "対局場所: Floodgate を外す",
                "終わり方: 投了 を外す",
                "終局した日 を外す",
            ]);

            fireEvent.click(screen.getByRole("button", { name: "終局した日 を外す" }));
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { venue: "floodgate", event: "WCSC36", name: "RAMU", result: "resignation" },
                { keepScroll: true },
            );
        });

        it.each([
            [
                "1 件",
                { games: [game("found")], page: 1, pageSize: 20, hasNext: false, totalCount: 1 },
            ],
            ["再び 0 件", { games: [], page: 1, pageSize: 20, hasNext: false, totalCount: 0 }],
        ] as const)(
            "条件を外すと、再検索のあいだも結果欄にフォーカスを残し、結果 (%s) を読み上げる",
            async (_label, finished) => {
                let finish: ((page: unknown) => void) | undefined;
                fetchRshogiGameSearch
                    .mockResolvedValueOnce({
                        games: [],
                        page: 1,
                        pageSize: 20,
                        hasNext: false,
                        totalCount: 0,
                    })
                    .mockImplementationOnce(
                        () =>
                            new Promise((resolve) => {
                                finish = resolve;
                            }),
                    );
                render(<Harness initial={{ name: "RAMU", result: "resignation" }} />);
                const status = screen.getByRole("status");
                await screen.findByText("この条件に合う棋譜はありません。");
                // URL から開いたときの検索は利用者の操作ではないので読み上げない。
                expect(status.textContent).toBe("");

                fireEvent.click(screen.getByRole("button", { name: "対局者名: RAMU を外す" }));

                await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(2));
                expect(document.activeElement).toBe(
                    screen.getByRole("region", { name: "検索結果" }),
                );
                expect(screen.getByRole("status")).toBe(status);
                expect(status.textContent).toBe("検索しています。");
                finish?.(finished);
                await waitFor(() =>
                    expect(status.textContent).toBe(`検索結果は ${finished.totalCount} 件です。`),
                );
            },
        );

        it.each([
            ["最後の条件を外す", { name: "RAMU" }, "対局者名: RAMU を外す"],
            ["すべて外す", { name: "RAMU", venue: "other" }, "すべて外す"],
        ] as const)(
            "%sと、新着一覧の読み込み中と表示完了を読み上げ、追加読み込みは読み上げない",
            async (_label, initial, buttonName) => {
                fetchRshogiGameSearch.mockResolvedValue({
                    games: [],
                    page: 1,
                    pageSize: 20,
                    hasNext: false,
                    totalCount: 0,
                });
                const pending: ((page: unknown) => void)[] = [];
                fetchRshogiGameList.mockImplementation(
                    () =>
                        new Promise((resolve) => {
                            pending.push(resolve);
                        }),
                );
                render(<Harness initial={initial} />);
                const status = screen.getByRole("status");
                await screen.findByText("この条件に合う棋譜はありません。");

                fireEvent.click(screen.getByRole("button", { name: buttonName }));

                await waitFor(() => expect(fetchRshogiGameList).toHaveBeenCalledTimes(1));
                expect(document.activeElement).toBe(
                    screen.getByRole("region", { name: "棋譜一覧" }),
                );
                expect(status.textContent).toBe("新着の棋譜を読み込んでいます。");
                pending[0]?.({ games: [game("recent-1")], nextCursor: "cursor-2" });
                await waitFor(() =>
                    expect(status.textContent).toBe("新着の棋譜を 1 件表示しました。"),
                );
                expect(document.activeElement).toBe(
                    screen.getByRole("region", { name: "棋譜一覧" }),
                );

                fireEvent.click(screen.getByRole("button", { name: "もっと見る" }));
                await waitFor(() => expect(fetchRshogiGameList).toHaveBeenCalledTimes(2));
                expect(status.textContent).toBe("");
                pending[1]?.({ games: [game("recent-2")], nextCursor: undefined });
                await waitFor(() => expect(gameIds()).toEqual(["recent-1", "recent-2"]));
                expect(status.textContent).toBe("");
            },
        );

        it("新着一覧の取得に失敗した後に最後の条件を外すと、再取得が成功してから件数を読み上げる", async () => {
            let finishRecent: ((page: unknown) => void) | undefined;
            fetchRshogiGameList
                .mockRejectedValueOnce(new Error("list API down"))
                .mockImplementationOnce(
                    () =>
                        new Promise((resolve) => {
                            finishRecent = resolve;
                        }),
                );
            fetchRshogiGameSearch.mockResolvedValue({
                games: [],
                page: 1,
                pageSize: 20,
                hasNext: false,
                totalCount: 0,
            });
            render(<Harness />);
            const status = screen.getByRole("status");
            expect((await screen.findByRole("alert")).textContent).toContain(
                "棋譜一覧の取得に失敗しました",
            );

            fireEvent.change(screen.getByLabelText("対局者名"), { target: { value: "RAMU" } });
            submitForm();
            await waitFor(() => expect(status.textContent).toBe("検索結果は 0 件です。"));

            // 途中で一瞬だけ入った文も読み上げられるので、変化をすべて記録する。
            const announced: string[] = [];
            const observer = new MutationObserver((records) => {
                for (const record of records) {
                    if (record.type === "characterData") announced.push(record.oldValue ?? "");
                    for (const node of record.removedNodes) announced.push(node.textContent ?? "");
                }
            });
            observer.observe(status, {
                childList: true,
                characterData: true,
                characterDataOldValue: true,
                subtree: true,
            });
            fireEvent.click(screen.getByRole("button", { name: "対局者名: RAMU を外す" }));
            await waitFor(() => expect(fetchRshogiGameList).toHaveBeenCalledTimes(2));
            expect(status.textContent).toBe("新着の棋譜を読み込んでいます。");
            finishRecent?.({ games: [game("recent-1")], nextCursor: undefined });
            await waitFor(() => expect(status.textContent).toBe("新着の棋譜を 1 件表示しました。"));
            observer.disconnect();
            // 記録は書き換わる前の文なので、最初の検索結果の文から始まる。
            expect([...announced, status.textContent].filter((text) => text !== "")).toEqual([
                "検索結果は 0 件です。",
                "新着の棋譜を読み込んでいます。",
                "新着の棋譜を 1 件表示しました。",
            ]);
        });

        it("再検索に失敗した後にもう一度検索すると、読み込み中を経て今回の件数を読み上げる", async () => {
            let finishSearch: ((page: unknown) => void) | undefined;
            fetchRshogiGameSearch
                .mockResolvedValueOnce({
                    games: [],
                    page: 1,
                    pageSize: 20,
                    hasNext: false,
                    totalCount: 0,
                })
                .mockRejectedValueOnce(new Error("search API down"))
                .mockImplementationOnce(
                    () =>
                        new Promise((resolve) => {
                            finishSearch = resolve;
                        }),
                );
            render(<Harness initial={{ name: "RAMU" }} />);
            const status = screen.getByRole("status");
            await screen.findByText("この条件に合う棋譜はありません。");

            submitForm();
            expect(status.textContent).toBe("検索しています。");
            await screen.findByRole("alert");
            expect(status.textContent).toBe("");

            submitForm();
            await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(3));
            expect(status.textContent).toBe("検索しています。");
            finishSearch?.({ games: [], page: 1, pageSize: 20, hasNext: false, totalCount: 0 });
            await waitFor(() => expect(status.textContent).toBe("検索結果は 0 件です。"));
        });

        it("検索の応答を待つあいだに戻る・進むと、中断した操作の結果を読み上げない", async () => {
            const pending: ((page: unknown) => void)[] = [];
            fetchRshogiGameSearch.mockImplementation(
                () =>
                    new Promise((resolve) => {
                        pending.push(resolve);
                    }),
            );
            const navigate = vi.fn();
            const view = (search: RshogiGameBrowserSearch) => (
                <RshogiCsaGameBrowser
                    apiBaseUrl="https://example.test/rshogi"
                    search={search}
                    onSearchChange={navigate}
                    onSelectGame={onSelectGame}
                    onSelectLiveGame={onSelectLiveGame}
                />
            );
            const { rerender } = render(view({}));
            const status = screen.getByRole("status");
            await screen.findByText("もっと見る");

            fireEvent.change(screen.getByLabelText("対局者名"), { target: { value: "RAMU" } });
            submitForm();
            expect(navigate).toHaveBeenLastCalledWith({ name: "RAMU" }, { keepScroll: true });
            rerender(view({ name: "RAMU" }));
            await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(1));
            expect(status.textContent).toBe("検索しています。");

            // ブラウザーの「戻る」
            rerender(view({}));
            expect(status.textContent).toBe("");
            // 「進む」で同じ条件に戻ると、取得はし直すが利用者の操作ではないので読み上げない。
            rerender(view({ name: "RAMU" }));
            await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(2));
            await act(async () => {
                for (const resolve of pending) {
                    resolve({ games: [], page: 1, pageSize: 20, hasNext: false, totalCount: 0 });
                }
            });
            await screen.findByText("この条件に合う棋譜はありません。");
            expect(status.textContent).toBe("");
        });

        it("最後の条件を外すと条件の無い一覧に戻る", async () => {
            fetchRshogiGameSearch.mockResolvedValue({
                games: [],
                page: 2,
                pageSize: 20,
                hasNext: false,
                totalCount: 0,
            });
            render(<Harness initial={{ name: "RAMU", page: 2 }} />);

            fireEvent.click(await screen.findByRole("button", { name: "対局者名: RAMU を外す" }));
            expect(onSearchChange).toHaveBeenLastCalledWith({}, { keepScroll: true });
        });

        it("イベントの欄は正式名称を使い、無ければタグをそのまま出す", async () => {
            fetchRshogiGameSearch.mockResolvedValue({
                games: [],
                page: 1,
                pageSize: 20,
                hasNext: false,
                totalCount: 0,
            });
            fetchRshogiGameEvents.mockResolvedValue([
                { event: "大会（3局）", source: "upload", games: 5 },
                { event: "WCSC36", source: "upload", games: 1, meta: { title: "第36回大会" } },
            ]);
            const first = render(<Harness initial={{ event: "大会（3局）" }} />);
            expect(
                await screen.findByRole("button", { name: "イベント: 大会（3局） を外す" }),
            ).toBeTruthy();
            first.unmount();

            render(<Harness initial={{ event: "WCSC36" }} />);
            expect(
                await screen.findByRole("button", { name: "イベント: 第36回大会 を外す" }),
            ).toBeTruthy();
        });

        it("検索に失敗したら 0 件の文を出さず、外せる条件は残す", async () => {
            fetchRshogiGameSearch.mockRejectedValue(new Error("search API down"));
            render(<Harness initial={{ name: "RAMU" }} />);

            await screen.findByRole("alert");
            expect(screen.queryByText("この条件に合う棋譜はありません。")).toBeNull();
            expect(screen.queryByText("棋譜がまだありません。")).toBeNull();
            expect(screen.getByRole("button", { name: "対局者名: RAMU を外す" })).toBeTruthy();
        });

        it("0 件の後に同じ条件の再検索が失敗したら、前の 0 件の文を戻さない", async () => {
            fetchRshogiGameSearch
                .mockResolvedValueOnce(noGames)
                .mockRejectedValueOnce(new Error("search API down"));
            render(<Harness initial={{ name: "RAMU" }} />);
            await screen.findByText("この条件に合う棋譜はありません。");

            submitForm();

            await screen.findByRole("alert");
            expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(2);
            expect(screen.queryByText("この条件に合う棋譜はありません。")).toBeNull();
        });

        it("すべて外すは条件が無ければ押せない形で残る", async () => {
            render(<Harness />);
            await screen.findByText("もっと見る");
            const clear = screen.getByRole<HTMLButtonElement>("button", { name: "すべて外す" });
            expect(clear.disabled).toBe(true);
            fireEvent.change(screen.getByLabelText("対局者名"), { target: { value: "RAMU" } });
            expect(clear.disabled).toBe(false);
        });

        it("すべて外すで検索条件とページ送りを消し、新着順の一覧へ戻る", async () => {
            render(<Harness />);
            await screen.findByText("もっと見る");
            fireEvent.change(screen.getByLabelText("対局者名"), { target: { value: "RAMU" } });
            submitForm();
            await screen.findByText("23件中 1-20件");

            fireEvent.click(screen.getByRole("button", { name: "すべて外す" }));

            expect(onSearchChange).toHaveBeenLastCalledWith({}, { keepScroll: true });
            await waitFor(() =>
                expect((screen.getByLabelText("対局者名") as HTMLInputElement).value).toBe(""),
            );
            expect(screen.queryByText("23件中 1-20件")).toBeNull();
            expect(screen.getByText("もっと見る")).toBeTruthy();
            expect(gameIds()).toEqual(["recent-1"]);
        });

        it("復帰した一覧の追加取得中に検索を開いて閉じても同じカーソルで再試行できる", async () => {
            const props = {
                initialRecentGames: { games: [game("restored")], nextCursor: "cursor-3" },
                onSearchChange,
                onSelectGame,
            };
            let finishPending: (value: unknown) => void = () => {};
            const pending = new Promise<unknown>((resolve) => {
                finishPending = resolve;
            });
            fetchRshogiGameList
                .mockReturnValueOnce(pending)
                .mockResolvedValueOnce({ games: [game("more")] });
            const view = render(<RshogiCsaGameBrowser {...props} search={{}} />);
            fireEvent.click(await screen.findByText("もっと見る"));
            const signal: AbortSignal = fetchRshogiGameList.mock.calls[0][0].signal;
            view.rerender(<RshogiCsaGameBrowser {...props} search={{ name: "RAMU" }} />);
            expect(signal.aborted).toBe(true);
            await act(async () => finishPending({ games: [game("stale")] }));
            view.rerender(<RshogiCsaGameBrowser {...props} search={{}} />);
            fireEvent.click(await screen.findByText("もっと見る"));
            await waitFor(() => expect(gameIds()).toEqual(["restored", "more"]));
            expect(fetchRshogiGameList.mock.calls.map(([options]) => options.cursor)).toEqual([
                "cursor-3",
                "cursor-3",
            ]);
        });

        it("続きの読み込みに失敗したら、行を残したまま同じ場所の再試行で同じ続きを読む", async () => {
            render(<Harness />);
            fetchRshogiGameList.mockRejectedValueOnce(new Error("more API down"));
            fireEvent.click(await screen.findByText("もっと見る"));

            expect((await screen.findByRole("alert")).textContent).toBe(
                "続きを読み込めませんでした",
            );
            expect(gameIds()).toEqual(["recent-1"]);
            fetchRshogiGameList.mockResolvedValueOnce({ games: [game("recent-2")] });
            fireEvent.click(screen.getByRole("button", { name: "再試行" }));
            await waitFor(() => expect(gameIds()).toEqual(["recent-1", "recent-2"]));
            expect(fetchRshogiGameList.mock.calls.map(([options]) => options.cursor)).toEqual([
                undefined,
                "cursor-2",
                "cursor-2",
            ]);
            expect(screen.getByText("2件を表示中")).toBeTruthy();
            expect(
                screen.getByRole("button", { name: "もっと見る" }).getAttribute("aria-disabled"),
            ).toBe("true");
        });

        it("もっと見るで次のカーソルを取得して末尾に足す", async () => {
            render(<Harness />);
            expect(screen.getByRole("region", { name: "棋譜一覧" })).toBeTruthy();
            fireEvent.click(await screen.findByText("もっと見る"));

            await waitFor(() =>
                expect(fetchRshogiGameList).toHaveBeenLastCalledWith(
                    expect.objectContaining({ cursor: "cursor-2" }),
                ),
            );
        });
    });
});

describe("normalizeRshogiGameBrowserSearch", () => {
    it("条件がなければページを省く", () => {
        expect(normalizeRshogiGameBrowserSearch({ page: "3" })).toEqual({});
    });
    it("有効な条件だけを残す", () => {
        expect(
            normalizeRshogiGameBrowserSearch({
                venue: "floodgate",
                event: " WCSC36 ",
                name: "RAMU",
                result: "resignation",
                from: "2026-10-01",
                to: "2026-10-09",
                page: 3,
                unknown: "x",
            }),
        ).toEqual({
            venue: "floodgate",
            event: "WCSC36",
            name: "RAMU",
            result: "resignation",
            from: "2026-10-01",
            to: "2026-10-09",
            page: 3,
        });
    });

    it("不正な値は無視する", () => {
        expect(
            normalizeRshogiGameBrowserSearch({
                venue: "wdoor",
                event: "",
                name: { nested: true },
                result: "WIN_BLACK",
                from: "2026/10/01",
                to: "2026-13-40",
            }),
        ).toEqual({});
        expect(normalizeRshogiGameBrowserSearch({ event: "x".repeat(201) })).toEqual({});
        expect(normalizeRshogiGameBrowserSearch({})).toEqual({});
    });

    it.each([
        ["2 月 31 日", { from: "2026-02-31" }, {}],
        ["うるう年でない 2 月 29 日", { to: "2026-02-29" }, {}],
        ["うるう年の 2 月 29 日", { to: "2028-02-29" }, { to: "2028-02-29" }],
        ["4 月 31 日と正しい日付", { from: "2026-04-31", to: "2026-05-05" }, { to: "2026-05-05" }],
        ["逆の範囲", { from: "2026-10-05", to: "2026-10-01" }, {}],
        [
            "同じ日",
            { from: "2026-10-05", to: "2026-10-05" },
            { from: "2026-10-05", to: "2026-10-05" },
        ],
    ])("検索に使える日付だけを残す: %s", (_label, dates, expected) => {
        expect(normalizeRshogiGameBrowserSearch({ name: "RAMU", ...dates })).toEqual({
            name: "RAMU",
            ...expected,
        });
    });

    it.each([0, -1, 1, "0", "-2", "abc", "2.5", "2e2", "", 1.5])(
        "不正または先頭ページ %s は省く",
        (page) => {
            expect(normalizeRshogiGameBrowserSearch({ name: "RAMU", page })).toEqual({
                name: "RAMU",
            });
        },
    );

    it("文字列のページを数値に直す", () => {
        expect(normalizeRshogiGameBrowserSearch({ name: "RAMU", page: "2" })).toEqual({
            name: "RAMU",
            page: 2,
        });
    });

    it("数値として届いたイベント名・名前は文字列に直す", () => {
        expect(normalizeRshogiGameBrowserSearch({ event: 2026, name: 7 })).toEqual({
            event: "2026",
            name: "7",
        });
    });
});
