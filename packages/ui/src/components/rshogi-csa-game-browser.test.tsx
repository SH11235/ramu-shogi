import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ReactElement, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

const gameIds = (): string[] =>
    within(screen.getByRole("list", { name: "棋譜一覧" }))
        .getAllByRole("listitem")
        .map((item) => item.getAttribute("data-game-id") ?? "");

describe("RshogiCsaGameBrowser", () => {
    afterEach(() => vi.unstubAllGlobals());

    beforeEach(() => {
        vi.clearAllMocks();
        Element.prototype.scrollIntoView = vi.fn();
        fetchRshogiGameList.mockResolvedValue({
            games: [game("recent-1", { source: "kifu" })],
            nextCursor: "cursor-2",
        });
        fetchRshogiGameSearch.mockResolvedValue({
            games: [game("search-1", { source: "wdoor", event: "floodgate-300-10F" })],
            page: 1,
            pageSize: 20,
            hasNext: true,
            totalCount: 21,
        });
        fetchRshogiGameEvents.mockResolvedValue([
            { event: "WCSC36", source: "upload", games: 120 },
            { event: "floodgate-300-10F", source: "wdoor", games: 40 },
            { event: "floodgate-300-10F", source: "upload", games: 2 },
        ]);
        fetchRshogiLiveGameList.mockResolvedValue({ liveGames: [] });
    });

    describe("進行中の対局と終局済み一覧の統合", () => {
        it("進行中の対局を終局済み一覧の上に出し、それぞれ別の遷移先へ渡す", async () => {
            fetchRshogiLiveGameList.mockResolvedValue({
                liveGames: [game("live-1", { source: "kifu" })],
            });

            render(<Harness />);

            const liveHeading = await screen.findByRole("heading", { name: "進行中の対局" });
            const finishedHeading = screen.getByRole("heading", { name: "終局済みの棋譜" });
            expect(
                liveHeading.compareDocumentPosition(finishedHeading) &
                    Node.DOCUMENT_POSITION_FOLLOWING,
            ).toBeTruthy();

            const liveRow = screen.getByRole("button", { name: /☗ live-1-sente vs ☖ live-1-gote/ });
            fireEvent.click(liveRow);
            expect(onSelectLiveGame).toHaveBeenCalledWith("live-1");
            expect(onSelectGame).not.toHaveBeenCalled();

            const row = await screen.findByRole("button", {
                name: /recent-1-sente vs.*recent-1-gote/,
            });
            if (row) fireEvent.click(row);
            expect(onSelectGame).toHaveBeenCalledWith("recent-1");
        });

        it("進行中の対局が 0 件ならセクションを出さず、終局済み一覧はそのまま出す", async () => {
            render(<Harness />);

            await screen.findByRole("button", { name: /recent-1-sente vs.*recent-1-gote/ });
            expect(screen.queryByRole("heading", { name: "進行中の対局" })).toBeNull();
            expect(screen.getByRole("heading", { name: "終局済みの棋譜" })).toBeTruthy();
        });

        it("進行中一覧の取得に失敗しても終局済み一覧は表示し、エラーも出さない", async () => {
            fetchRshogiLiveGameList.mockRejectedValue(new Error("live API down"));

            render(<Harness />);

            await screen.findByRole("button", { name: /recent-1-sente vs.*recent-1-gote/ });
            expect(screen.queryByRole("heading", { name: "進行中の対局" })).toBeNull();
            expect(screen.queryByText("live API down")).toBeNull();
            expect(screen.queryByRole("alert")).toBeNull();
        });
    });

    describe("対局場所フィルタ", () => {
        it("検索条件が空の間だけ検索ボタンに条件の入れ方を結び付ける", async () => {
            render(<Harness />);
            await screen.findByText("もっと読み込む");

            const description = "条件を 1 つ入れると検索できます";
            const search = screen.getByRole<HTMLButtonElement>("button", {
                name: "検索",
                description,
            });
            expect(search.disabled).toBe(true);
            fireEvent.change(screen.getByRole("textbox", { name: "名前" }), {
                target: { value: "先手" },
            });
            expect(search.disabled).toBe(false);
            expect(search.hasAttribute("aria-describedby")).toBe(false);
            expect(screen.getByText(description).classList.contains("invisible")).toBe(true);
        });

        it("選択肢は「すべて / rshogi サーバー / Floodgate / その他」", async () => {
            render(<Harness />);
            await screen.findByText("もっと読み込む");

            const select = screen.getByLabelText("対局場所") as HTMLSelectElement;
            expect([...select.options].map((option) => option.textContent)).toEqual([
                "対局場所: すべて",
                "対局場所: rshogi サーバー",
                "対局場所: Floodgate",
                "対局場所: その他",
            ]);
        });

        it.each([
            ["rshogi", ["kifu", "floodgate"]],
            ["floodgate", ["wdoor"]],
            ["other", ["upload"]],
        ])("対局場所 %s を選ぶと検索 API に source=%j を渡す", async (venue, sources) => {
            render(<Harness />);
            await screen.findByText("もっと読み込む");

            fireEvent.change(screen.getByLabelText("対局場所"), { target: { value: venue } });
            fireEvent.click(screen.getByRole("button", { name: "検索" }));

            await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(1));
            expect(fetchRshogiGameSearch).toHaveBeenCalledWith(
                expect.objectContaining({ source: sources, page: 1, pageSize: 20 }),
            );
            expect(onSearchChange).toHaveBeenCalledWith({ venue });
        });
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

        it("イベントを選んで検索すると event を完全一致で渡す", async () => {
            render(<Harness />);
            await screen.findByText("WCSC36（120局）");

            fireEvent.change(screen.getByLabelText("イベント"), { target: { value: "WCSC36" } });
            fireEvent.click(screen.getByRole("button", { name: "検索" }));

            await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(1));
            expect(fetchRshogiGameSearch).toHaveBeenCalledWith(
                expect.objectContaining({ event: "WCSC36", source: undefined }),
            );
            expect(onSearchChange).toHaveBeenCalledWith({ event: "WCSC36" });
        });

        it.each([true, false])(
            "API にない大会を表示中の棋譜から補い、詳細条件で検索できる（API 失敗: %s）",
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
                fireEvent.click(screen.getByRole("button", { name: /詳細条件/ }));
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
                fireEvent.click(screen.getByRole("button", { name: "検索" }));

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

        it("イベント一覧の取得に失敗しても一覧と検索は使える", async () => {
            fetchRshogiGameEvents.mockRejectedValue(new Error("events API down"));

            render(<Harness initial={{ event: "WCSC36" }} />);

            await screen.findByText("1-20件目");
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
        const metaLine = () => screen.queryByTestId("rshogi-event-meta-line");

        it("イベントで絞り込んでいるとき、一覧の上に正式名称（主催）・公式ページ・棋譜の出典を 1 行で出す", async () => {
            fetchRshogiGameEvents.mockResolvedValue(eventsWithMeta);

            render(<Harness initial={{ event: "WCSC36" }} />);

            await screen.findByText("1-20件目");
            const line = await screen.findByTestId("rshogi-event-meta-line");
            expect(line.textContent).toBe(
                "第36回世界コンピュータ将棋選手権（コンピュータ将棋協会）・大会の公式ページ ↗（新しいタブで開く）・棋譜の出典 ↗（新しいタブで開く）",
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
            // 一覧の上に置く
            const list = screen.getByRole("list", { name: "棋譜一覧" });
            expect(
                line.compareDocumentPosition(list) & Node.DOCUMENT_POSITION_FOLLOWING,
            ).toBeTruthy();
            // 利用条件のメモは出さない
            expect(screen.queryByText(/大会名を明記/)).toBeNull();
        });

        it("イベント情報の行は見出し扱いで、背景や枠の付いたカードにしない", async () => {
            fetchRshogiGameEvents.mockResolvedValue(eventsWithMeta);

            render(<Harness initial={{ event: "WCSC36" }} />);

            const line = await screen.findByTestId("rshogi-event-meta-line");
            expect(line.className).not.toMatch(/(^|\s)(bg-|border|rounded|shadow)/);
        });

        it("イベントで絞り込んでいないとき・メタの無いイベントで絞り込んだときは、行を出さない", async () => {
            fetchRshogiGameEvents.mockResolvedValue(eventsWithMeta);

            const first = render(<Harness />);
            await screen.findByRole("button", { name: /recent-1-sente vs.*recent-1-gote/ });
            await waitFor(() => expect(fetchRshogiGameEvents).toHaveBeenCalled());
            expect(metaLine()).toBeNull();
            first.unmount();

            render(<Harness initial={{ event: "floodgate-300-10F" }} />);
            await screen.findByText("1-20件目");
            await screen.findByRole("option", { name: /第36回世界コンピュータ将棋選手権/ });
            expect(metaLine()).toBeNull();
        });

        it("メタに対応していない古いサーバーでは、これまでと同じ表示になる", async () => {
            render(<Harness initial={{ event: "WCSC36" }} />);

            await screen.findByText("1-20件目");
            await screen.findByRole("option", { name: "WCSC36（120局）" });
            expect(metaLine()).toBeNull();
            expect(screen.queryByRole("link")).toBeNull();
        });

        it("イベント一覧の取得に失敗したときは、行を出さず、一覧はそのまま使える", async () => {
            fetchRshogiGameEvents.mockRejectedValue(new Error("events API down"));

            render(<Harness initial={{ event: "WCSC36" }} />);

            await screen.findByText("1-20件目");
            expect(metaLine()).toBeNull();
            expect(screen.queryByRole("alert")).toBeNull();
        });

        it("詳細条件のイベントの選択肢は正式名称をラベルにし、値はタグのままにする", async () => {
            fetchRshogiGameEvents.mockResolvedValue(eventsWithMeta);

            render(<Harness initial={{ event: "WCSC36" }} />);

            const option = (await screen.findByRole("option", {
                name: "第36回世界コンピュータ将棋選手権（120局）",
            })) as HTMLOptionElement;
            expect(option.value).toBe("WCSC36");
            // メタの無いイベントはタグのまま
            const plain = screen.getByRole("option", {
                name: "Floodgate 5分 + 1手10秒加算（42局）",
            }) as HTMLOptionElement;
            expect(plain.value).toBe("floodgate-300-10F");
        });

        it("カードのイベントタグは短いタグのままにする", async () => {
            fetchRshogiGameEvents.mockResolvedValue(eventsWithMeta);
            fetchRshogiGameSearch.mockResolvedValue({
                games: [game("search-1", { source: "upload", event: "WCSC36" })],
                page: 1,
                pageSize: 20,
                hasNext: false,
                totalCount: 1,
            });

            render(<Harness initial={{ event: "WCSC36" }} />);

            await screen.findByTestId("rshogi-event-meta-line");
            const list = screen.getByRole("list", { name: "棋譜一覧" });
            expect(
                within(list).getByRole("button", { name: "イベント「WCSC36」で絞り込む" })
                    .textContent,
            ).toBe("WCSC36");
            expect(within(list).queryByText(/第36回/)).toBeNull();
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
            await screen.findByText("1-20件目");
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
            fireEvent.click(screen.getByRole("button", { name: "検索" }));
            await screen.findByText("1-20件目");
            expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(3);
        });

        it("最初から条件があれば検索結果を出し、フォームにも反映する", async () => {
            render(<Harness initial={{ venue: "floodgate", event: "floodgate-300-10F" }} />);

            await screen.findByText("1-20件目");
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
            expect(screen.queryByText("もっと読み込む")).toBeNull();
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

    describe("終了日の範囲が逆のとき", () => {
        const fillReversedRange = () => {
            fireEvent.change(screen.getByLabelText("終局した日（この日から）"), {
                target: { value: "2026-10-05" },
            });
            fireEvent.change(screen.getByLabelText("終局した日（この日まで）"), {
                target: { value: "2026-10-01" },
            });
        };
        const detailToggle = () => screen.getByRole("button", { name: /詳細条件/ });
        const detailPanel = () => document.getElementById("rshogi-search-detail") as HTMLElement;

        it("詳細条件を畳んだまま検索を押すと、検索せずに詳細条件を開いて理由を出す", async () => {
            render(<Harness />);
            await screen.findByText("もっと読み込む");

            fireEvent.click(detailToggle());
            fillReversedRange();
            fireEvent.click(detailToggle());
            expect(detailPanel().hidden).toBe(true);
            expect(screen.queryByText("「この日から」が「この日まで」より後です。")).toBeNull();

            fireEvent.click(screen.getByRole("button", { name: "検索" }));

            expect(detailPanel().hidden).toBe(false);
            expect(detailToggle().getAttribute("aria-expanded")).toBe("true");
            const alert = within(detailPanel()).getByRole("alert");
            expect(alert.textContent).toBe("「この日から」が「この日まで」より後です。");
            const to = screen.getByLabelText("終局した日（この日まで）");
            expect(to.getAttribute("aria-invalid")).toBe("true");
            expect(to.getAttribute("aria-describedby")).toBe(alert.id);
            expect(onSearchChange).not.toHaveBeenCalled();
            expect(fetchRshogiGameSearch).not.toHaveBeenCalled();
        });

        it("ブラウザの標準の入力検証には任せない（非表示の欄で黙って止まらないように）", async () => {
            render(<Harness />);
            await screen.findByText("もっと読み込む");

            expect(screen.getByRole("form", { name: "棋譜検索" }).hasAttribute("novalidate")).toBe(
                true,
            );
        });

        it("範囲を直すとメッセージが消え、検索できる", async () => {
            render(<Harness />);
            await screen.findByText("もっと読み込む");
            fireEvent.click(detailToggle());
            fillReversedRange();
            fireEvent.click(screen.getByRole("button", { name: "検索" }));
            expect(screen.getByText("「この日から」が「この日まで」より後です。")).toBeTruthy();

            fireEvent.change(screen.getByLabelText("終局した日（この日まで）"), {
                target: { value: "2026-10-06" },
            });
            expect(screen.queryByText("「この日から」が「この日まで」より後です。")).toBeNull();

            fireEvent.click(screen.getByRole("button", { name: "検索" }));
            expect(onSearchChange).toHaveBeenCalledWith(
                expect.objectContaining({ from: "2026-10-05", to: "2026-10-06" }),
            );
        });
    });

    describe("新着順の一覧と検索の切り分け", () => {
        it("検索条件つきで開いたときは新着順の一覧を取得しない", async () => {
            render(<Harness initial={{ event: "WCSC36" }} />);

            await screen.findByText("1-20件目");
            expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(1);
            expect(fetchRshogiGameList).not.toHaveBeenCalled();
        });

        it("検索をやめたときに、未取得なら新着順の一覧を取得する", async () => {
            render(<Harness initial={{ event: "WCSC36" }} />);
            await screen.findByText("1-20件目");

            fireEvent.click(screen.getByRole("button", { name: "クリア" }));

            await waitFor(() => expect(fetchRshogiGameList).toHaveBeenCalledTimes(1));
            await waitFor(() => expect(gameIds()).toEqual(["recent-1"]));
            expect(screen.getByText("もっと読み込む")).toBeTruthy();
        });

        it("取得済みの新着順の一覧は、検索から戻っても取り直さない", async () => {
            render(<Harness />);
            await screen.findByText("もっと読み込む");

            fireEvent.change(screen.getByLabelText("名前"), { target: { value: "RAMU" } });
            fireEvent.click(screen.getByRole("button", { name: "検索" }));
            await screen.findByText("1-20件目");
            fireEvent.click(screen.getByRole("button", { name: "クリア" }));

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
            fireEvent.change(screen.getByLabelText("名前"), { target: { value: "RAMU" } });
            fireEvent.click(screen.getByRole("button", { name: "検索" }));
            await screen.findByText("1-20件目");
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

            fireEvent.change(screen.getByLabelText("名前"), { target: { value: "RAMU" } });
            fireEvent.click(screen.getByRole("button", { name: "検索" }));
            await screen.findByText("1-20件目");

            await act(async () => {
                resolveRecent({ games: [game("late-recent")], nextCursor: "cursor-9" });
                await Promise.resolve();
            });

            expect(gameIds()).toEqual(["search-1"]);
            expect(screen.queryByText("もっと読み込む")).toBeNull();
        });

        it("検索のエラーを、検索をやめた後の新着順の一覧に持ち越さない", async () => {
            fetchRshogiGameSearch.mockRejectedValueOnce(new Error("検索に失敗"));
            render(<Harness />);
            await screen.findByText("もっと読み込む");

            fireEvent.change(screen.getByLabelText("名前"), { target: { value: "RAMU" } });
            fireEvent.click(screen.getByRole("button", { name: "検索" }));
            expect((await screen.findByRole("alert")).textContent).toBe("検索に失敗");

            fireEvent.click(screen.getByRole("button", { name: "クリア" }));

            await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
            expect(gameIds()).toEqual(["recent-1"]);
        });
    });

    describe("検索とページ送り", () => {
        it("条件入力と検索実行で検索結果とページ番号方式へ切り替える", async () => {
            render(<Harness />);
            await screen.findByText("もっと読み込む");

            fireEvent.change(screen.getByLabelText("名前"), { target: { value: "RAMU" } });
            fireEvent.click(screen.getByRole("button", { name: "検索" }));

            await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(1));
            expect(fetchRshogiGameSearch).toHaveBeenCalledWith(
                expect.objectContaining({
                    baseUrl: "https://example.test/rshogi",
                    name: "RAMU",
                    page: 1,
                    pageSize: 20,
                }),
            );
            expect(await screen.findByText("1-20件目")).toBeTruthy();
            expect(gameIds()).toEqual(["search-1"]);
            expect(screen.queryByText("もっと読み込む")).toBeNull();
        });

        it("検索リクエストが失敗した場合にエラーを表示する", async () => {
            fetchRshogiGameSearch.mockRejectedValueOnce(new Error("ネットワークエラー"));

            render(<Harness />);
            await screen.findByText("もっと読み込む");

            fireEvent.change(screen.getByLabelText("名前"), { target: { value: "RAMU" } });
            fireEvent.click(screen.getByRole("button", { name: "検索" }));

            expect((await screen.findByRole("alert")).textContent).toBe("ネットワークエラー");
        });

        it("入力中の条件と実行済み条件を分離して次ページと前ページを取得する", async () => {
            fetchRshogiGameSearch
                .mockResolvedValueOnce({
                    games: [game("search-1")],
                    page: 1,
                    pageSize: 20,
                    hasNext: true,
                    totalCount: 21,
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
                    totalCount: 21,
                });

            render(<Harness />);
            await screen.findByText("もっと読み込む");

            fireEvent.change(screen.getByLabelText("名前"), { target: { value: "RAMU" } });
            fireEvent.click(screen.getByRole("button", { name: "検索" }));
            await screen.findByText("1-20件目");

            fireEvent.change(screen.getByLabelText("名前"), { target: { value: "OTHER" } });
            fireEvent.click(screen.getByRole("button", { name: "次へ" }));

            await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(2));
            expect(fetchRshogiGameSearch).toHaveBeenNthCalledWith(
                2,
                expect.objectContaining({ name: "RAMU", page: 2, pageSize: 20 }),
            );
            expect(await screen.findByText("21-23件目")).toBeTruthy();
            expect(gameIds()).toEqual(["search-2"]);
            expect(onSearchChange).toHaveBeenLastCalledWith({ name: "RAMU", page: 2 });
            await waitFor(() => {
                expect(document.activeElement).toBe(
                    screen.getByRole("group", { name: "検索結果" }),
                );
                expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({
                    behavior: "smooth",
                    block: "start",
                });
            });

            fireEvent.click(screen.getByRole("button", { name: "前へ" }));

            await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(3));
            expect(fetchRshogiGameSearch).toHaveBeenNthCalledWith(
                3,
                expect.objectContaining({ name: "RAMU", page: 1, pageSize: 20 }),
            );
            expect(await screen.findByText("1-20件目")).toBeTruthy();
            expect(gameIds()).toEqual(["search-1-returned"]);
            expect(onSearchChange).toHaveBeenLastCalledWith({ name: "RAMU" });
            expect((screen.getByLabelText("名前") as HTMLInputElement).value).toBe("OTHER");
        });

        it("続きがあるときは先頭の件数を読み上げ、総件数を出さない", async () => {
            fetchRshogiGameSearch.mockResolvedValueOnce({
                games: Array.from({ length: 20 }, (_, index) => game(`found-${index}`)),
                page: 1,
                pageSize: 20,
                hasNext: true,
                totalCount: 21,
            });
            render(<Harness />);
            await screen.findByText("もっと読み込む");
            fireEvent.change(screen.getByLabelText("名前"), { target: { value: "RAMU" } });
            fireEvent.click(screen.getByRole("button", { name: "検索" }));

            await screen.findByText("1-20件目");
            expect(screen.getByRole("status").textContent).toBe(
                "検索結果の先頭 20 件を表示しました。続きがあります。",
            );
            expect(document.body.textContent).not.toContain("21");
            expect(screen.getByRole("button", { name: "次へ" })).toHaveProperty("disabled", false);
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
                totalCount: page < lastPage ? page * 20 + 1 : 47,
            }));
            const isDisabled = (name: string) =>
                (screen.getByRole("button", { name }) as HTMLButtonElement).disabled;
            render(<Harness />);
            await screen.findByText("もっと読み込む");
            fireEvent.change(screen.getByLabelText("名前"), { target: { value: "RAMU" } });
            fireEvent.click(screen.getByRole("button", { name: "検索" }));

            await screen.findByText("1-20件目");
            const status = screen.getByRole("status");
            expect(status.textContent).toContain("続きがあります。");
            expect([isDisabled("前へ"), isDisabled("次へ")]).toEqual([true, false]);

            fireEvent.click(screen.getByRole("button", { name: "次へ" }));
            await screen.findByText("21-40件目");
            await waitFor(() =>
                expect([isDisabled("前へ"), isDisabled("次へ")]).toEqual([false, false]),
            );
            expect(status.textContent).toBe("");

            fireEvent.click(screen.getByRole("button", { name: "次へ" }));
            await screen.findByText("41-47件目");
            await waitFor(() =>
                expect([isDisabled("前へ"), isDisabled("次へ")]).toEqual([false, true]),
            );
            expect(status.textContent).toBe("");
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
            await screen.findByText("21-23件目");
            await act(async () => {
                await fetchRshogiGameSearch.mock.results.at(-1)?.value;
            });
            expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
            expect(document.activeElement).not.toBe(
                screen.getByRole("group", { name: "検索結果" }),
            );
            fireEvent.change(screen.getByLabelText("名前"), { target: { value: "OTHER" } });
            fireEvent.click(screen.getByRole("button", { name: "検索" }));
            expect(onSearchChange).toHaveBeenLastCalledWith({ name: "OTHER" });
            await waitFor(() =>
                expect(fetchRshogiGameSearch).toHaveBeenLastCalledWith(
                    expect.objectContaining({ name: "OTHER", page: 1 }),
                ),
            );
        });

        it("ページ取得に失敗しても前の結果から再試行できる", async () => {
            fetchRshogiGameSearch
                .mockResolvedValueOnce({
                    games: [game("one")],
                    page: 1,
                    pageSize: 20,
                    hasNext: true,
                    totalCount: 21,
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
            await screen.findByText("1-20件目");
            fireEvent.click(screen.getByRole("button", { name: "次へ" }));
            await screen.findByRole("alert");
            await waitFor(() =>
                expect(onSearchChange).toHaveBeenLastCalledWith(
                    { name: "RAMU" },
                    { replace: true },
                ),
            );
            expect(gameIds()).toEqual(["one"]);
            fireEvent.click(screen.getByRole("button", { name: "次へ" }));
            await screen.findByText("21-23件目");
            expect(gameIds()).toEqual(["two"]);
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
            await screen.findByText("21-23件目");
            expect(onSearchChange).toHaveBeenLastCalledWith(
                { name: "RAMU", page: 2 },
                { replace: true },
            );
            expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(2);
            await act(async () => {
                await fetchRshogiGameSearch.mock.results.at(-1)?.value;
            });
            expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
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
            await screen.findByText("21-23件目");
            await waitFor(() =>
                expect(onSearchChange).toHaveBeenLastCalledWith(
                    { name: "RAMU", page: 2 },
                    { replace: true },
                ),
            );
            await act(async () => {
                await fetchRshogiGameSearch.mock.results.at(-1)?.value;
            });
            expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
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
                    { replace: true },
                ),
            );
            expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(1);

            fireEvent.click(screen.getByRole("button", { name: "検索" }));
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
                    totalCount: 21,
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
            await screen.findByText("1-20件目");
            fireEvent.click(screen.getByRole("button", { name: "次へ" }));
            await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(3));
            expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
            expect(document.activeElement).not.toBe(
                screen.getByRole("group", { name: "検索結果" }),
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
            await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1));
            expect(document.activeElement).toBe(screen.getByRole("group", { name: "検索結果" }));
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
                          totalCount: 21,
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
            await screen.findByText("1-20件目");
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
            await screen.findByText("21-23件目");
            await act(async () => {
                await fetchRshogiGameSearch.mock.results.at(-1)?.value;
            });
            expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled();
            expect(document.activeElement).not.toBe(
                screen.getByRole("group", { name: "検索結果" }),
            );
        });

        it("0 件なら件数とページ送りを表示しない", async () => {
            fetchRshogiGameSearch.mockResolvedValueOnce({
                games: [],
                page: 1,
                pageSize: 20,
                hasNext: false,
                totalCount: 0,
            });
            render(<Harness initial={{ name: "RAMU" }} />);
            await screen.findByText("この条件に合う棋譜はありません。");
            expect(
                screen.queryByRole("navigation", { name: "検索結果のページネーション" }),
            ).toBeNull();
        });

        it("0 件なら適用中の条件を並べ、1 つずつ外せる", async () => {
            fetchRshogiGameSearch.mockResolvedValue({
                games: [],
                page: 1,
                pageSize: 20,
                hasNext: false,
                totalCount: 0,
            });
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
            const conditions = await screen.findByRole("list", { name: "適用中の条件" });
            await screen.findByRole("button", { name: "イベント: WCSC36 を外す" });
            expect(
                within(conditions)
                    .getAllByRole("button")
                    .map((button) => button.getAttribute("aria-label") ?? button.textContent),
            ).toEqual([
                "対局場所: Floodgate を外す",
                "対局者名: RAMU を外す",
                "イベント: WCSC36 を外す",
                "終わり方: 投了 を外す",
                "2026-10-01 から を外す",
                "2026-10-02 まで を外す",
                "クリア",
            ]);

            fireEvent.click(screen.getByRole("button", { name: "対局者名: RAMU を外す" }));
            expect(onSearchChange).toHaveBeenLastCalledWith(
                {
                    venue: "floodgate",
                    event: "WCSC36",
                    result: "resignation",
                    from: "2026-10-01",
                    to: "2026-10-02",
                },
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
            "条件を外すと、再検索のあいだも結果欄にフォーカスを残し、詳細条件の開閉を変えず、結果 (%s) を読み上げる",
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
                const detailToggle = screen.getByRole("button", { name: /詳細条件/ });
                const status = screen.getByRole("status");
                await screen.findByRole("list", { name: "適用中の条件" });
                // URL から開いたときの検索は利用者の操作ではないので読み上げない。
                expect(status.textContent).toBe("");
                // 条件から開いた詳細条件を、利用者が閉じる。
                expect(detailToggle.getAttribute("aria-expanded")).toBe("true");
                fireEvent.click(detailToggle);
                expect(detailToggle.getAttribute("aria-expanded")).toBe("false");

                fireEvent.click(screen.getByRole("button", { name: "対局者名: RAMU を外す" }));

                await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(2));
                expect(document.activeElement).toBe(
                    screen.getByRole("group", { name: "検索結果" }),
                );
                expect(detailToggle.getAttribute("aria-expanded")).toBe("false");
                expect(screen.getByRole("status")).toBe(status);
                expect(status.textContent).toBe("検索しています。");
                finish?.(finished);
                await waitFor(() =>
                    expect(status.textContent).toBe(`検索結果は ${finished.totalCount} 件です。`),
                );
                expect(detailToggle.getAttribute("aria-expanded")).toBe("false");
            },
        );

        it.each([
            ["最後の条件を外す", { name: "RAMU" }, "対局者名: RAMU を外す"],
            ["チップ横のクリア", { name: "RAMU", venue: "other" }, "クリア"],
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
                const conditions = await screen.findByRole("list", { name: "適用中の条件" });

                fireEvent.click(within(conditions).getByRole("button", { name: buttonName }));

                await waitFor(() => expect(fetchRshogiGameList).toHaveBeenCalledTimes(1));
                expect(document.activeElement).toBe(
                    screen.getByRole("group", { name: "棋譜一覧" }),
                );
                expect(status.textContent).toBe("新着の棋譜を読み込んでいます。");
                pending[0]?.({ games: [game("recent-1")], nextCursor: "cursor-2" });
                await waitFor(() =>
                    expect(status.textContent).toBe("新着の棋譜を 1 件表示しました。"),
                );
                expect(document.activeElement).toBe(
                    screen.getByRole("group", { name: "棋譜一覧" }),
                );

                fireEvent.click(screen.getByRole("button", { name: "もっと読み込む" }));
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
            expect((await screen.findByRole("alert")).textContent).toContain("list API down");

            fireEvent.change(screen.getByLabelText("名前"), { target: { value: "RAMU" } });
            fireEvent.click(screen.getByRole("button", { name: "検索" }));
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
            await screen.findByRole("list", { name: "適用中の条件" });

            fireEvent.click(screen.getByRole("button", { name: "検索" }));
            expect(status.textContent).toBe("検索しています。");
            expect((await screen.findByRole("alert")).textContent).toContain("search API down");
            expect(status.textContent).toBe("");

            fireEvent.click(screen.getByRole("button", { name: "検索" }));
            await waitFor(() => expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(3));
            expect(status.textContent).toBe("検索しています。");
            finishSearch?.({ games: [], page: 1, pageSize: 20, hasNext: false, totalCount: 0 });
            await waitFor(() => expect(status.textContent).toBe("検索結果は 0 件です。"));
        });

        it("適用済みのイベントのタグを押しても、取得は走らず読み上げも変えない", async () => {
            fetchRshogiGameSearch.mockResolvedValue({
                games: [game("search-1", { source: "upload", event: "WCSC36" })],
                page: 1,
                pageSize: 20,
                hasNext: false,
                totalCount: 1,
            });
            render(<Harness initial={{ event: "WCSC36" }} />);
            const status = screen.getByRole("status");
            fireEvent.click(
                await screen.findByRole("button", { name: "イベント「WCSC36」で絞り込む" }),
            );

            expect(onSearchChange).toHaveBeenLastCalledWith({ event: "WCSC36" });
            expect(status.textContent).toBe("");
            await act(async () => {});
            expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(1);
            expect(status.textContent).toBe("");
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
            await screen.findByText("もっと読み込む");

            fireEvent.change(screen.getByLabelText("名前"), { target: { value: "RAMU" } });
            fireEvent.click(screen.getByRole("button", { name: "検索" }));
            expect(navigate).toHaveBeenLastCalledWith({ name: "RAMU" });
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
            await screen.findByRole("list", { name: "適用中の条件" });
            expect(status.textContent).toBe("");
        });

        it("正規化で落ちる長いイベントのタグを押して新着一覧に戻ったら、読み込み中の通知を残さない", async () => {
            const longEvent = "E".repeat(201);
            fetchRshogiGameSearch.mockResolvedValue({
                games: [game("search-1", { source: "upload", event: longEvent })],
                page: 1,
                pageSize: 20,
                hasNext: false,
                totalCount: 1,
            });
            render(<Harness initial={{ name: "RAMU" }} />);
            const status = screen.getByRole("status");
            fireEvent.click(
                await screen.findByRole("button", { name: `イベント「${longEvent}」で絞り込む` }),
            );

            await screen.findByText("もっと読み込む");
            expect(gameIds()).toEqual(["recent-1"]);
            expect(status.textContent).toBe("新着の棋譜を 1 件表示しました。");
        });

        it.each([
            ["チップを外す", "対局者名: RAMU を外す"],
            ["チップ横のクリア", "クリア"],
        ] as const)(
            "%sと、結果が出るまで結果欄の高さを押した時点のまま保つ",
            async (_label, buttonName) => {
                const pending: ((page: unknown) => void)[] = [];
                fetchRshogiGameSearch
                    .mockResolvedValueOnce({
                        games: [],
                        page: 1,
                        pageSize: 20,
                        hasNext: false,
                        totalCount: 0,
                    })
                    .mockImplementation(
                        () =>
                            new Promise((resolve) => {
                                pending.push(resolve);
                            }),
                    );
                fetchRshogiGameList.mockImplementation(
                    () =>
                        new Promise((resolve) => {
                            pending.push(resolve);
                        }),
                );
                render(<Harness initial={{ name: "RAMU", venue: "other" }} />);
                const results = screen.getByRole("group", { name: "検索結果" });
                const conditions = await screen.findByRole("list", { name: "適用中の条件" });
                expect(results.style.minHeight).toBe("");
                vi.spyOn(results, "getBoundingClientRect").mockReturnValue({
                    height: 240,
                } as DOMRect);

                fireEvent.click(within(conditions).getByRole("button", { name: buttonName }));

                await waitFor(() => expect(pending).toHaveLength(1));
                expect(results.style.minHeight).toBe("240px");
                await act(async () => {
                    pending[0]?.({
                        games: [],
                        nextCursor: undefined,
                        page: 1,
                        pageSize: 20,
                        hasNext: false,
                        totalCount: 0,
                    });
                });
                await waitFor(() => expect(results.style.minHeight).toBe(""));
            },
        );

        it("条件のチップを外しても、他の欄の送信していない入力は残す", async () => {
            fetchRshogiGameSearch.mockResolvedValue({
                games: [],
                page: 1,
                pageSize: 20,
                hasNext: false,
                totalCount: 0,
            });
            render(<Harness initial={{ name: "RAMU", venue: "floodgate" }} />);
            await screen.findByRole("list", { name: "適用中の条件" });
            fireEvent.change(screen.getByLabelText("名前"), { target: { value: "OTHER" } });

            fireEvent.click(screen.getByRole("button", { name: "対局場所: Floodgate を外す" }));

            await waitFor(() =>
                expect(fetchRshogiGameSearch).toHaveBeenLastCalledWith(
                    expect.objectContaining({ name: "RAMU", source: undefined }),
                ),
            );
            expect((screen.getByLabelText("名前") as HTMLInputElement).value).toBe("OTHER");
            expect((screen.getByLabelText("対局場所") as HTMLSelectElement).value).toBe("");
        });

        it("最後の条件を外すと条件の無い一覧に戻り、1 つだけならクリアはチップの横に出さない", async () => {
            fetchRshogiGameSearch.mockResolvedValue({
                games: [],
                page: 2,
                pageSize: 20,
                hasNext: false,
                totalCount: 0,
            });
            render(<Harness initial={{ name: "RAMU", page: 2 }} />);

            const conditions = await screen.findByRole("list", { name: "適用中の条件" });
            await within(conditions).findByRole("button", { name: "対局者名: RAMU を外す" });
            expect(within(conditions).queryByRole("button", { name: "クリア" })).toBeNull();
            fireEvent.click(
                within(conditions).getByRole("button", { name: "対局者名: RAMU を外す" }),
            );
            expect(onSearchChange).toHaveBeenLastCalledWith({}, { keepScroll: true });
        });

        it("チップ横のクリアで条件の無い一覧に戻る", async () => {
            fetchRshogiGameSearch.mockResolvedValue({
                games: [],
                page: 1,
                pageSize: 20,
                hasNext: false,
                totalCount: 0,
            });
            render(<Harness initial={{ name: "RAMU", venue: "other" }} />);

            const conditions = await screen.findByRole("list", { name: "適用中の条件" });
            fireEvent.click(within(conditions).getByRole("button", { name: "クリア" }));
            expect(onSearchChange).toHaveBeenLastCalledWith({}, { keepScroll: true });
        });

        it("イベントのチップは正式名称を使い、無ければタグをそのまま出す", async () => {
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

        it("検索に失敗したときは 0 件の文と条件のチップを出さない", async () => {
            fetchRshogiGameSearch.mockRejectedValue(new Error("search API down"));
            render(<Harness initial={{ name: "RAMU" }} />);

            expect((await screen.findByRole("alert")).textContent).toContain("search API down");
            expect(screen.queryByText("この条件に合う棋譜はありません。")).toBeNull();
            expect(screen.queryByText("棋譜がまだありません。")).toBeNull();
            expect(screen.queryByRole("list", { name: "適用中の条件" })).toBeNull();
        });

        it("0 件の後に同じ条件の再検索が失敗したら、前の 0 件の文とチップを戻さない", async () => {
            fetchRshogiGameSearch
                .mockResolvedValueOnce({
                    games: [],
                    page: 1,
                    pageSize: 20,
                    hasNext: false,
                    totalCount: 0,
                })
                .mockRejectedValueOnce(new Error("search API down"));
            render(<Harness initial={{ name: "RAMU" }} />);
            await screen.findByRole("list", { name: "適用中の条件" });

            fireEvent.click(screen.getByRole("button", { name: "検索" }));

            expect((await screen.findByRole("alert")).textContent).toContain("search API down");
            expect(fetchRshogiGameSearch).toHaveBeenCalledTimes(2);
            expect(screen.queryByText("この条件に合う棋譜はありません。")).toBeNull();
            expect(screen.queryByRole("list", { name: "適用中の条件" })).toBeNull();
        });

        it("動きを減らす設定では即座にスクロールする", async () => {
            vi.stubGlobal("matchMedia", vi.fn().mockReturnValue({ matches: true }));
            fetchRshogiGameSearch
                .mockResolvedValueOnce({
                    games: [game("one")],
                    page: 1,
                    pageSize: 20,
                    hasNext: true,
                    totalCount: 21,
                })
                .mockResolvedValueOnce({
                    games: [game("two")],
                    page: 2,
                    pageSize: 20,
                    hasNext: false,
                    totalCount: 23,
                });
            render(<Harness initial={{ name: "RAMU" }} />);
            await screen.findByText("1-20件目");
            fireEvent.click(screen.getByRole("button", { name: "次へ" }));
            await screen.findByText("21-23件目");
            await waitFor(() =>
                expect(Element.prototype.scrollIntoView).toHaveBeenCalledWith({
                    behavior: "instant",
                    block: "start",
                }),
            );
        });

        it("クリアで検索条件とページ送りを消し、新着順の一覧へ戻る", async () => {
            render(<Harness />);
            await screen.findByText("もっと読み込む");
            fireEvent.change(screen.getByLabelText("名前"), { target: { value: "RAMU" } });
            fireEvent.click(screen.getByRole("button", { name: "検索" }));
            await screen.findByText("1-20件目");

            fireEvent.click(screen.getByRole("button", { name: "クリア" }));

            expect(onSearchChange).toHaveBeenLastCalledWith({});
            await waitFor(() =>
                expect((screen.getByLabelText("名前") as HTMLInputElement).value).toBe(""),
            );
            expect(screen.queryByText("1-20件目")).toBeNull();
            expect(screen.getByText("もっと読み込む")).toBeTruthy();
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
            fireEvent.click(await screen.findByText("もっと読み込む"));
            const signal: AbortSignal = fetchRshogiGameList.mock.calls[0][0].signal;
            view.rerender(<RshogiCsaGameBrowser {...props} search={{ name: "RAMU" }} />);
            expect(signal.aborted).toBe(true);
            await act(async () => finishPending({ games: [game("stale")] }));
            view.rerender(<RshogiCsaGameBrowser {...props} search={{}} />);
            fireEvent.click(await screen.findByText("もっと読み込む"));
            await waitFor(() => expect(gameIds()).toEqual(["restored", "more"]));
            expect(fetchRshogiGameList.mock.calls.map(([options]) => options.cursor)).toEqual([
                "cursor-3",
                "cursor-3",
            ]);
        });

        it("もっと読み込むで次のカーソルを取得して末尾に足す", async () => {
            render(<Harness />);
            expect(screen.getByRole("group", { name: "棋譜一覧" })).toBeTruthy();
            fireEvent.click(await screen.findByText("もっと読み込む"));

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
