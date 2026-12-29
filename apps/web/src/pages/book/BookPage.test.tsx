import type {
    BookClient,
    BookSource,
    ExportJob,
    OpenBook,
    RecentBook,
    SeenPlace,
} from "@shogi/book-client";
import type { BookHandoff } from "@shogi/ui";
import {
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter,
    type RouterHistory,
    RouterProvider,
} from "@tanstack/react-router";
import { act, cleanup, render, screen } from "@testing-library/react";
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { confirmDialog } from "../../components/AppDialogs";
import BookPage, { type Asking, type OpenFailure, type OpenOptions } from "./BookPage";
import { createTestBook, HIRATE, testGroup } from "./book-test-support";
import { exportStoreOf } from "./export/exportStore";
import { useBookExport } from "./export/useBookExport";
import { seenPlace } from "./link";
import type { AfterOpen } from "./open/afterOpen";
import type { OpenScreen } from "./open/OpenScreen";
import { boardOf, HIRATE_PLACEMENT, NOT_PLACED, withBoard } from "./place/placement";
import { hirateLine, sampleLine } from "./sample";
import { keepUnsaved } from "./unsaved";
import { type BookView, openLine, setPanel, startView } from "./view";
import type { ViewerWork } from "./viewer/BookViewer";

type ViewerProps = Screen & {
    client: BookClient;
    book: OpenBook;
    initial: BookView;
    work?: ViewerWork;
    onLeave: (work?: ViewerWork) => void;
};
interface Screen {
    onOpen: (source: BookSource, options?: OpenOptions) => void;
    onClose: () => void;
    after: AfterOpen;
}
const page = vi.hoisted(() => ({
    client: {} as Partial<BookClient>,
    book: null as OpenBook | null,
    panel: "" as string,
    work: undefined as ViewerWork | undefined,
    /** 初めの見方が開いている画像の印。 */
    image: undefined as string | undefined,
    /** 初めの見方の盤の向き。 */
    flipped: false,
    /** 定跡の画面が片付くときに渡すもの。 */
    left: undefined as ViewerWork | undefined,
    screen: {} as Partial<Screen>,
    failure: null as OpenFailure | null,
    asking: null as Asking | null,
}));
vi.mock("./client", () => ({ bookClient: () => page.client }));
const isOutdated = vi.hoisted(() => vi.fn(async () => false));
vi.mock("./outdated", () => ({ isOutdated }));
vi.mock("../../components/AppDialogs", () => ({ confirmDialog: vi.fn(), dismissDialog: vi.fn() }));
vi.mock("./viewer/BookViewer", () => ({
    BookViewer: ({ client, book, initial, work, onLeave, ...screen }: ViewerProps) => {
        const onUnmount = useEffectEvent(() => onLeave(page.left));
        useEffect(() => () => onUnmount(), []);
        const state = useSyncExternalStore(book.subscribe, book.getState);
        // 離れる前に尋ねるのは、本物と同じにする。
        useBookExport({ client, book, state, view: initial, actions: {} as never });
        page.screen = screen;
        page.book = book;
        page.panel = initial.panel;
        page.work = work;
        page.image = initial.image;
        page.flipped = initial.flipped;
        return (
            <>
                <p>{`${book.id} を開いた`}</p>
                <p>{`${initial.ply} 手目から`}</p>
            </>
        );
    },
}));
vi.mock("./open/OpenScreen", () => ({
    OpenScreen: ({
        opening,
        failure,
        asking,
        isArriving,
        trouble,
        ...screen
    }: Screen & Omit<Parameters<typeof OpenScreen>[0], keyof Screen | "client">) => {
        page.screen = screen;
        page.failure = failure;
        page.asking = asking;
        const waits = opening ? "開いている" : isArriving && "着いたばかり";
        return <p>{trouble ?? failure?.code ?? (waits || "開く前")}</p>;
    },
}));

/** 一覧の読み取りを待たせる。返すものを呼ぶと、待っていた分が届く。 */
function holdRecent() {
    const { recent } = page.client;
    const reads: (() => void)[] = [];
    page.client.recent = async () => {
        await new Promise<void>((resolve) => reads.push(resolve));
        return (await recent?.()) ?? [];
    };
    return async () => {
        page.client.recent = recent;
        await act(
            () =>
                new Promise<void>((resolve) => {
                    for (const read of reads) read();
                    setTimeout(resolve, 20);
                }),
        );
    };
}

/** 開くのを、`code` で失敗させる。 */
const failsWith =
    (code: string): BookClient["open"] =>
    async () => {
        throw Object.assign(new Error(code), { name: "BookError", code });
    };

/** 開き直しで引き継ぐもの。 */
type Carried = ReturnType<NonNullable<OpenOptions["carry"]>>;

const SAMPLE: BookSource = { kind: "sample", url: "/book/sample.ybb.gz" };
const MINE: BookSource = { kind: "recent", id: "mine" };

/** 開き終わるのを待っているもの。順に終わらせる。 */
let waiting: { id: string; signal?: AbortSignal; finish: () => void }[] = [];
/** 閉じた定跡。 */
let closed: string[] = [];
/** 「続きから」に残した所。 */
let remembered: SeenPlace[] = [];

beforeEach(() => {
    waiting = [];
    closed = [];
    remembered = [];
    page.left = undefined;
    page.client = {
        recent: async () => [
            { id: "mine", access: "ready", last: null, earlier: [] } as unknown as RecentBook,
        ],
        open: (source, { signal } = {}) =>
            new Promise((resolve, reject) => {
                const id = source.kind === "recent" ? source.id : source.kind;
                const { book } = createTestBook({ "": "2g2f:44" });
                signal?.addEventListener("abort", () => reject(signal.reason));
                const close = () => void closed.push(id);
                const remember = (place: SeenPlace) => void remembered.push(place);
                const found = { ...book, id, close, remember };
                waiting.push({ id, signal, finish: () => resolve(found) });
            }),
    };
});

async function show(before?: (history: RouterHistory) => void) {
    const history = createMemoryHistory({ initialEntries: ["/book"] });
    before?.(history);
    const rootRoute = createRootRoute();
    const router = createRouter({
        routeTree: rootRoute.addChildren([
            createRoute({ getParentRoute: () => rootRoute, path: "/book", component: BookPage }),
            createRoute({
                getParentRoute: () => rootRoute,
                path: "/studies",
                component: () => <p>研究ノート</p>,
            }),
            createRoute({
                getParentRoute: () => rootRoute,
                path: "/slow",
                loader: () => new Promise(() => {}),
            }),
        ]),
        history,
    });
    await act(async () => {
        render(<RouterProvider router={router as never} />);
        await router.load();
    });
    const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
    return {
        router,
        async start(source: BookSource, options?: OpenOptions) {
            page.screen.onOpen?.(source, options);
            await settle();
        },
        async finish() {
            waiting.pop()?.finish();
            await settle();
        },
        async leave() {
            const { state } = router.history.location;
            const from = state.bookOrigin;
            if (from) router.history.go(from.index - state.__TSR_index);
            await settle();
        },
        async go(step: "back" | "forward") {
            router.history[step]();
            await settle();
        },
        async visit(url: string) {
            router.history.push(url);
            await settle();
        },
        async close() {
            page.screen.onClose?.();
            await settle();
        },
    };
}

it("別の定跡を開いている途中で戻ると、後から替わらない", async () => {
    const { router, start, finish, go, close } = await show();
    await start(MINE);
    await finish();
    expect(screen.getByText("mine を開いた")).toBeTruthy();
    await close();
    expect(screen.getByText("開く前")).toBeTruthy();

    await start(SAMPLE);
    expect(screen.getByText("開いている")).toBeTruthy();
    await go("back");
    expect(waiting.at(-1)?.signal?.aborted).toBe(true);
    await finish();
    expect(screen.getByText("mine を開いた")).toBeTruthy();
    expect(router.state.location.search).toMatchObject({ book: "mine" });
});

it("別の定跡を開いている途中で、いまの定跡の手を進めても、開くのをやめない", async () => {
    const { router, start, finish } = await show();
    await start(MINE);
    await finish();
    await start(SAMPLE);
    const book = { id: "mine", view: startView(sampleLine("yokofudori"), 3) };
    await act(async () => router.history.push("/book?book=mine", { book } as never));
    await finish();
    expect(screen.getByText("sample を開いた")).toBeTruthy();
});

it("別の画面へ移って、その画面を読み込んでいる間は、開きかけのものを止め、表示は替えない", async () => {
    const { router, start, finish, visit, go } = await show();
    const path = () => router.history.location.pathname;
    for (const isLinked of [false, true]) {
        if (isLinked) await visit("/book?book=mine");
        else await start(MINE);
        await visit("/slow");
        expect(waiting.at(-1)?.signal?.aborted).toBe(true);
        expect(screen.getByText("開いている")).toBeTruthy();
        await go("back");
        expect(screen.getByText(isLinked ? "開いている" : "開く前")).toBeTruthy();
    }
    // 着いた所をまだ読んでいる間でも同じ。
    const read = holdRecent();
    await go("forward");
    await go("back");
    await go("forward");
    await read();
    await finish();
    expect(path()).toBe("/slow");
    await go("back");
    await finish();
    expect(screen.getByText("mine を開いた")).toBeTruthy();
});

it("定跡を出したまま別の画面へ移って、その画面を読み込んでいる間に次を開き終えても、連れ戻さない", async () => {
    const { router, start, finish, visit } = await show();
    await start(MINE);
    await finish();
    await start(SAMPLE);
    await visit("/slow");
    await finish();
    expect(router.history.location.pathname).toBe("/slow");
    expect(closed).toEqual(["sample"]);
    expect(screen.getByText("mine を開いた")).toBeTruthy();
});

it("定跡の画面から別の定跡の履歴へ移ったら、開き始めるまで一覧を見せない", async () => {
    const { start, finish, visit } = await show();
    await start(MINE);
    await finish();
    const read = holdRecent();
    await visit("/book?book=sample");
    expect(screen.getByText("着いたばかり")).toBeTruthy();
    await read();
    expect(screen.getByText("開いている")).toBeTruthy();
});

it("消した定跡の履歴に着いたと知らせた後、入口へ移ったら、知らせを残さない", async () => {
    const { visit } = await show();
    await visit("/book?book=gone");
    expect(screen.getByText("missing")).toBeTruthy();
    await visit("/book");
    expect(screen.getByText("開く前")).toBeTruthy();
});

it("同じ画面のまま開き直したら、引き継ぐ物を渡し、別の定跡を開いたら渡さない", async () => {
    const { start, finish } = await show();
    await start(MINE);
    await finish();
    const start0 = startView(hirateLine());
    const { view: placing } = setPanel(start0, "place");
    const work = { view: placing, image: null } as Carried;
    const carry = vi.fn(() => work);
    await start(MINE, { view: start0, carry });
    // 開き直す間も、前の画面で動かせる。
    expect(carry).not.toHaveBeenCalled();
    await finish();
    expect(page.work).toBe(work);
    expect(page.panel).toBe("place");
    page.left = work;
    await start(SAMPLE);
    await finish();
    expect(page.work).toBeUndefined();
});

it("一覧へ離れてから戻ったら、開き直しで引き継いだ物でなく、離れたときの物を渡す", async () => {
    const { start, finish, close, go } = await show();
    await start(MINE);
    await finish();
    const view = startView(hirateLine());
    const work = { view, image: null } as Carried;
    await start(MINE, { view, carry: () => work });
    await finish();
    expect(page.work).toBe(work);
    page.left = { ...work };
    await close();
    await go("back");
    expect(screen.getByText("mine を開いた")).toBeTruthy();
    expect(page.work).toBe(page.left);
    // 画面の中から開いたときは、前に離れたときの古い盤を出さない。
    await start(MINE);
    await finish();
    expect(page.work).toBeUndefined();
});

it("一覧へ離れてから同じ定跡で何を開いても、並べかけの盤と画像を渡し、別の定跡には渡さない", async () => {
    const { start, finish, close } = await show();
    const { view } = setPanel(startView(hirateLine()), "place");
    /** `work` を持って一覧へ離れ、次を開く。省くと、渡された物をそのまま持って離れる。 */
    const next = async (source: BookSource, options?: OpenOptions, work = page.work) => {
        page.left = work;
        await close();
        await start(source, options);
        await finish();
        return page.work;
    };
    await start(SAMPLE, { view });
    await finish();
    expect(page.work).toBeUndefined();
    const now = withBoard(NOT_PLACED, HIRATE_PLACEMENT);
    const sources = new Map([["found", { placing: now, before: view }]]);
    const image = { id: "board", file: new File([], "board.png"), unread: true };
    const similar = { at: HIRATE, asked: true, stopped: false };
    const work: typeof page.left = { boards: { now, sources }, image, similar, flipped: true };
    const kept = () => [boardOf(page.work?.boards.now ?? NOT_PLACED), page.work?.boards.sources];
    const first = await next(SAMPLE, undefined, work);
    expect(first).toMatchObject({ image, similar: null });
    expect(kept()).toEqual([HIRATE_PLACEMENT, sources]);
    await expect(next(SAMPLE, { view })).resolves.toMatchObject({ image, similar: null });
    expect(kept()).toEqual([HIRATE_PLACEMENT, sources]);
    // 前の画像より、渡した画像を先に出す。
    const file = new File([], "next.png");
    await expect(next(SAMPLE, { given: file })).resolves.toMatchObject({ image: { file } });
    expect(page.image).toBe(page.work?.image?.id);
    await expect(next(SAMPLE)).resolves.toMatchObject({ image: { file } });
    expect(kept()).toEqual([HIRATE_PLACEMENT, sources]);
    // 付属の定跡で並べた盤は手元の定跡に、手元の定跡で並べた盤は付属の定跡に渡さない。
    await expect(next(MINE, { view })).resolves.toBeUndefined();
    const back = await next(SAMPLE, { view }, work);
    // 別の定跡を挟んでも、付属の定跡で離れたときの物を出す。
    expect(back?.image?.file).toBe(file);
    // 別の定跡の画面の中から開いても同じ。
    page.left = undefined;
    await start(MINE);
    await finish();
    expect(page.work?.image).toBe(image);
});

it.each([
    { board: "駒のある盤", placement: HIRATE_PLACEMENT, flipped: true },
    { board: "空の盤", placement: null, flipped: false },
])("一覧から $board の続きを並べると、盤の向きは $flipped", async ({ placement, flipped }) => {
    const { start, finish, close } = await show();
    const { view } = setPanel(startView(hirateLine()), "place");
    await start(MINE, { view });
    await finish();
    const now = placement ? withBoard(NOT_PLACED, placement) : NOT_PLACED;
    const boards = { now, sources: new Map() };
    page.left = { boards, image: null, similar: null, flipped: true };
    await close();
    await start(MINE, { view });
    await finish();
    expect(page.panel).toBe("place");
    expect(page.flipped).toBe(flipped);
    // 並べる欄で始めないなら、並べていたときの向きにしない。
    await close();
    await start(MINE);
    await finish();
    expect(page.flipped).toBe(false);
});

it("アプリの別の画面から戻ったら、並べかけの盤と画像と見ていた欄を残し、読み込み直したら残さない", async () => {
    const { router, start, finish, go, visit } = await show();
    await start(MINE);
    await finish();
    const { view } = setPanel(startView(hirateLine()), "place");
    const book = { id: "mine", view, opensPanel: true };
    const seen = () => router.history.location.state.book;
    router.history.replace("/book?book=mine", { book } as never);
    const boards = { now: withBoard(NOT_PLACED, HIRATE_PLACEMENT), sources: new Map() };
    const image = { id: "board", file: new File([], "board.png"), unread: true };
    page.left = { boards, image, similar: null, flipped: false };
    await visit("/studies");
    expect(screen.getByText("研究ノート")).toBeTruthy();
    await go("back");
    await finish();
    expect(screen.getByText("mine を開いた")).toBeTruthy();
    expect(page.panel).toBe("place");
    expect(boardOf(page.work?.boards.now ?? NOT_PLACED)).toEqual(HIRATE_PLACEMENT);
    expect(page.work?.image).toBe(image);
    // 欄を閉じると、欄を開く前へ戻れる。
    expect(seen()?.opensPanel).toBe(true);

    await visit("/studies");
    page.client = { ...page.client };
    await go("back");
    await finish();
    expect(page.work).toBeUndefined();
    expect(page.panel).not.toBe("place");
});

describe("駒を並べたまま、アプリの別の画面へ移る", () => {
    const placing = setPanel(startView(hirateLine()), "place").view;
    const boards = { now: withBoard(NOT_PLACED, HIRATE_PLACEMENT), sources: new Map() };
    const boardsOnly: ViewerWork = { boards, image: null, similar: null, flipped: false };

    async function leaveWhilePlacing(before?: (history: RouterHistory) => void) {
        const shown = await show();
        const { router, start, finish, visit } = shown;
        await start(MINE);
        await finish();
        before?.(router.history);
        const book = { id: "mine", view: placing };
        router.history.push("/book?book=mine", { book } as never);
        page.left = boardsOnly;
        await visit("/studies");
        return shown;
    }

    it.each(["ask", "choose"])(
        "戻るのに押す操作が要る定跡 (%s) でも、開いた後は離れたときのまま出す",
        async (access) => {
            const { start, finish, go } = await leaveWhilePlacing();
            page.client.recent = async () => [
                { id: "mine", access, last: null, earlier: [] } as unknown as RecentBook,
            ];
            await go("back");
            const { view, returns } = page.asking ?? page.failure ?? {};
            expect(view?.panel).not.toBe("place");
            await start(MINE, { view, returns });
            await finish();
            expect(page.panel).toBe("place");
            expect(boardOf(page.work?.boards.now ?? NOT_PLACED)).toEqual(HIRATE_PLACEMENT);
        },
    );

    it("許可を待つ間にもう一度戻ったら、札の指す所も移り、開いた所と食い違わない", async () => {
        const { start, finish, go } = await leaveWhilePlacing((history) => {
            const view = startView(sampleLine("yokofudori"), 3);
            history.replace("/book?book=mine", { book: { id: "mine", view } } as never);
        });
        page.client.recent = async () => [
            { id: "mine", access: "ask", last: null, earlier: [] } as unknown as RecentBook,
        ];
        await go("back");
        expect(page.asking?.view?.ply).toBe(0);
        const read = holdRecent();
        await go("back");
        // 読み直す間も、この定跡の札を先頭に出しておく。
        expect(page.asking).toMatchObject({ id: "mine", view: { ply: 3 } });
        await read();
        expect(page.asking?.view?.ply).toBe(3);
        await start(MINE, page.asking ?? {});
        await finish();
        expect(screen.getByText("3 手目から")).toBeTruthy();
    });

    it("履歴を移って読み直している間に別の定跡を選んだら、選んだ方を開く", async () => {
        const { start, finish, go } = await leaveWhilePlacing();
        const { recent } = page.client;
        const read = holdRecent();
        await go("back");
        page.client.recent = recent;
        await start(SAMPLE);
        await read();
        await finish();
        expect(screen.getByText("sample を開いた")).toBeTruthy();
    });

    it("許可を待つ札は、ほかの定跡を開く間も、開けなかった後も残し、その定跡を開けなければ外す", async () => {
        const { start, go } = await leaveWhilePlacing();
        page.client.recent = async () => [
            { id: "mine", access: "ask", last: null, earlier: [] } as unknown as RecentBook,
        ];
        await go("back");
        const { asking } = page;
        expect(asking?.id).toBe("mine");
        await start(SAMPLE);
        expect(screen.getByText("開いている")).toBeTruthy();
        expect(page.asking).toBe(asking);
        page.client.open = failsWith("notBook");
        await start(SAMPLE);
        expect(page.failure?.source).toEqual(SAMPLE);
        expect(page.asking).toBe(asking);
        page.client.open = failsWith("permission");
        await start(MINE, asking ?? {});
        expect(page.failure?.source).toEqual(MINE);
        expect(page.asking).toBeNull();
        // 着いた所の札を出したら、前の失敗は残さない。
        await go("back");
        expect([page.asking?.id, page.failure]).toEqual(["mine", null]);
    });

    it("許可を待つ間に選び直しが要る形へ替わったら、許可を待つ札を残さない", async () => {
        const { go } = await leaveWhilePlacing();
        const found = (access: string) => async () => [
            { id: "mine", access, last: null, earlier: [] } as unknown as RecentBook,
        ];
        page.client.recent = found("ask");
        await go("back");
        expect(page.asking).not.toBeNull();
        page.client.recent = found("choose");
        await go("back");
        expect([page.asking, page.failure?.code]).toEqual([null, "permission"]);
    });

    it("許可を待つ札から別の所を開いている間に、もう一度戻ったら、開くのをやめ、履歴を書き替えない", async () => {
        const { router, start, finish, go } = await leaveWhilePlacing();
        page.client.recent = async () => [
            { id: "mine", access: "ask", last: null, earlier: [] } as unknown as RecentBook,
        ];
        await go("back");
        await start(MINE, { fromStart: true });
        const { state } = router.history.location;
        const before = state.__TSR_index;
        // 重ねた欄が戻るを止めたときのように、知らせだけが来た。
        await act(async () => router.history.replace("/book?book=mine", state));
        expect(waiting.at(-1)?.signal?.aborted).toBe(false);
        await go("back");
        expect(router.history.location.state.__TSR_index).toBe(before - 1);
        expect(waiting.at(-1)?.signal?.aborted).toBe(true);
        await finish();
        expect(screen.getByText("開く前")).toBeTruthy();
        expect(page.asking).toMatchObject({ id: "mine", returns: true });
    });

    it("離れている間に中身の替わったファイルには、前の盤を渡さない", async () => {
        const { go } = await leaveWhilePlacing();
        const { book } = createTestBook({ "": "2g2f:44" });
        page.client.open = async () => ({ ...book, id: "replaced" });
        await go("back");
        expect(screen.getByText("replaced を開いた")).toBeTruthy();
        expect(page.work).toBeUndefined();
        expect(page.panel).not.toBe("place");
    });

    it.each(["place", "cut", "added", "analyze"] as const)(
        "戻って別の定跡のファイルを選び直したら、その定跡で並べていた盤を残し、前の定跡の欄 (%s) は開かない",
        async (panel) => {
            const { router, start, finish, go } = await leaveWhilePlacing();
            const { book } = createTestBook({ "": "2g2f:44" });
            const { view: seen } = setPanel(startView(hirateLine()), panel);
            router.history.push("/book?book=other", { book: { id: "other", view: seen } } as never);
            page.client.recent = async () => [
                { id: "other", access: "choose", last: null, earlier: [] } as unknown as RecentBook,
            ];
            await go("back");
            await go("forward");
            const { view, returns } = page.failure ?? {};
            expect(returns).toBe(true);
            page.client.open = async () => ({ ...book, id: "mine" });
            await start({ kind: "recent", id: "other" }, { view, returns });
            await finish();
            expect(screen.getByText("mine を開いた")).toBeTruthy();
            expect(page.panel).toBe("moves");
            expect(boardOf(page.work?.boards.now ?? NOT_PLACED)).toEqual(HIRATE_PLACEMENT);
        },
    );

    it("違うファイルを選んだ後に戻って選び直しても、並べかけの盤が残る", async () => {
        const { start, finish, go } = await leaveWhilePlacing();
        const { book } = createTestBook({ "": "2g2f:44" });
        const { open } = page.client;
        page.client.recent = async () => [
            { id: "mine", access: "choose", last: null, earlier: [] } as unknown as RecentBook,
        ];
        await go("back");
        page.client.open = async () => ({ ...book, id: "wrong" });
        await start(MINE, page.failure ?? {});
        expect(screen.getByText("wrong を開いた")).toBeTruthy();
        expect(page.work).toBeUndefined();
        page.left = { ...boardsOnly, boards: { now: NOT_PLACED, sources: new Map() } };
        await go("back");
        page.client.open = open;
        await start(MINE, page.failure ?? {});
        await finish();
        expect(screen.getByText("mine を開いた")).toBeTruthy();
        expect(boardOf(page.work?.boards.now ?? NOT_PLACED)).toEqual(HIRATE_PLACEMENT);
    });

    it("戻って開いている間にもう一度戻ったら、着いた所の画面を出し、履歴も書き替えない", async () => {
        const { router, finish, go } = await leaveWhilePlacing();
        const read = holdRecent();
        await go("back");
        // 何を出すかが決まるまで、一覧を見せない。
        expect(screen.getByText("着いたばかり")).toBeTruthy();
        await read();
        expect(screen.getByText("開いている")).toBeTruthy();
        const readAgain = holdRecent();
        await go("back");
        expect(waiting.map(({ signal }) => signal?.aborted)).toEqual([true]);
        expect(screen.getByText("開いている")).toBeTruthy();
        await readAgain();
        await finish();
        expect(page.panel).toBe("moves");
        expect(router.history.location.state.book?.view.panel).toBe("moves");
        await go("forward");
        expect(router.history.location.state.book?.view.panel).toBe("place");
    });

    it("戻って開いている間にもう一度戻り、開けなかったら、着いた所を指す", async () => {
        const { go } = await leaveWhilePlacing((history) => {
            const view = startView(sampleLine("yokofudori"), 3);
            history.replace("/book?book=mine", { book: { id: "mine", view } } as never);
        });
        await go("back");
        page.client.open = failsWith("permission");
        await go("back");
        expect(page.failure).toMatchObject({ code: "permission", view: { ply: 3 } });
    });
});

it("一覧から欄を開いて始めたら、その印を見方に付け、開き直しで引き継いだ見方には付けない", async () => {
    const { router, start, finish, close } = await show();
    const { view } = setPanel(startView(hirateLine()), "place");
    const seen = () => router.history.location.state.book?.view.startsInPanel;
    await start(MINE, { view });
    await finish();
    expect(seen()).toBe(true);
    await close();
    await start(MINE);
    await finish();
    expect(seen()).toBe(false);
    const work = { view, image: null } as Carried;
    await start(MINE, { view, carry: () => work });
    await finish();
    expect(page.panel).toBe("place");
    expect(seen()).toBeUndefined();
});

it("一覧から欄を開いただけでは、前に見ていた所を「続きから」に残したままにする", async () => {
    const { start, finish, close } = await show();
    await start(SAMPLE, { view: startView(sampleLine("yagura"), 4) });
    await finish();
    expect(remembered.map(({ ply }) => ply)).toEqual([4]);
    await close();
    const { view } = setPanel(startView(hirateLine()), "place");
    await start(SAMPLE, { view });
    await finish();
    expect(page.panel).toBe("place");
    await close();
    await start(SAMPLE, { given: new File(["png"], "board.png") });
    await finish();
    expect(page.panel).toBe("image");
    expect(remembered).toHaveLength(1);
});

it("欄を開いたまま同じ定跡を開き直しても、その欄を開いて積んだ履歴の印を残す", async () => {
    const { router, start, finish } = await show();
    await start(MINE);
    await finish();
    const { view } = setPanel(startView(hirateLine()), "place");
    const seen = () => router.history.location.state.book;
    const reopen = async (next: BookView) => {
        const work = { view: next, image: null } as Carried;
        await start(MINE, { view: next, carry: () => work });
        await finish();
    };
    await reopen(view);
    expect(seen()?.opensPanel).toBeUndefined();
    const book = { id: "mine", view, opensPanel: true };
    router.history.replace("/book?book=mine", { book } as never);
    await reopen(view);
    expect(seen()?.opensPanel).toBe(true);
    // 開き直す間に欄を閉じた。
    await reopen(startView(hirateLine()));
    expect(seen()?.opensPanel).toBeUndefined();
});

it("一覧へ戻って同じ定跡を開き直しても、戻ると一覧に戻る", async () => {
    const { start, finish, close, go } = await show();
    await start(SAMPLE);
    await finish();
    await close();
    expect(screen.getByText("開く前")).toBeTruthy();
    await start(SAMPLE);
    await finish();
    expect(screen.getByText("sample を開いた")).toBeTruthy();
    await go("back");
    expect(screen.getByText("開く前")).toBeTruthy();
});

it("戻って取り直している途中で進むと、後から替わらない", async () => {
    const { router, start, finish, go } = await show();
    await start(SAMPLE);
    await finish();
    await start(MINE);
    await finish();
    expect(screen.getByText("mine を開いた")).toBeTruthy();

    await go("back");
    expect(waiting.map(({ id }) => id)).toEqual(["sample"]);
    await go("forward");
    expect(waiting[0].signal?.aborted).toBe(true);
    await finish();
    expect(screen.getByText("mine を開いた")).toBeTruthy();
    expect(router.state.location.search).toMatchObject({ book: "mine" });
});

it.each([
    { code: "crashed", stale: true, shown: "outdated" },
    { code: "crashed", stale: false, shown: "crashed" },
    { code: "notBook", stale: true, shown: "notBook" },
] as const)(
    "版が替わったか ($stale) は、部品が動かなかったときだけ確かめる ($code)",
    async ({ code, stale, shown }) => {
        isOutdated.mockResolvedValueOnce(stale);
        page.client.open = async () => {
            throw Object.assign(new Error(code), { name: "BookError", code });
        };
        const { start } = await show();
        await start(MINE);
        expect(screen.getByText(shown)).toBeTruthy();
        isOutdated.mockReset().mockResolvedValue(false);
    },
);

it("書き出しの途中で別の定跡を開くときは 1 度だけ尋ね、開けてから止める", async () => {
    const { start, finish } = await show();
    await start(MINE);
    await finish();
    const cancel = vi.fn();
    const book = page.book as OpenBook;
    book.startExport = () =>
        ({
            result: new Promise(() => {}),
            onProgress: () => () => undefined,
            cancel,
        }) as ExportJob;
    void exportStoreOf(book, page.client as BookClient).start();

    vi.mocked(confirmDialog).mockResolvedValueOnce(false);
    await start(SAMPLE);
    expect(waiting).toHaveLength(0);

    vi.mocked(confirmDialog).mockResolvedValueOnce(true);
    await start(SAMPLE);
    expect(cancel).not.toHaveBeenCalled();
    await finish();
    expect(cancel).toHaveBeenCalled();
    expect(screen.getByText("sample を開いた")).toBeTruthy();
    expect(confirmDialog).toHaveBeenCalledTimes(2);
});

it("開いている間に、いまの定跡で失うものが増えたら、替える直前に尋ねる", async () => {
    const { start, finish } = await show();
    let notify = () => {};
    const { book, setState } = createTestBook({ "": "2g2f:44" });
    page.client.open = async () => ({ ...book, id: "mine" });
    await start(MINE);
    const close = vi.fn();
    page.client.open = () =>
        new Promise((resolve) => {
            notify = () => resolve({ ...createTestBook({}).book, close });
        });
    vi.mocked(confirmDialog).mockReset().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await start(SAMPLE);
    expect(confirmDialog).not.toHaveBeenCalled();
    setState({ additions: { ...book.getState().additions, unkept: true } });
    notify();
    await finish();
    expect(confirmDialog).toHaveBeenCalledTimes(1);
    expect(screen.getByText("mine を開いた")).toBeTruthy();
    expect(close).toHaveBeenCalled();

    await start(SAMPLE);
    notify();
    await finish();
    expect(confirmDialog).toHaveBeenCalledTimes(2);
    expect(screen.getByText("sample を開いた")).toBeTruthy();
});

describe("残せていない足した手がある定跡から離れる", () => {
    async function leaving() {
        const shown = await show();
        const { book, setState } = createTestBook({ "": "2g2f:44" });
        const { open } = page.client;
        page.client.open = async () => ({ ...book, id: "mine" });
        await shown.start(MINE);
        page.client.open = open;
        const change = (id: string) => {
            const additions = {
                ...book.getState().additions,
                groups: [testGroup({ id, steps: [] })],
            };
            act(() => setState({ additions: { ...additions, unkept: true } }));
        };
        change("a");
        vi.mocked(confirmDialog).mockReset().mockResolvedValue(true);
        return { ...shown, change };
    }

    it("離れてよいと答えたら、移った先の定跡を開くときに、もう尋ねない", async () => {
        const { finish, visit } = await leaving();
        await visit("/book?book=sample");
        await finish();
        expect(screen.getByText("sample を開いた")).toBeTruthy();
        expect(confirmDialog).toHaveBeenCalledTimes(1);
    });

    it("開く前の画面へ離れた後に別の定跡を開くときも、もう尋ねない", async () => {
        const { start, finish, close } = await leaving();
        await close();
        await start(SAMPLE);
        await finish();
        expect(screen.getByText("sample を開いた")).toBeTruthy();
        expect(confirmDialog).toHaveBeenCalledTimes(1);
    });

    it("離れた後に失うものが替わったら、尋ね直す", async () => {
        const { start, close, change } = await leaving();
        await close();
        change("b");
        await start(SAMPLE);
        expect(confirmDialog).toHaveBeenCalledTimes(2);
    });

    /** 尋ねている間に `move` をしてから、離れてよいか (`isLeaving`) を答える。 */
    async function answersAfter(
        { start, finish }: Awaited<ReturnType<typeof show>>,
        move: () => Promise<void>,
        source = SAMPLE,
        isLeaving = true,
    ) {
        const answers: ((isLeaving: boolean) => void)[] = [];
        vi.mocked(confirmDialog).mockImplementation(
            () => new Promise((resolve) => answers.push(resolve)),
        );
        await start(source);
        await move();
        await act(async () => {
            for (const answer of answers) answer(isLeaving);
        });
        await finish();
    }

    it.each([
        { to: "アプリの別の画面", at: "studies", shown: "研究ノート" },
        { to: "元の定跡", at: "back", shown: "mine を開いた" },
    ])("尋ねている間に $to へ移ったら、離れてよいと答えても、移った先のままにする", async (row) => {
        const { change, ...page } = await leaving();
        await page.close();
        change("b");
        await answersAfter(page, () =>
            row.at === "back" ? page.go("back") : page.visit("/studies"),
        );
        expect(screen.getByText(row.shown)).toBeTruthy();
    });

    it("尋ねている間に、欄を閉じて履歴が戻っただけなら、離れてよいと答えた後に開く", async () => {
        const page = await leaving();
        const book = { id: "mine", view: setPanel(startView(hirateLine()), "cut").view };
        await act(async () => page.router.history.push("/book?book=mine", { book } as never));
        await answersAfter(page, () => page.go("back"));
        expect(screen.getByText("sample を開いた")).toBeTruthy();
    });

    it("尋ねている間に選び直したら、後から選んだ方だけを開く", async () => {
        const screenOf = await leaving();
        const open = vi.spyOn(page.client, "open");
        const file: BookSource = { kind: "file", file: new File([], "b.db") };
        await answersAfter(screenOf, () => screenOf.start(file));
        expect(open.mock.calls.map(([source]) => source)).toEqual([file]);
    });

    it("尋ねている間に選び直しても、とどまると答えたら、どちらも開かない", async () => {
        const screenOf = await leaving();
        const open = vi.spyOn(page.client, "open");
        const file: BookSource = { kind: "file", file: new File([], "b.db") };
        await answersAfter(screenOf, () => screenOf.start(file), SAMPLE, false);
        expect(open).not.toHaveBeenCalled();
        expect(screen.getByText("mine を開いた")).toBeTruthy();
    });

    it("着いた所を読んでいる間に選んだら、離れてよいと答えた後に、選んだ方だけを開く", async () => {
        const { change, ...screenOf } = await leaving();
        await screenOf.close();
        change("b");
        const read = holdRecent();
        await screenOf.visit("/book?book=sample");
        const open = vi.spyOn(page.client, "open");
        const file: BookSource = { kind: "file", file: new File([], "b.db") };
        await answersAfter(screenOf, read, file);
        expect(open.mock.calls.map(([source]) => source)).toEqual([file]);
    });

    it("戻って見直した後は、また尋ねる", async () => {
        const { start, close, go } = await leaving();
        await close();
        await go("back");
        expect(screen.getByText("mine を開いた")).toBeTruthy();
        await start(SAMPLE);
        expect(confirmDialog).toHaveBeenCalledTimes(2);
    });
});

it("読み込み直すと、離れる直前に送った所から始める", async () => {
    const line = { start: HIRATE, startPly: 0, moves: ["2g2f", "8c8d", "2f2e"] };
    const { finish } = await show((history) => {
        history.replace("/book?book=mine", {
            book: { id: "mine", view: startView(line, 3) },
        } as never);
        history.flush();
        keepUnsaved(history.location.state, startView(line, 1));
    });
    await finish();
    expect(screen.getByText("1 手目から")).toBeTruthy();
});

describe("URL を直接開く", () => {
    const yagura = sampleLine("yagura").moves.join(" ");

    async function visit(search: string) {
        const { book, remembered } = createTestBook({
            "": "2g2f:44",
            "2g2f": "8c8d:38",
            [yagura]: "3i4h:20",
        });
        page.client.open = async () => ({ ...book, id: "sample" });
        page.client.recent = async () => [];
        const { router } = await show((history) => {
            history.replace(`/book?book=sample&${search}`);
            history.flush();
        });
        await screen.findByText("sample を開いた");
        return { search: router.state.location.search, seen: remembered.at(-1) };
    }

    it("初めての見本でも、欄と手数を保つ", async () => {
        const { search } = await visit("view=cut&ply=0");
        expect(search).toEqual({ book: "sample", ply: 0, view: "cut" });
        expect(page.panel).toBe("cut");
    });

    it("戦型の手順より先の手数は、1 位の手で続けた先を開き、着いた手順を URL に書く", async () => {
        const { search } = await visit("opening=yagura&ply=11&view=cut");
        expect(search).toEqual({
            book: "sample",
            opening: "yagura",
            moves: [...sampleLine("yagura").moves, "3i4h"].join("."),
            ply: 11,
            view: "cut",
        });
        screen.getByText("11 手目から");
        // 書いた URL からも、同じ局面が開く。
        const written = new URLSearchParams(search as Record<string, string>);
        written.delete("book");
        cleanup();
        const again = await visit(written.toString());
        expect(again.search).toEqual(search);
        screen.getByText("11 手目から");
    });

    it("手順の途中の局面も、先の手を落とさずに開く", async () => {
        const { seen } = await visit("moves=2g2f.8c8d&ply=1");
        screen.getByText("1 手目から");
        expect(seen).toMatchObject({ ply: 1, line: { moves: ["2g2f", "8c8d"] } });
    });

    it("続きが無ければ、手順の終わりを開く", async () => {
        await visit("ply=40");
        screen.getByText("2 手目から");
    });

    it("読めない手があれば、読めた所までを開いて、そう知らせる", async () => {
        await visit("moves=2g2f.8c8d.9z9z.2f2e&ply=4");
        screen.getByText("2 手目から");
        expect(page.screen).toMatchObject({
            after: { given: { message: "リンクが壊れているので、2手目までを開きました" } },
        });
    });
});

describe("手元の定跡と、渡された棋譜", () => {
    const line = { start: HIRATE, startPly: 0, moves: ["2g2f", "8c8d", "2f2e"] };
    const kifu = { ...openLine(startView(line), line, "kifu", { ply: 2 }).view, given: "k1" };
    const mine = (part: object = {}) =>
        [
            { id: "mine", access: "ready", last: null, earlier: [], ...part },
        ] as unknown as RecentBook[];
    const visit = (search: string) =>
        show((history) => {
            history.replace(`/book?${search}`);
            history.flush();
        });

    it("手元の定跡の URL には、手順も手数も書かない", async () => {
        const last = { line, ply: 3, view: startView(line, 3) };
        page.client.recent = async () => mine({ last });
        const { router, finish } = await visit("book=mine");
        await finish();
        screen.getByText("3 手目から");
        expect(router.state.location.href).toBe("/book?book=mine");
    });

    it("別のタブで開いても、印の棋譜を、見ていた手数で開く", async () => {
        const last = seenPlace(startView(line, 1));
        page.client.recent = async () => mine({ last, earlier: [seenPlace(kifu)] });
        const { router, finish } = await visit("book=mine&given=k1");
        await finish();
        screen.getByText("2 手目から");
        expect(router.state.location.href).toBe("/book?book=mine&given=k1");
    });

    it("印の棋譜が残っていなければ、別の局面を開かない", async () => {
        page.client.recent = async () => mine();
        await visit("book=mine&given=k1");
        screen.getByText("forgotten");
        expect(waiting).toHaveLength(0);
    });
});

it("初めて開く定跡は、一本道の間をとばして、手の分かれる局面から始める", async () => {
    const { book } = createTestBook({ "": "2g2f:44", "2g2f": "8c8d:38 3c3d:40" });
    page.client.open = async () => ({
        ...book,
        id: "mine",
        opening: async () => ({ start: HIRATE, startPly: 0, moves: ["2g2f"] }),
    });
    const { start } = await show();
    await start(MINE);
    screen.getByText("1 手目から");
});

it.each([
    { made: undefined, unstored: null, offersStore: true },
    { made: true, unstored: "選んだ.db", offersStore: false },
])(
    "見ていた続きを選んで開くファイルを、画面で作ったファイル ($made) と取り違えない",
    async ({ made, unstored, offersStore }) => {
        const { book } = createTestBook({ "": "2g2f:44" });
        page.client.recent = async () => [];
        page.client.open = async () => ({ ...book, id: "mine", reopenable: false });
        const { start } = await show();
        const file = new File([], "選んだ.db");
        await start({ kind: "file", file }, { view: startView(hirateLine()), made });
        const { after } = page.screen;
        expect(after?.unstored?.name ?? null).toBe(unstored);
        expect(after?.offersStore).toBe(offersStore);
    },
);

it("取得できなかった見本を開き直しても、URL の欄と手数を保つ", async () => {
    const { book } = createTestBook({ "": "2g2f:44" });
    page.client.open = vi
        .fn()
        .mockRejectedValueOnce(Object.assign(new Error(), { name: "BookError", code: "network" }))
        .mockResolvedValue({ ...book, id: "sample" });
    const { start } = await show((history) => {
        history.replace("/book?book=sample&view=cut&ply=1");
        history.flush();
    });
    await screen.findByText("network");
    await start(SAMPLE, { link: page.failure?.link });
    screen.getByText("1 手目から");
    expect(page.panel).toBe("cut");
});

/** 研究ノートの画面から、棋譜を渡して移ってくる。 */
const handed = (handoff: Partial<BookHandoff> = {}) =>
    show((history) => {
        const names: [string, string] = ["甲", "乙"];
        const moves = ["2g2f", "8c8d", "2f2e"];
        history.replace("/studies");
        history.flush();
        history.push("/book", {
            bookHandoff: { sfen: `${HIRATE} 1`, moves, ply: 2, names, ...handoff },
            bookOrigin: { screen: "study", index: 0 },
        } as never);
        history.flush();
    });

it.each([
    { last: "mine", books: ["mine", "sample"] },
    { last: "sample", books: ["sample", "mine"] },
    { last: "sample", books: [] },
])(
    "渡された棋譜を、最後に開いた定跡 ($books) で見ていた局面のまま開く",
    async ({ last, books }) => {
        page.client.recent = async () =>
            books.map((id) => ({ id, access: "ready", last: null }) as unknown as RecentBook);
        const { router, finish, go } = await handed();
        expect(waiting.map(({ id }) => id)).toEqual([last]);
        await finish();
        expect(screen.getByText(`${last} を開いた`)).toBeTruthy();
        expect(screen.getByText("2 手目から")).toBeTruthy();
        // 渡された棋譜の手順は、端末の外に残る URL に書かない。
        expect(router.state.location.search).toEqual({
            book: last,
            given: expect.stringMatching(/^[0-9a-f]{16}$/),
        });
        await go("back");
        expect(screen.getByText("研究ノート")).toBeTruthy();
    },
);

it("付属の定跡で欄を開いただけなら、渡された棋譜は、その前に見ていた定跡で開く", async () => {
    const unseen = { id: "sample", access: "ready", last: null, earlier: [], addedMoves: 0 };
    const mine = { ...unseen, id: "mine" };
    page.client.recent = async () => [unseen, mine] as unknown as RecentBook[];
    await handed();
    expect(waiting.map(({ id }) => id)).toEqual(["mine"]);
});

it("選び直しが要る定跡なら、選んだ後に渡された棋譜で開き、戻ると元の画面へ戻る", async () => {
    page.client.recent = async () => [
        { id: "mine", access: "choose", last: null, earlier: [] } as unknown as RecentBook,
    ];
    const { start, finish, go } = await handed();
    expect(waiting).toHaveLength(0);
    expect(screen.getByText("permission")).toBeTruthy();
    expect(page.failure?.source).toEqual(MINE);
    await start(MINE, { given: page.failure?.given });
    await finish();
    expect(screen.getByText("2 手目から")).toBeTruthy();
    await go("back");
    expect(screen.getByText("研究ノート")).toBeTruthy();
});

it("別の定跡を開いた後も、来た画面へ 1 回で戻る", async () => {
    const { start, finish, close, leave } = await handed();
    await finish();
    await close();
    await start(SAMPLE);
    await finish();
    expect(screen.getByText("sample を開いた")).toBeTruthy();
    await leave();
    expect(screen.getByText("研究ノート")).toBeTruthy();
});

it("ファイルを読む許可が要る定跡は、失敗にせず、押すまで待って渡された棋譜で開く", async () => {
    page.client.recent = async () => [
        { id: "mine", access: "ask", last: null, earlier: [] } as unknown as RecentBook,
    ];
    const { start, finish, close, visit, go } = await handed();
    expect(waiting).toHaveLength(0);
    expect(screen.getByText("開く前")).toBeTruthy();
    expect(page.asking).toMatchObject({ id: "mine", given: { ply: 2 } });
    const { given } = page.asking ?? {};
    // 棋譜の無い入口へ移ったら、渡された棋譜で待つ札を残さない。
    await visit("/book");
    expect(page.asking).toBeNull();
    await go("back");
    expect(page.asking?.given).toEqual(given);
    await start(MINE, { given });
    await finish();
    expect(screen.getByText("2 手目から")).toBeTruthy();
    await close();
    expect(page.asking).toBeNull();
});

it("足した手を書く権利は、この定跡を見ている間だけ持つ", async () => {
    const { start, finish, go, close } = await show();
    await start(MINE);
    await finish();
    const setShown = vi.spyOn(page.book as OpenBook, "setShown");
    await close();
    expect(setShown).toHaveBeenLastCalledWith(false);
    await go("back");
    expect(setShown).toHaveBeenLastCalledWith(true);
});

it("渡された局面を定跡で引けなければ、そう出して開かない", async () => {
    await handed({ sfen: "9/9/9/9/9/9/9/9/4K4 b - 1", moves: [], ply: 0 });
    expect(screen.getByText("unreadable")).toBeTruthy();
    expect(waiting).toHaveLength(0);
});
