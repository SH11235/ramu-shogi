import type {
    BookClient,
    BookErrorCode,
    BookProgress,
    RecentBook,
    SeenPlace,
} from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenFailure } from "../BookPage";
import { deferred } from "../book-test-support";
import { seenPlace } from "../link";
import { sampleLine, sampleView } from "../sample";
import { type BookView, choose, openLine, setPanel, startView } from "../view";

const pickBookFile = vi.hoisted(() => vi.fn());
vi.mock("./pickFile", () => ({ pickBookFile }));
const phone = vi.hoisted(() => ({ current: false }));
vi.mock("@shogi/ui/components/shogi-match/hooks/useMediaQuery", async (load) => ({
    ...(await load<object>()),
    useIsMobile: () => phone.current,
    useMediaQuery: () => true,
}));
vi.mock("../viewer/useOverlay", () => ({ useCloseOnBack: () => undefined }));
vi.mock("../../../components/PageHeader", () => ({ PageHeader: () => null }));
vi.mock("../../../components/HeaderNav", () => ({ HeaderNav: () => null }));

const { OpenScreen } = await import("./OpenScreen");

const mine: RecentBook = {
    id: "a1",
    name: "my-book.ybb",
    bytes: 4 * 2 ** 30,
    positions: 12_345_678,
    openedAt: new Date(2020, 0, 1, 12).getTime(),
    last: { line: sampleLine("yagura"), ply: 4 },
    earlier: [],
    stored: false,
    addedMoves: 0,
    access: "ready",
    unfinishedExport: false,
    stamp: "first",
};

const placesIn = ({ last, earlier }: RecentBook) => (last ? [last, ...earlier] : earlier);

/** 一覧の記録に、いまの中身の印を付ける。 */
const stamped = (row: RecentBook): RecentBook => {
    const places = placesIn(row).map(({ id, seenAt }) => `${id}@${seenAt}`);
    return { ...row, stamp: [row.stored, row.addedMoves, ...places.sort()].join(" ") };
};

function createClient(...books: RecentBook[]) {
    let rows = books.map(stamped);
    const change = (part: (row: RecentBook) => Partial<RecentBook>) => {
        rows = rows.map((row) => stamped({ ...row, ...part(row) }));
    };
    const store = vi.fn(async (_onProgress: (progress: BookProgress) => void) => {
        change(() => ({ stored: true }));
    });
    const close = vi.fn();
    const client = {
        recent: async () => rows,
        forget: vi.fn(async (id: string, seen: Pick<RecentBook, "stamp">) => {
            const now = rows.find((row) => row.id === id) ?? null;
            if (now && now.stamp !== seen.stamp) return now;
            rows = rows.filter((row) => row.id !== id);
            return null;
        }),
        /** 別のタブで手を足した。 */
        addElsewhere(addedMoves: number) {
            change(() => ({ addedMoves }));
        },
        /** 別のタブで、棋譜を渡したか、渡してあった棋譜を見直した。 */
        seeElsewhere(last: SeenPlace) {
            change((row) => ({ last, earlier: placesIn(row).filter(({ id }) => id !== last.id) }));
        },
        /** 別のタブでブラウザに残し直した。 */
        storeElsewhere() {
            rows = rows.map((row) => ({ ...row, stamp: "stored again" }));
        },
        removeStored: vi.fn(async (id: string, seen: Pick<RecentBook, "stamp">) => {
            const now = rows.find((row) => row.id === id) ?? null;
            if (now && now.stamp !== seen.stamp) return now;
            change(() => ({ stored: false }));
            return null;
        }),
        open: vi.fn(async () => ({ id: "a1", store, close })),
        storedFile: vi.fn(async () => new File(["book"], "x")),
        forgetPlaces: vi.fn(async (bookId: string, gone: readonly SeenPlace[]) => {
            change((row) => {
                if (row.id !== bookId) return {};
                const [last = null, ...earlier] = placesIn(row).filter(
                    ({ id, seenAt }) => !gone.some((g) => g.id === id && g.seenAt === seenAt),
                );
                return { last, earlier };
            });
        }),
    };
    return { ...client, store, close };
}

async function show(client: object, props: Partial<Parameters<typeof OpenScreen>[0]> = {}) {
    const onOpen = vi.fn();
    vi.stubGlobal("showSaveFilePicker", undefined);
    render(
        <OpenScreen
            client={client as BookClient}
            opening={null}
            failure={null}
            asking={null}
            trouble={null}
            onOpen={onOpen}
            {...props}
        />,
    );
    await screen.findAllByRole("button", { name: /矢倉|付属の定跡/ });
    return onOpen;
}

async function menu(item: string) {
    fireEvent.click(screen.getByRole("button", { name: /^my-book .*の操作$/ }));
    fireEvent.click(await screen.findByRole("button", { name: item }));
}

/** 前に開いた定跡の行。操作のボタンも同じ名前で始まる。 */
const ROW = /^my-book.*(手目|開く)/;

const failed = (source: OpenFailure["source"], code: BookErrorCode): OpenFailure => ({
    source,
    code,
});

beforeEach(() => pickBookFile.mockReset());

describe("前に開いた定跡", () => {
    it("最後に見ていた手を出し、押すと続きから、最初からは初めの局面を開く", async () => {
        const onOpen = await show(createClient(mine));
        const row = screen.getByRole("button", { name: ROW });
        expect(row.textContent).toBe("my-book4手目 ☖3四歩1/1");
        fireEvent.click(row);
        expect(onOpen).toHaveBeenLastCalledWith({ kind: "recent", id: "a1" }, {});
        await menu("最初から");
        expect(onOpen).toHaveBeenLastCalledWith({ kind: "recent", id: "a1" }, { fromStart: true });
    });

    it("名前の同じ所を見分けられるように、見ていた時刻か日付を添える", async () => {
        const at = (id: string, seenAt: number): RecentBook => ({
            ...mine,
            id,
            last: { line: sampleLine("yagura"), ply: 4, seenAt },
        });
        const today = new Date();
        today.setHours(9, 5);
        const past = new Date(2020, 10, 3, 12);
        await show(createClient(at("a1", today.getTime()), at("b2", past.getTime())));
        const [first, second] = screen.getAllByRole("button", { name: ROW });
        expect(first.textContent).toContain("9:05");
        expect(second.textContent).toContain("11/3");
    });

    it("許可を待つ定跡を先頭に出し、押すと、開こうとしていた局面から開く", async () => {
        const view = startView({ ...sampleLine("yagura"), moves: ["2g2f", "8c8d"] }, 1);
        const other: RecentBook = { ...mine, id: "b2", name: "other.db" };
        const onOpen = await show(createClient(other, { ...mine, access: "ask" }), {
            asking: { id: "a1", view, returns: true },
        });
        const [row] = screen.getAllByRole("listitem");
        expect(row.textContent).toContain("my-book");
        expect(row.textContent).toContain("1手目 ☗2六歩");
        fireEvent.click(within(row).getByRole("button", { name: "開く" }));
        expect(onOpen).toHaveBeenCalledWith({ kind: "recent", id: "a1" }, { view, returns: true });
    });

    it("許可の返事と読み込みを待つ間も、札の場所と局面を替えず、もう一度押しても同じ所を開く", async () => {
        const view = startView({ ...sampleLine("yagura"), moves: ["2g2f", "8c8d"] }, 1);
        const other: RecentBook = { ...mine, id: "b2", name: "other.db" };
        const source = { kind: "recent", id: "a1" } as const;
        const onOpen = vi.fn();
        const client = createClient(other, { ...mine, access: "ask" }) as unknown as BookClient;
        const props = { client, onOpen, failure: null, trouble: null };
        const asking = { id: "a1", view, returns: true };
        const { rerender } = render(<OpenScreen {...props} asking={asking} opening={null} />);
        await screen.findAllByRole("button", { name: ROW });
        const first = () => screen.getAllByRole("listitem")[0];
        const before = [first().className, first().textContent];
        const opening = { source, view, returns: true, progress: null };
        fireEvent.click(screen.getAllByRole("button", { name: ROW })[0]);
        rerender(<OpenScreen {...props} asking={asking} opening={opening} />);
        expect([first().className, first().textContent]).toEqual(before);
        fireEvent.click(within(first()).getByRole("button", { name: ROW }));
        expect(onOpen.mock.calls[1]).toEqual(onOpen.mock.calls[0]);
    });

    it("着いた所で何を出すかが決まるまで、一覧を出さない", async () => {
        const client = createClient(mine) as unknown as BookClient;
        const props = { client, onOpen: vi.fn(), failure: null, trouble: null, opening: null };
        const { rerender } = render(<OpenScreen {...props} asking={null} isArriving />);
        await act(async () => void (await client.recent()));
        expect(screen.queryByRole("list")).toBeNull();
        rerender(<OpenScreen {...props} asking={null} />);
        expect(screen.getAllByRole("button", { name: ROW })).toHaveLength(1);
    });

    it("戦型を開いただけの所は、戦型の札からいつでも開けるので並べない", async () => {
        const opened = seenPlace(sampleView("yagura"));
        const { view } = choose(sampleView("gangi"), "1g1f", sampleLine("gangi").moves);
        const earlier = [opened, seenPlace(view)];
        await show(createClient({ ...mine, id: "sample", name: "sample.ybb.gz", earlier }));
        const section = screen.getByRole("heading", { name: "続きから" }).closest("section");
        const rows = within(section as HTMLElement).getAllByRole("listitem");
        expect(rows.map(({ textContent }) => textContent?.slice(0, 4))).toEqual([
            "矢倉4手",
            "後手雁木",
        ]);
    });

    it("1 つも無ければ見出しごと出さない", async () => {
        await show(createClient());
        expect(screen.queryByText("続きから")).toBeNull();
    });

    it("付属の定跡で駒を並べる欄を開いただけなら出さず、足した手があれば出す", async () => {
        const sample = { ...mine, id: "sample", name: "sample.ybb.gz", last: null };
        await show(createClient(sample));
        expect(screen.queryByText("続きから")).toBeNull();
        cleanup();
        await show(createClient({ ...sample, addedMoves: 1 }));
        screen.getByRole("button", { name: /^付属の定跡.*の操作$/ });
        cleanup();
        await show(createClient({ ...mine, last: null }));
        screen.getByRole("button", { name: /^my-book.*の操作$/ });
    });

    it("選び直しが要る定跡は、選んだファイルを前の定跡として渡す。やめたら何もしない", async () => {
        const onOpen = await show(createClient({ ...mine, access: "choose" }));
        pickBookFile.mockResolvedValueOnce(null);
        fireEvent.click(screen.getByRole("button", { name: ROW }));
        const file = new File([], "my-book.ybb");
        pickBookFile.mockResolvedValueOnce({ file });
        fireEvent.click(screen.getByRole("button", { name: ROW }));
        await waitFor(() => expect(onOpen).toHaveBeenCalled());
        expect(onOpen.mock.calls).toEqual([[{ kind: "recent", id: "a1", file }, {}]]);
    });

    it("3 つまで並べ、残りは押すと出す。失敗している定跡は隠さない", async () => {
        const books = ["a1", "b2", "c3", "d4", "e5"].map((id) => ({ ...mine, id, name: id }));
        await show(createClient(...books), {
            failure: failed({ kind: "recent", id: "e5" }, "crashed"),
        });
        const names = () =>
            screen
                .getAllByRole("button", { name: / の操作$/ })
                .map((button) => button.getAttribute("aria-label")?.slice(0, 2));
        expect(names()).toEqual(["a1", "b2", "c3", "e5"]);
        fireEvent.click(screen.getByRole("button", { name: "ほか 1" }));
        expect(names()).toHaveLength(5);
    });

    it("ブラウザに残すと、残したことが出て、残すのをやめるに替わる", async () => {
        const client = createClient(mine);
        await show(client);
        await menu("ブラウザに残す");
        await screen.findAllByText("ブラウザに残しました");
        expect(client.close).toHaveBeenCalled();
        await menu("ブラウザに残すのをやめる");
        const dialog = await screen.findByRole("alertdialog", { name: "my-book" });
        expect(dialog.textContent).toContain("ブラウザに残したファイル (4.0 GB) が消えます");
        fireEvent.click(within(dialog).getByRole("button", { name: "ブラウザに残すのをやめる" }));
        await waitFor(() => expect(client.removeStored).toHaveReturnedTimes(1));
        await menu("ブラウザに残す");
    });

    it("ブラウザに残せなければ、理由とやり直しを行の下に出す", async () => {
        const client = createClient(mine);
        client.store.mockRejectedValueOnce(new Error("disk"));
        await show(client);
        await menu("ブラウザに残す");
        const alert = await screen.findByRole("alert");
        expect(alert.textContent).toContain("ブラウザに残せませんでした");
        const { promise, resolve } = deferred<undefined>();
        client.store.mockReturnValueOnce(promise);
        fireEvent.click(within(alert).getByRole("button", { name: "もう一度" }));
        await screen.findByRole("progressbar");
        expect(screen.queryByRole("alert")).toBeNull();
        expect(alert.isConnected).toBe(true);
        await act(async () => resolve(undefined));
        await screen.findAllByText("ブラウザに残しました");
        expect(alert.isConnected).toBe(false);
    });

    it("やり直しても残せない失敗には、理由だけを出す", async () => {
        const client = createClient(mine);
        client.store.mockRejectedValueOnce(
            Object.assign(new Error(), { name: "BookError", code: "replaced" }),
        );
        await show(client);
        await menu("ブラウザに残す");
        const alert = await screen.findByRole("alert");
        expect(alert.textContent).toBe("my-book定跡ファイルが替わったので、ブラウザに残せません");
    });

    it("残している間に別の画面へ移っても続け、戻ると行に進みと結果を出す", async () => {
        const client = createClient(mine);
        const { promise, reject } = deferred<undefined>();
        client.store.mockImplementationOnce(async (onProgress) => {
            onProgress({ done: 1, total: 4 });
            return promise;
        });
        await show(client);
        await menu("ブラウザに残す");
        await screen.findByText("ブラウザに残しています 25%");
        cleanup();
        await show(client);
        screen.getByText("ブラウザに残しています 25%");
        expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("25");
        cleanup();
        reject(new Error("disk"));
        await show(client);
        expect((await screen.findByRole("alert")).textContent).toContain(
            "ブラウザに残せませんでした",
        );
    });

    it("ファイルに保存している間は、その定跡を消せず、ページを閉じる前に尋ねる", async () => {
        const { promise, resolve } = deferred<WritableStream>();
        await show(
            createClient({ ...mine, stored: true }, { ...mine, id: "b2", name: "other.db" }),
        );
        vi.stubGlobal("showSaveFilePicker", async () => ({ createWritable: () => promise }));
        const asksBeforeUnload = () =>
            !window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
        await menu("ファイルに保存");
        await screen.findByRole("progressbar");
        expect(asksBeforeUnload()).toBe(true);
        fireEvent.click(screen.getByRole("button", { name: /^my-book .*の操作$/ }));
        const items = await screen.findByRole("dialog");
        for (const name of ["ファイルに保存", "ブラウザに残すのをやめる", "一覧から消す"]) {
            expect(within(items).getByRole("button", { name })).toHaveProperty("disabled", true);
        }
        fireEvent.keyDown(items, { key: "Escape" });
        fireEvent.click(screen.getByRole("button", { name: /^other .*の操作$/ }));
        expect(await screen.findByRole("button", { name: "一覧から消す" })).toHaveProperty(
            "disabled",
            false,
        );
        resolve(new WritableStream());
        await screen.findAllByText(t("bookPage.export.saved"));
        expect(asksBeforeUnload()).toBe(false);
    });

    it("端末から消えていれば、保存先を尋ねずに断る", async () => {
        const client = createClient({ ...mine, stored: true });
        client.storedFile.mockRejectedValue(new Error("gone"));
        await show(client);
        const picker = vi.fn();
        vi.stubGlobal("showSaveFilePicker", picker);
        await menu("ファイルに保存");
        expect((await screen.findByRole("alert")).textContent).toContain(
            t("bookPage.export.failure.notSaved"),
        );
        expect(picker).not.toHaveBeenCalled();
    });

    it("ブラウザに残した定跡を、ファイルに保存できる", async () => {
        const chunks: Uint8Array[] = [];
        const picker = vi.fn(async (_options: object) => ({
            createWritable: async () =>
                new WritableStream<Uint8Array>({ write: (chunk) => void chunks.push(chunk) }),
        }));
        await show(createClient({ ...mine, stored: true }));
        vi.stubGlobal("showSaveFilePicker", picker);
        await menu("ファイルに保存");
        await screen.findAllByText(t("bookPage.export.saved"));
        expect(picker).toHaveBeenCalledWith({ suggestedName: "my-book.ybb" });
        expect(new TextDecoder().decode(chunks[0])).toBe("book");
        vi.unstubAllGlobals();
    });

    it("ファイルに保存するのをダウンロードで渡したら、保存したとは言わない", async () => {
        await show(createClient({ ...mine, stored: true }));
        await menu("ファイルに保存");
        await screen.findAllByText(t("bookPage.export.downloadStarted"));
    });

    it("付属の定跡には、残すのをやめる操作を出さない", async () => {
        await show(createClient({ ...mine, id: "sample", stored: true }));
        fireEvent.click(screen.getByRole("button", { name: /^矢倉 .*の操作$/ }));
        const items = within(await screen.findByRole("dialog")).getAllByRole("button");
        expect(items.map(({ textContent }) => textContent)).toEqual([
            "最初から",
            "ファイルに保存",
            "一覧から消す",
        ]);
    });

    it("取り戻せないものが消えるときだけ、一覧から消す前に確かめる", async () => {
        const client = createClient({ ...mine, addedMoves: 5 });
        await show(client);
        await menu("一覧から消す");
        const dialog = await screen.findByRole("alertdialog", { name: "my-book" });
        expect(dialog.textContent).toContain("足した手と替えた値 5 も消えます。取り戻せません");
        fireEvent.click(within(dialog).getByRole("button", { name: "やめる" }));
        await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
        const trigger = screen.getByRole("button", { name: /^my-book .*の操作$/ });
        await waitFor(() => expect(document.activeElement).toBe(trigger));
        expect(client.forget).not.toHaveBeenCalled();

        await menu("一覧から消す");
        fireEvent.click(
            within(await screen.findByRole("alertdialog")).getByRole("button", {
                name: "一覧から消す",
            }),
        );
        await waitFor(() => expect(screen.queryByText("my-book")).toBeNull());
        expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
    });
});

describe("前に渡した棋譜と局面", () => {
    const kifu = (id: string, sente: string, seenAt = 1000): SeenPlace => {
        const first = startView(sampleLine("yagura"));
        const line = { ...first.line, moves: ["2g2f", "8c8d", "2f2e"] };
        const names: [string, string] = [sente, "乙"];
        const { view } = openLine(first, line, "kifu", { ply: 2, names });
        return { ...seenPlace({ ...view, given: id }), seenAt };
    };
    const sample = { ...mine, id: "sample", name: "sample.ybb.gz" };
    const names = () =>
        screen
            .getAllByRole("button", { name: / の操作$/ })
            .map((button) => button.getAttribute("aria-label")?.replace(" 1/1 の操作", ""));
    const forget = async (name: string) => {
        fireEvent.click(screen.getByRole("button", { name: `${name} 1/1 の操作` }));
        fireEvent.click(await screen.findByRole("button", { name: "一覧から消す" }));
    };

    it("前に開いた定跡の後に、対局者と手数と手の名前で並び、押すとその局面から開く", async () => {
        const earlier = ["甲", "丙", "丁", "戊"].map((name, i) => kifu(`${i}`, name));
        const onOpen = await show(createClient({ ...mine, earlier }));
        const places = () =>
            within(
                screen.getByRole("heading", { name: "続きから" }).closest("section") as HTMLElement,
            ).getAllByRole("listitem");
        expect(places().map(({ textContent }) => textContent)).toEqual([
            "my-book4手目 ☖3四歩1/1",
            "甲 対 乙2手目 ☖8四歩1/1",
            "丙 対 乙2手目 ☖8四歩1/1",
        ]);
        fireEvent.click(within(places()[2]).getByRole("button", { name: /手目/ }));
        const [source, options] = onOpen.mock.calls[0];
        expect(source).toEqual({ kind: "recent", id: "a1" });
        expect(options.view).toMatchObject({ given: "1", ply: 2, from: "kifu" });
        fireEvent.click(screen.getByRole("button", { name: "ほか 2" }));
        expect(places()).toHaveLength(5);
    });

    it("調べただけの局面は、渡した棋譜の後に並べる", async () => {
        const at = (from: "image" | "placed", id: string): SeenPlace => {
            const line = { ...sampleLine("yagura"), moves: ["2g2f"] };
            const { view } = openLine(startView(sampleLine("yagura")), line, from);
            return { ...seenPlace({ ...view, given: id }), seenAt: 3000 };
        };
        const earlier = [at("placed", "p"), at("image", "i"), kifu("0", "甲")];
        await show(createClient({ ...mine, earlier }));
        fireEvent.click(screen.getByRole("button", { name: "ほか 1" }));
        const found = names();
        expect(found.indexOf("甲 対 乙")).toBe(1);
        expect(found).toHaveLength(4);
    });

    it("どの札も 1 枚ずつ消せ、見本の最後の所を消しても、前の所と足した手は残る", async () => {
        const opened = seenPlace(sampleView("yagura"));
        const client = createClient({
            ...sample,
            addedMoves: 2,
            last: kifu("0", "甲"),
            earlier: [opened, kifu("1", "丙"), kifu("2", "丁")],
        });
        await show(client);
        await forget("丙 対 乙");
        await waitFor(() => expect(names()).toEqual(["甲 対 乙", "丁 対 乙"]));
        expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
        await forget("甲 対 乙");
        await waitFor(() => expect(names()).toEqual(["丁 対 乙"]));
        expect(client.forget).not.toHaveBeenCalled();
        await forget("丁 対 乙");
        expect((await screen.findByRole("alertdialog")).textContent).toBe(
            "付属の定跡足した手と替えた値 2 も消えます。取り戻せませんやめる一覧から消す",
        );
    });

    it("前の棋譜を開けなければ、その札の名前で理由を出し、ほかの札を替えない", async () => {
        const last = kifu("0", "甲");
        const [first, second] = [kifu("1", "丙"), kifu("2", "丁")];
        const client = createClient({ ...sample, last, earlier: [first, second] });
        const view = first.view as BookView;
        const failure: OpenFailure = {
            source: { kind: "recent", id: "sample" },
            view,
            code: "network",
        };
        const onOpen = await show(client, { failure });
        expect(names()).toEqual(["甲 対 乙", "丙 対 乙", "丁 対 乙"]);
        const alert = screen.getByRole("alert");
        expect(alert.textContent).toContain("丙 対 乙取得できませんでした");
        expect(alert.closest("li")?.previousElementSibling?.textContent).toContain("丙 対 乙");
        fireEvent.click(within(alert).getByRole("button", { name: "もう一度" }));
        expect(onOpen).toHaveBeenLastCalledWith(failure.source, { view });
        fireEvent.click(screen.getByRole("button", { name: /^甲 .*2手目/ }));
        expect(onOpen).toHaveBeenLastCalledWith(failure.source, {});
        await forget("甲 対 乙");
        await waitFor(() => expect(names()).toEqual(["丙 対 乙", "丁 対 乙"]));
        expect(client.forgetPlaces).toHaveBeenCalledWith("sample", [last]);
    });

    it("付属の定跡の棋譜を URL から開き直せなければ、戦型でなく、その棋譜の札に出す", async () => {
        const [last, earlier] = [kifu("0", "甲"), kifu("1", "丙")];
        const client = createClient({ ...sample, last, earlier: [earlier] });
        for (const place of [last, earlier]) {
            const source = { kind: "sample", url: "/s" } as const;
            const view = { ...(place.view as BookView), panel: "place" } as BookView;
            const onOpen = await show(client, { failure: { source, view, code: "network" } });
            const alert = screen.getByRole("alert");
            const name = place === last ? "甲 対 乙" : "丙 対 乙";
            expect(alert.textContent).toBe(`${name}取得できませんでしたもう一度`);
            fireEvent.click(within(alert).getByRole("button"));
            expect(onOpen).toHaveBeenCalledWith(source, { view });
            cleanup();
        }
    });

    it("やり直している間は、理由の行の場所を空けておき、札の局面も替えない", async () => {
        const view = startView({ ...sampleLine("yagura"), moves: ["2g2f", "8c8d"] }, 1);
        const source = { kind: "recent", id: "a1" } as const;
        const props = { asking: null, trouble: null, onOpen: vi.fn() };
        const client = createClient(mine) as unknown as BookClient;
        const failure: OpenFailure = { source, view, code: "network" };
        const { rerender } = render(
            <OpenScreen {...props} {...{ client, failure, opening: null }} />,
        );
        const alert = await screen.findByRole("alert");
        const row = screen.getByRole("button", { name: ROW });
        expect(row.textContent).toContain("1手目 ☗2六歩");
        const opening = { source, view, progress: { done: 1, total: 4 } };
        rerender(<OpenScreen {...props} {...{ client, failure: null, opening }} />);
        expect(alert.isConnected).toBe(true);
        expect(screen.queryByRole("alert")).toBeNull();
        expect(screen.queryByRole("button", { name: "もう一度" })).toBeNull();
        expect(row.textContent).toContain("1手目 ☗2六歩");
        rerender(<OpenScreen {...props} {...{ client, failure: null, opening: null }} />);
        expect(alert.isConnected).toBe(false);
    });

    it("自分の定跡の札で違うファイルを選んでも、その札から、その所で開き直せる", async () => {
        const [last, earlier] = [kifu("0", "甲"), kifu("1", "丙")];
        const source = { kind: "recent", id: "a1" } as const;
        const view = earlier.view as BookView;
        const onOpen = await show(createClient({ ...mine, last, earlier: [earlier] }), {
            failure: { source, view, code: "notBook" },
        });
        const file = new File([], "my-book.ybb");
        pickBookFile.mockResolvedValueOnce({ file });
        fireEvent.click(screen.getByRole("button", { name: "別のファイルを選ぶ" }));
        await waitFor(() => expect(onOpen).toHaveBeenCalledWith({ ...source, file }, { view }));
    });

    it("前の棋譜を開いている進みは、押した札に出す", async () => {
        const earlier = [kifu("1", "丙")];
        await show(createClient({ ...sample, last: kifu("0", "甲"), earlier }), {
            opening: {
                source: { kind: "recent", id: "sample" },
                view: earlier[0].view as BookView,
                progress: { done: 1, total: 4 },
            },
        });
        const row = screen.getByRole("progressbar").closest("li");
        expect(row?.textContent).toContain("丙 対 乙");
    });

    it("別のタブで見本に棋譜を渡した後は、見えていた札の所だけを消す", async () => {
        const [seen, added] = [kifu("0", "甲"), kifu("1", "丙")];
        const client = createClient({ ...sample, last: seen });
        await show(client);
        client.seeElsewhere(added);
        await forget("甲 対 乙");
        await waitFor(() => expect(names()).toEqual(["丙 対 乙"]));
        expect(client.forgetPlaces).toHaveBeenCalledWith("sample", [seen]);
    });

    it("別のタブで見直した棋譜は、前の札から消そうとしても残る", async () => {
        const client = createClient({ ...sample, last: kifu("0", "甲") });
        await show(client);
        client.seeElsewhere(kifu("0", "甲", 2000));
        await forget("甲 対 乙");
        await waitFor(() => expect(client.forgetPlaces).toHaveReturned());
        expect(names()).toEqual(["甲 対 乙"]);
        expect((await client.recent())[0].last?.seenAt).toBe(2000);
    });

    it("別のタブで見直した棋譜は、自分の定跡を消す前にも数に入れて確かめる", async () => {
        const client = createClient({ ...mine, last: kifu("0", "甲") });
        await show(client);
        client.seeElsewhere(kifu("0", "甲", 2000));
        await menu("一覧から消す");
        const dialog = await screen.findByRole("alertdialog", { name: "my-book" });
        expect(dialog.textContent).toContain("棋譜や局面 1 も一覧から消えます");
    });

    it.each([
        ["許可を待っている", { access: "ask" }, "asking"],
        ["開けなかった", { access: "ready" }, "failure"],
        ["選び直しが要る", { access: "choose" }, null],
    ] as const)("%s定跡も、記録にある棋譜を札に並べ、消す前に数える", async (_, part, by) => {
        const view = startView({ ...sampleLine("yagura"), moves: ["2g2f", "8c8d"] }, 1);
        const source = { kind: "recent", id: "a1" } as const;
        const client = createClient({ ...mine, ...part, last: kifu("0", "甲") });
        const onOpen = await show(client, {
            ...(by === "asking" && { asking: { id: "a1", view } }),
            ...(by === "failure" && { failure: { source, view, code: "crashed" } }),
        });
        expect(names()).toEqual(["my-book", "甲 対 乙"]);
        const file = new File([], "my-book.ybb");
        pickBookFile.mockResolvedValueOnce({ file });
        fireEvent.click(screen.getByRole("button", { name: /^甲 .*2手目/ }));
        await waitFor(() => expect(onOpen).toHaveBeenCalled());
        expect(onOpen.mock.calls[0][1].view).toMatchObject({ given: "0", ply: 2 });
        await menu("一覧から消す");
        const dialog = await screen.findByRole("alertdialog", { name: "my-book" });
        expect(dialog.textContent).toContain("棋譜や局面 1 も一覧から消えます");
        expect(client.forget).not.toHaveBeenCalled();
    });

    it("許可を待つ棋譜が記録にあれば、その札 1 枚だけにする", async () => {
        const last = kifu("0", "甲");
        await show(createClient({ ...mine, access: "ask", last }), {
            asking: { id: "a1", view: last.view as BookView },
        });
        expect(names()).toEqual(["my-book"]);
    });

    it("開けなかった札を消すと、理由も消え、ほかの札へ移らない", async () => {
        const [last, gone] = [kifu("0", "甲"), kifu("1", "丙")];
        const onOpen = await show(createClient({ ...mine, last, earlier: [gone] }), {
            failure: {
                source: { kind: "recent", id: "a1" },
                view: gone.view as BookView,
                code: "crashed",
            },
        });
        screen.getByRole("alert");
        await forget("丙 対 乙");
        await waitFor(() => expect(names()).toEqual(["my-book"]));
        expect(screen.queryByRole("alert")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: ROW }));
        expect(onOpen).toHaveBeenLastCalledWith({ kind: "recent", id: "a1" }, {});
    });

    it("付属の定跡の先頭の札を消しても、最後の 1 枚を消しても、その失敗をほかの札へ移さない", async () => {
        const [last, earlier] = [kifu("0", "甲"), kifu("1", "丙")];
        const recent = { kind: "recent", id: "sample" } as const;
        await show(createClient({ ...sample, last, earlier: [earlier] }), {
            failure: failed(recent, "network"),
        });
        screen.getByRole("alert");
        await forget("甲 対 乙");
        await waitFor(() => expect(names()).toEqual(["丙 対 乙"]));
        expect(screen.queryByRole("alert")).toBeNull();
        cleanup();

        const source = { kind: "sample", url: "/s" } as const;
        await show(createClient({ ...sample, last }), {
            failure: { source, view: last.view as BookView, code: "network" },
        });
        screen.getByRole("alert");
        await forget("甲 対 乙");
        await waitFor(() => expect(screen.queryByText("続きから")).toBeNull());
        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("開いている間は、その定跡のどの札も消せない", async () => {
        const [last, earlier] = [kifu("0", "甲"), kifu("1", "丙")];
        const other = { ...mine, id: "b2", name: "other.db" };
        await show(createClient({ ...sample, last, earlier: [earlier] }, other), {
            opening: {
                source: { kind: "recent", id: "sample" },
                view: earlier.view as BookView,
                progress: { done: 1, total: 4 },
            },
        });
        for (const [name, isLocked] of [
            ["甲 対 乙", true],
            ["丙 対 乙", true],
            ["other", false],
        ] as const) {
            fireEvent.click(screen.getByRole("button", { name: `${name} 1/1 の操作` }));
            const items = await screen.findByRole("dialog");
            const item = within(items).getByRole("button", { name: "一覧から消す" });
            expect(item).toHaveProperty("disabled", isLocked);
            fireEvent.keyDown(items, { key: "Escape" });
            await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        }
    });

    it("ブラウザに残したと出している札は、見ていた棋譜が出ていないので、消す前に数える", async () => {
        await show(createClient({ ...mine, last: kifu("0", "甲") }));
        await menu("ブラウザに残す");
        await screen.findAllByText("ブラウザに残しました");
        await menu("一覧から消す");
        const dialog = await screen.findByRole("alertdialog", { name: "my-book" });
        expect(dialog.textContent).toContain("棋譜や局面 1 も一覧から消えます");
    });

    it("自分の定跡を一覧から消すと一緒に消える棋譜があれば、数を出して確かめる", async () => {
        const client = createClient({ ...mine, earlier: [kifu("0", "甲"), kifu("1", "丙")] });
        await show(client);
        await menu("一覧から消す");
        const dialog = await screen.findByRole("alertdialog", { name: "my-book" });
        expect(dialog.textContent).toContain("この定跡で見ていた棋譜や局面 2 も一覧から消えます");
        expect(client.forget).not.toHaveBeenCalled();
        fireEvent.click(within(dialog).getByRole("button", { name: "一覧から消す" }));
        await waitFor(() => expect(screen.queryByRole("heading", { name: "続きから" })).toBeNull());
    });
});

describe("一覧を出した後に、別のタブで手を足した定跡", () => {
    it("一覧から消そうとすると、消さずに、いまの足した手の数で確かめる", async () => {
        const client = createClient(mine);
        await show(client);
        client.addElsewhere(3);
        await menu("一覧から消す");
        const dialog = await screen.findByRole("alertdialog", { name: "my-book" });
        expect(dialog.textContent).toContain("足した手と替えた値 3 も消えます。取り戻せません");

        client.addElsewhere(4);
        fireEvent.click(within(dialog).getByRole("button", { name: "一覧から消す" }));
        await waitFor(() =>
            expect(screen.getByRole("alertdialog").textContent).toContain(
                "足した手と替えた値 4 も消えます",
            ),
        );
        fireEvent.click(
            within(screen.getByRole("alertdialog")).getByRole("button", { name: "一覧から消す" }),
        );
        await waitFor(() => expect(screen.queryByText("my-book")).toBeNull());
    });

    it("消すのをやめたら、開けなかった理由と次の手を残す", async () => {
        const client = createClient(mine);
        await show(client, { failure: failed({ kind: "recent", id: "a1" }, "gone") });
        client.addElsewhere(3);
        await menu("一覧から消す");
        const dialog = await screen.findByRole("alertdialog", { name: "my-book" });
        fireEvent.click(within(dialog).getByRole("button", { name: "やめる" }));
        await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
        within(screen.getByRole("alert")).getByRole("button", { name: "選び直す" });
    });

    it("ブラウザから消す前に残し直されていたら、もう一度確かめる", async () => {
        const client = createClient({ ...mine, stored: true });
        await show(client);
        await menu("ブラウザに残すのをやめる");
        await screen.findByRole("alertdialog");
        client.storeElsewhere();
        const agree = () =>
            fireEvent.click(
                within(screen.getByRole("alertdialog")).getByRole("button", {
                    name: "ブラウザに残すのをやめる",
                }),
            );
        agree();
        await waitFor(() => expect(client.removeStored).toHaveReturnedTimes(1));
        await screen.findByRole("alertdialog");
        agree();
        await menu("ブラウザに残す");
    });
});

describe("見本の戦型", () => {
    it("札に、最善の手と評価値を添える", async () => {
        await show(createClient());
        screen.getByRole("button", { name: "平手 ☗2六歩 +44" });
        screen.getByRole("button", { name: "四間飛車 ☖6二銀 -88" });
    });

    it("押すとその戦型で開く。平手は初めの局面から開く", async () => {
        const onOpen = await show(createClient());
        fireEvent.click(screen.getByRole("button", { name: /^矢倉/ }));
        const [source, options] = onOpen.mock.calls[0];
        expect(source.kind).toBe("sample");
        expect(options).toEqual({ opening: "yagura" });
        fireEvent.click(screen.getByRole("button", { name: /^平手/ }));
        expect(onOpen.mock.lastCall?.[1].view.line.moves).toEqual([]);
    });

    it("前に開いた見本は、見ていた戦型の名前で並ぶ", async () => {
        await show(createClient({ ...mine, id: "sample", name: "sample.ybb.gz", stored: true }));
        screen.getByRole("button", { name: /^矢倉 ?4手目 ☖3四歩 ?1\/1$/ });
    });

    it("押した札だけに進みを出す", async () => {
        await show(createClient(), {
            opening: {
                source: { kind: "sample", url: "/s" },
                opening: "yagura",
                progress: { done: 1, total: 4 },
            },
        });
        const card = screen.getByRole("button", { name: /矢倉/ });
        expect(card.getAttribute("aria-busy")).toBe("true");
        expect(within(card).getByRole("progressbar").getAttribute("aria-valuenow")).toBe("25");
        expect(screen.getAllByRole("progressbar")).toHaveLength(1);
    });
});

describe("開く前に渡す", () => {
    const paste = (text: string) =>
        fireEvent.paste(document.body, { clipboardData: { getData: () => text, files: [] } });

    it("棋譜は、前に開いた定跡があっても、画面に見えている見本で開く", async () => {
        const onOpen = await show(createClient(mine));
        paste("position startpos moves 7g7f 3c3d");
        await waitFor(() => expect(onOpen).toHaveBeenCalled());
        const [source, options] = onOpen.mock.calls[0];
        expect(source.kind).toBe("sample");
        expect(options.given.line.moves).toEqual(["7g7f", "3c3d"]);
    });

    it("ボタンからも、クリップボードの棋譜を渡せる", async () => {
        const readText = async () => "position startpos moves 7g7f 3c3d";
        vi.stubGlobal("navigator", { ...navigator, clipboard: { readText } });
        const onOpen = await show(createClient(mine));
        fireEvent.click(screen.getByRole("button", { name: "棋譜を貼る" }));
        const input = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
        await waitFor(() => expect(input.value).not.toBe(""));
        expect(onOpen).not.toHaveBeenCalled();
        const dialog = screen.getByRole("dialog", { name: "棋譜を貼る" });
        fireEvent.click(within(dialog).getByRole("button", { name: "開く" }));
        await waitFor(() => expect(onOpen).toHaveBeenCalled());
        expect(onOpen.mock.calls[0][1].given.line.moves).toEqual(["7g7f", "3c3d"]);
        vi.unstubAllGlobals();
    });

    it.each([
        ["棋譜を貼る", []],
        ["画像から", [new File([], "board.png", { type: "image/png" })]],
        ["駒を並べる", [], { view: { ...startView(sampleLine("yagura")), panel: "place" } }],
        ["定跡ファイルを開く", [], {}],
    ] as const)("%s から開いている進みは、そのボタンに出す", async (name, files, part?) => {
        const progress = { done: 1, total: 4 };
        const file = { kind: "file", file: new File([], "a.db") } as const;
        const source =
            name === "定跡ファイルを開く" ? file : ({ kind: "sample", url: "/s" } as const);
        const client = createClient(mine);
        const onOpen = vi.fn();
        const screenOf = (opening: Parameters<typeof OpenScreen>[0]["opening"]) => (
            <OpenScreen
                client={client as unknown as BookClient}
                opening={opening}
                failure={null}
                asking={null}
                trouble={null}
                onOpen={onOpen}
            />
        );
        const { rerender } = render(screenOf(null));
        await screen.findAllByRole("button", { name: /矢倉/ });
        const text = files.length > 0 ? "" : "position startpos moves 7g7f 3c3d";
        fireEvent.paste(document.body, { clipboardData: { getData: () => text, files } });
        await waitFor(() => expect(onOpen).toHaveBeenCalled());
        rerender(screenOf({ source, ...(part ?? onOpen.mock.calls[0][1]), progress }));
        const bar = await screen.findByRole("progressbar");
        expect(bar.closest("button")?.textContent).toContain(name);
    });

    it("駒を並べるは、見本を、並べる欄を出した初めの局面で開く", async () => {
        const onOpen = await show(createClient(mine));
        fireEvent.click(screen.getByRole("button", { name: "駒を並べる" }));
        const [source, options] = onOpen.mock.calls[0];
        expect(source.kind).toBe("sample");
        expect(options.view).toMatchObject({ panel: "place", ply: 0 });
    });

    it("落とした定跡はそのまま開き、読めない字は断る", async () => {
        const onOpen = await show(createClient(mine));
        paste("今日の天気");
        expect((await screen.findByRole("alert")).textContent).toBe(
            "KIF・KI2・CSA・SFEN の棋譜や局面として読めませんでした",
        );
        const file = new File(["#YANEURAOU-DB2016 1.00\n"], "new.db");
        fireEvent.drop(document.body, {
            dataTransfer: { types: ["Files"], items: [{ kind: "file", getAsFile: () => file }] },
        });
        await waitFor(() => expect(onOpen).toHaveBeenCalled());
        expect(onOpen.mock.calls[0][0]).toEqual({ kind: "file", file });
        expect(screen.queryByRole("alert")).toBeNull();
    });
});

it("ここで渡した棋譜を開けなければ、やり直しとファイルの選び直しにだけ付け、ほかの札には付けない", async () => {
    const source = { kind: "sample", url: "/s" } as const;
    const client = createClient(mine) as unknown as BookClient;
    const onOpen = vi.fn();
    const screenOf = (failure: OpenFailure | null) => (
        <OpenScreen {...{ client, failure, onOpen }} opening={null} asking={null} trouble={null} />
    );
    const { rerender } = render(screenOf(null));
    await screen.findByRole("button", { name: ROW });
    fireEvent.paste(document.body, {
        clipboardData: { getData: () => "position startpos moves 7g7f 3c3d", files: [] },
    });
    await waitFor(() => expect(onOpen).toHaveBeenCalled());
    const { given } = onOpen.mock.calls[0][1];
    rerender(screenOf({ source, given, code: "network" }));
    fireEvent.click(screen.getByRole("button", { name: "もう一度" }));
    expect(onOpen).toHaveBeenLastCalledWith(source, { given });
    expect(onOpen.mock.lastCall?.[1].given).toBe(given);
    fireEvent.click(screen.getByRole("button", { name: ROW }));
    expect(onOpen).toHaveBeenLastCalledWith({ kind: "recent", id: "a1" }, {});
    rerender(screenOf({ source, given, code: "tooLittleMemory" }));
    const file = new File([], "b.db");
    pickBookFile.mockResolvedValue({ file });
    fireEvent.click(screen.getByRole("button", { name: "別のファイルを選ぶ" }));
    await waitFor(() => expect(onOpen).toHaveBeenLastCalledWith({ kind: "file", file }, { given }));
    expect(onOpen.mock.lastCall?.[1].given).toBe(given);
    fireEvent.click(screen.getByRole("button", { name: "定跡ファイルを開く" }));
    await waitFor(() => expect(onOpen).toHaveBeenLastCalledWith({ kind: "file", file }, undefined));
});

it("ここで渡した棋譜を開けなかった後に別の棋譜を渡しても、理由の行の場所を空けておき、ほかの札に付けない", async () => {
    const client = createClient(mine) as unknown as BookClient;
    const onOpen = vi.fn();
    const props = { client, onOpen, asking: null, trouble: null };
    const { rerender } = render(<OpenScreen {...props} failure={null} opening={null} />);
    await screen.findByRole("button", { name: ROW });
    const paste = async (text: string) => {
        onOpen.mockClear();
        fireEvent.paste(document.body, { clipboardData: { getData: () => text, files: [] } });
        await waitFor(() => expect(onOpen).toHaveBeenCalled());
        const [source, options] = onOpen.mock.calls[0];
        return { source, ...options };
    };
    const first: OpenFailure = {
        ...(await paste("position startpos moves 7g7f 3c3d")),
        code: "network",
    };
    rerender(<OpenScreen {...props} failure={first} opening={null} />);
    const alert = screen.getByRole("alert");
    const opening = { ...(await paste("position startpos moves 2g2f")), progress: null };
    rerender(<OpenScreen {...props} failure={null} opening={opening} />);
    expect(alert.isConnected).toBe(true);
    expect(alert.className).toContain("invisible");
    expect(screen.queryByRole("alert")).toBeNull();
    rerender(<OpenScreen {...props} failure={first} opening={null} />);
    fireEvent.click(screen.getByRole("button", { name: ROW }));
    expect(onOpen).toHaveBeenLastCalledWith({ kind: "recent", id: "a1" }, {});
});

describe("ほかの画面から渡された棋譜", () => {
    const line = { ...sampleLine("yagura"), moves: ["2g2f", "8c8d", "2f2e"] };
    const given = { line, names: null, cut: null, ply: 1 };
    const source = { kind: "recent", id: "a1" } as const;
    const failure: OpenFailure = { source, given, code: "permission" };

    it("選び直しても、別の定跡を選んでも、渡された棋譜で開く", async () => {
        const onOpen = await show(createClient({ ...mine, access: "choose" }), { failure });
        const file = new File([], "my-book.ybb");
        pickBookFile.mockResolvedValue({ file });
        fireEvent.click(screen.getByRole("button", { name: ROW }));
        await waitFor(() =>
            expect(onOpen).toHaveBeenLastCalledWith({ ...source, file }, { given }),
        );
        fireEvent.click(screen.getByRole("button", { name: "定跡ファイルを開く" }));
        await waitFor(() =>
            expect(onOpen).toHaveBeenLastCalledWith({ kind: "file", file }, { given }),
        );
        fireEvent.click(screen.getByRole("button", { name: "付属の定跡 1手目 ☗2六歩" }));
        const [sample, options] = onOpen.mock.lastCall ?? [];
        expect(sample.kind).toBe("sample");
        expect(options.given).toBe(given);
        expect(options.opening).toBeUndefined();
    });

    it("ここで別の棋譜を貼ってから戻っても、渡された局面を出し、渡された棋譜で開く", async () => {
        const client = createClient({ ...mine, access: "ask" }) as unknown as BookClient;
        const onOpen = vi.fn();
        const props = { client, onOpen, failure: null, trouble: null };
        const { rerender } = render(<OpenScreen {...props} asking={null} opening={null} />);
        await screen.findByRole("button", { name: ROW });
        fireEvent.paste(document.body, {
            clipboardData: { getData: () => "position startpos moves 7g7f 3c3d", files: [] },
        });
        await waitFor(() => expect(onOpen).toHaveBeenCalled());
        const [pasted, options] = onOpen.mock.calls[0];
        const opening = { source: pasted, ...options, progress: null };
        rerender(<OpenScreen {...props} asking={null} opening={opening} />);
        rerender(<OpenScreen {...props} asking={{ id: "a1", given }} opening={null} />);
        const row = screen.getByRole("button", { name: ROW });
        expect(row.textContent).toContain("1手目 ☗2六歩");
        fireEvent.click(row);
        expect(onOpen).toHaveBeenLastCalledWith(source, { given });
    });

    it("定跡の行と見本に、渡された局面を出す", async () => {
        await show(createClient(mine), { failure });
        const row = screen.getByRole("button", { name: ROW });
        expect(row.textContent).toContain("1手目 ☗2六歩");
        expect(screen.queryByRole("button", { name: /^矢倉/ })).toBeNull();
    });

    it("名前だけの札の付属の定跡を消すときは、出ていない棋譜の数も出して確かめる", async () => {
        const seen = (id: string) => ({ ...seenPlace(startView(line, 2)), id });
        const book = { ...mine, id: "sample", name: "sample.ybb.gz" };
        const client = createClient({ ...book, last: seen("1"), earlier: [seen("2")] });
        await show(client, { failure });
        fireEvent.click(screen.getByRole("button", { name: /^付属の定跡 .*の操作$/ }));
        fireEvent.click(await screen.findByRole("button", { name: "一覧から消す" }));
        const dialog = await screen.findByRole("alertdialog", { name: "付属の定跡" });
        expect(dialog.textContent).toContain("棋譜や局面 2 も一覧から消えます");
        expect(client.forgetPlaces).not.toHaveBeenCalled();
    });

    it("開けなかった定跡を一覧から消しても、渡された棋譜で別の定跡を開ける", async () => {
        const other = { ...mine, id: "b2", name: "other.db" };
        const onOpen = await show(createClient(mine, other), { failure });
        await menu("一覧から消す");
        await waitFor(() => expect(screen.queryByText("my-book")).toBeNull());
        expect(screen.queryByRole("alert")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: /^other.*1手目/ }));
        expect(onOpen).toHaveBeenLastCalledWith({ kind: "recent", id: "b2" }, { given });
    });

    it("最初からを選ぶと、渡された棋譜を使わない", async () => {
        const onOpen = await show(createClient(mine), { failure });
        await menu("最初から");
        expect(onOpen).toHaveBeenCalledWith(source, { fromStart: true });
    });

    it("定跡で引けない局面は、読めなかったと出す", async () => {
        await show(createClient(mine), { trouble: "unreadable" });
        expect(screen.getByRole("alert").textContent).toBe(
            "KIF・KI2・CSA・SFEN の棋譜や局面として読めませんでした",
        );
    });
});

describe("開く失敗", () => {
    const file = { kind: "file", file: new File([], "a.db") } as const;

    it.each([
        ["notBook", "定跡ファイル (.db・.ybb) として読めません"],
        ["truncated", "ファイルが途中で切れています"],
        ["unsorted", "並べ替えていない大きな定跡は開けません"],
        ["tooLittleMemory", "この端末ではメモリが足りません"],
        ["crashed", "定跡を開けませんでした"],
    ] as const)("%s は、理由と別のファイルを選ぶ操作を出す", async (code, text) => {
        const onOpen = await show(createClient(), { failure: failed(file, code) });
        const alert = screen.getByRole("alert");
        expect(alert.textContent).toContain(text);
        const next = { file: new File([], "b.db") };
        pickBookFile.mockResolvedValueOnce(next);
        fireEvent.click(within(alert).getByRole("button", { name: "別のファイルを選ぶ" }));
        await waitFor(() => expect(onOpen).toHaveBeenCalledWith({ kind: "file", ...next }, {}));
    });

    it("見本で駒を並べられなければ、やり直しのボタンは、入口の並びを分けずに後ろへ置く", async () => {
        const { view } = setPanel(sampleView(null), "place");
        const source = { kind: "sample", url: "/s" } as const;
        const onOpen = await show(createClient(), { failure: { source, view, code: "network" } });
        const names = screen.getAllByRole("button").map(({ textContent }) => textContent);
        expect(names.slice(2, 5)).toEqual(["駒を並べる", "定跡ファイルを開く", "もう一度"]);
        fireEvent.click(screen.getByRole("button", { name: "もう一度" }));
        expect(onOpen).toHaveBeenCalledWith(source, { view });
    });

    it("最初から開けなかった定跡は、もう一度でも選び直しても最初から開く", async () => {
        const source = { kind: "recent", id: "a1" } as const;
        const again = { ...failed(source, "network"), fromStart: true };
        const onOpen = await show(createClient(mine), { failure: again });
        fireEvent.click(screen.getByRole("button", { name: "もう一度" }));
        expect(onOpen).toHaveBeenLastCalledWith(source, { fromStart: true });
        cleanup();
        const chosen = await show(createClient(mine), { failure: { ...again, code: "gone" } });
        const file = new File([], "my-book.ybb");
        pickBookFile.mockResolvedValueOnce({ file });
        fireEvent.click(screen.getByRole("button", { name: "選び直す" }));
        await waitFor(() =>
            expect(chosen).toHaveBeenCalledWith({ ...source, file }, { fromStart: true }),
        );
        cleanup();
        const other = await show(createClient(mine), { failure: { ...again, code: "notBook" } });
        pickBookFile.mockResolvedValueOnce({ file });
        fireEvent.click(screen.getByRole("button", { name: "別のファイルを選ぶ" }));
        await waitFor(() =>
            expect(other).toHaveBeenCalledWith({ ...source, file }, { fromStart: true }),
        );
    });

    it.each(["permission", "gone"] as const)("前の定跡の %s は、その行で選び直す", async (code) => {
        await show(createClient(mine, { ...mine, id: "b2", name: "other.db" }), {
            failure: failed({ kind: "recent", id: "a1" }, code),
        });
        const alert = screen.getByRole("alert");
        expect(alert.textContent).toBe("my-book前に開いたファイルを読めません選び直す");
    });

    it("見本を取得できなければ、同じ札をもう一度開く", async () => {
        const source = { kind: "sample", url: "/s" } as const;
        const onOpen = await show(createClient(), {
            failure: { ...failed(source, "network"), opening: "gangi" },
        });
        expect(screen.getByRole("alert").textContent).toContain("取得できませんでした");
        fireEvent.click(screen.getByRole("button", { name: "もう一度" }));
        expect(onOpen).toHaveBeenCalledWith(source, { opening: "gangi" });
    });

    it("見本の戦型のリンクを開けなければ、その戦型の札に出す", async () => {
        const source = { kind: "sample", url: "/s" } as const;
        const link = { book: "sample", opening: "gangi", ply: 3 };
        await show(createClient(), { failure: { source, link, code: "network" } });
        expect(screen.getByRole("alert").closest("li")?.textContent).toContain("雁木");
    });

    it.each([{ kind: "sample", url: "/s" } as const, file, { kind: "recent", id: "a1" } as const])(
        "版が替わっていれば、$kind のどれでも読み込み直す操作を出す",
        async (source) => {
            await show(createClient(mine), { failure: { source, code: "outdated" } });
            const alert = screen.getByRole("alert");
            expect(alert.textContent).toMatch(/^(my-book)?新しい版が出ました読み込み直す$/);
        },
    );

    it("URL の定跡がこのブラウザに無ければ、そう書く", async () => {
        await show(createClient(), { trouble: "missing" });
        expect(screen.getByRole("alert").textContent).toContain("このブラウザにない定跡");
    });

    it("URL の棋譜がこのブラウザに残っていなければ、別の局面を開かずにそう書く", async () => {
        await show(createClient(mine), { trouble: "forgotten" });
        expect(screen.getByRole("alert").textContent).toBe("このブラウザに残っていない棋譜です");
    });
});

it.each([
    ["パソコン", false],
    ["スマホ", true],
])(
    "%s でも、自分の棋譜・画像・局面・ファイルの入口を、前に開いた定跡と戦型より先に置く",
    async (_, isPhone) => {
        phone.current = isPhone;
        await show(createClient(mine));
        phone.current = false;
        const names = screen.getAllByRole("button").map(({ textContent }) => textContent ?? "");
        expect(names.slice(0, 4)).toEqual([
            "棋譜を貼る",
            "画像から",
            "駒を並べる",
            "定跡ファイルを開く",
        ]);
        expect(names[4]).toMatch(ROW);
    },
);
