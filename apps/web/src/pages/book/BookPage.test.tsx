import type { BookClient, BookSource, OpenBook, RecentBook } from "@shogi/book-client";
import {
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter,
    type RouterHistory,
    RouterProvider,
} from "@tanstack/react-router";
import { act, render, screen } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import BookPage, { type OpenOptions } from "./BookPage";
import { createTestBook, HIRATE } from "./book-test-support";
import { keepUnsaved } from "./unsaved";
import { type BookView, startView } from "./view";

interface Screen {
    onOpen: (source: BookSource, options?: OpenOptions) => void;
    onClose: () => void;
}
const page = vi.hoisted(() => ({
    client: {} as Partial<BookClient>,
    screen: {} as Partial<Screen>,
}));
vi.mock("./client", () => ({ bookClient: () => page.client }));
vi.mock("./viewer/BookViewer", () => ({
    BookViewer: ({ book, initial, ...screen }: Screen & { book: OpenBook; initial: BookView }) => {
        page.screen = screen;
        return (
            <>
                <p>{`${book.id} を開いた`}</p>
                <p>{`${initial.ply} 手目から`}</p>
            </>
        );
    },
}));
vi.mock("./open/OpenScreen", () => ({
    OpenScreen: ({ opening, ...screen }: Screen & { opening: object | null }) => {
        page.screen = screen;
        return <p>{opening ? "開いている" : "開く前"}</p>;
    },
}));

const SAMPLE: BookSource = { kind: "sample", url: "/book/sample.ybb.gz" };
const MINE: BookSource = { kind: "recent", id: "mine" };

/** 開き終わるのを待っているもの。順に終わらせる。 */
let waiting: { id: string; signal?: AbortSignal; finish: () => void }[] = [];

beforeEach(() => {
    waiting = [];
    page.client = {
        recent: async () => [{ id: "mine", access: "ready", last: null } as unknown as RecentBook],
        open: (source, { signal } = {}) =>
            new Promise((resolve, reject) => {
                const id = source.kind === "sample" ? "sample" : "mine";
                const { book } = createTestBook({ "": "2g2f:44" });
                signal?.addEventListener("abort", () => reject(signal.reason));
                waiting.push({ id, signal, finish: () => resolve({ ...book, id }) });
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
        async start(source: BookSource) {
            page.screen.onOpen?.(source);
            await settle();
        },
        async finish() {
            waiting.pop()?.finish();
            await settle();
        },
        async go(step: "back" | "forward") {
            router.history[step]();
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

it("読み込み直すと、離れる直前に送った所から始める", async () => {
    const line = { start: HIRATE, startPly: 0, moves: ["2g2f", "8c8d", "2f2e"] };
    const { finish } = await show((history) => {
        history.replace("/book?book=mine&ply=3", {
            book: { id: "mine", view: startView(line, 3) },
        } as never);
        history.flush();
        keepUnsaved(history.location.state, startView(line, 1));
    });
    await finish();
    expect(screen.getByText("1 手目から")).toBeTruthy();
});
