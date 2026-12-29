import type { BookClient, OpenBook, PlacedResult } from "@shogi/book-client";
import {
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter,
    RouterProvider,
} from "@tanstack/react-router";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { type ComponentProps, useEffectEvent, useLayoutEffect, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { OpenFailure } from "../BookPage";
import { createTestBook, deferred, HIRATE } from "../book-test-support";
import type { AfterOpen } from "../open/afterOpen";
import { openFailure as describeFailure } from "../open/failure";
import { walkLine } from "../positions";
import { SAMPLE_ID, sampleLine } from "../sample";
import { type BookView, fromEntrance, openImage, setPanel, startView } from "../view";
import { BookViewer } from "./BookViewer";
import { useBookViewer } from "./context";

vi.mock("../../../components/PageHeader", () => ({
    PageHeader: ({ right }: { right: React.ReactNode }) => right,
}));
vi.mock("../../../components/HeaderNav", () => ({ HeaderNav: () => null }));

/** 画像の中の局面。先手が 2六歩と指した後の、後手番。 */
const PICTURED = "lnsgkgsnl/1r5b1/ppppppppp/9/9/7P1/PPPPPPP1P/1B5R1/LNSGKGSNL w -";
vi.mock("../image/ImagePanel", () => ({
    ImagePanel: () => {
        const { actions, image, setImage } = useBookViewer();
        const line = { start: PICTURED, startPly: 1, moves: [] };
        const again = () => actions.openBook({ kind: "recent", id: "" }, { keepView: true });
        const keepScroll = useEffectEvent(() => setImage((now) => now && { ...now, scroll: 120 }));
        useLayoutEffect(() => () => keepScroll(), []);
        return (
            <>
                <p>{image?.file.name}</p>
                <button type="button" onClick={() => actions.open(line, "image")}>
                    この局面を開く
                </button>
                <button type="button" onClick={again}>
                    開き直す
                </button>
            </>
        );
    },
}));

const NOTHING: AfterOpen = {
    different: false,
    inherit: null,
    unstored: null,
    offersStore: false,
    given: null,
};
const YAGURA = sampleLine("yagura");
const { book: base } = createTestBook({
    [YAGURA.moves.slice(0, 2).join(" ")]: `${YAGURA.moves[2]}:40 2g2f:30`,
    "": "2g2f:44 7g7f:40",
    "2g2f": "8c8d:38",
    "2g2f 8c8d": "2f2e:40 1g1f:30",
    "2g2f 8c8d 2f2e": "8d8e:41",
});
const book = { ...base, similar: async () => undefined };

let width = 1280;
let height = 800;
beforeEach(() => {
    width = 1280;
    height = 800;
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(() => height);
});
afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));
const pressKey = async (key: string) => {
    fireEvent.keyDown(document.body, { key });
    await settle();
};

async function show(
    initial: BookView,
    after = NOTHING,
    opened: OpenBook = book,
    origin?: { screen: "study" | "play"; index: number },
    /** 開き直したときの定跡。 */
    reopened = opened,
    /** 開き直すのにかかる時間。 */
    waits: Promise<void> = Promise.resolve(),
) {
    const rootRoute = createRootRoute();
    const onClose = vi.fn();
    let left: ComponentProps<typeof BookViewer>["work"];
    let failOpening: (failure: OpenFailure | null) => void = () => undefined;
    function Page() {
        const [openFailure, setOpenFailure] = useState<OpenFailure | null>(null);
        failOpening = setOpenFailure;
        const [{ serial, ...shown }, setShown] = useState<
            { serial: number } & Pick<
                ComponentProps<typeof BookViewer>,
                "book" | "initial" | "work"
            >
        >(() => ({
            serial: 0,
            book: opened,
            initial: history.location.state.book?.view ?? initial,
            work: left,
        }));
        return (
            <BookViewer
                key={serial}
                client={{ recent: async () => [] } as unknown as BookClient}
                {...shown}
                after={after}
                opening={null}
                openFailure={openFailure}
                onOpen={async (_, { view = initial, carry } = {}) => {
                    await waits;
                    const work = carry?.();
                    const initially = work?.view ?? view;
                    setShown({ serial: serial + 1, book: reopened, initial: initially, work });
                }}
                onClose={onClose}
                onLeave={(work) => {
                    left = work;
                }}
            />
        );
    }
    const history = createMemoryHistory({ initialEntries: ["/book"] });
    const state = { book: { id: book.id, view: initial }, bookOrigin: origin };
    history.replace("/book", state as never);
    history.flush();
    const router = createRouter({
        routeTree: rootRoute.addChildren([
            createRoute({ getParentRoute: () => rootRoute, path: "/book", component: Page }),
            createRoute({ getParentRoute: () => rootRoute, path: "/studies" }),
        ]),
        history,
    });
    await act(async () => {
        render(<RouterProvider router={router as never} />);
        await router.load();
    });
    await settle();
    return {
        router,
        onClose,
        /** 離れたときに渡したもの。 */
        left: () => left,
        failOpening: (failure: OpenFailure | null) => act(async () => failOpening(failure)),
        async go(step: "back" | "forward") {
            router.history[step]();
            await settle();
        },
        /** 別の画面へ移って、戻ってくる。 */
        async leaveAndReturn() {
            router.history.push("/studies");
            await settle();
            expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
            router.history.back();
            await settle();
        },
        async paste(text: string) {
            fireEvent.paste(document.body, { clipboardData: { getData: () => text, files: [] } });
            await settle();
        },
        async press(name: string | RegExp) {
            fireEvent.click(screen.getByRole("button", { name }));
            await settle();
        },
    };
}

const title = () => screen.getByRole("heading", { level: 1 }).textContent;
/** いまの局面の読み上げ。 */
const place = () => screen.getAllByRole("status")[0].textContent;
const lineRows = () => {
    const list = screen
        .getByRole("heading", { name: /^(棋譜|定跡の手順)$/ })
        .closest("section") as HTMLElement;
    return within(list)
        .getAllByRole("listitem")
        .map(({ textContent }) => textContent?.replace(/別の手$/, ""));
};
const kifu = (sente: string, moves: string) => `先手：${sente}\n後手：乙\n手合割：平手\n${moves}`;
const FIRST = kifu("甲", "1 ２六歩(27)\n2 ８四歩(83)\n3 ９六歩(97)\n4 ３四歩(33)");
const SECOND = kifu("丙", "1 ７六歩(77)\n2 ３四歩(33)");

describe("戻る道", () => {
    it("分かれている間だけ 1 つ出し、押すと手順を残したまま分かれた所へ戻る", async () => {
        const { press } = await show(startView(YAGURA, 2, { opening: "yagura" }));
        const whole = lineRows();
        expect(whole).toHaveLength(YAGURA.moves.length + 1);
        expect(screen.queryByRole("button", { name: /へ戻る$/ })).toBeNull();
        await press(/^2六歩/);
        expect([title(), place()]).toEqual(["矢倉", "3手目 ☗2六歩"]);
        // 分かれた手の上に見出しが入り、指していない先の手は出ない。
        expect(
            lineRows().map((row) => row?.replace(/([+-]\d+|定跡にない|定跡に戻る)$/, "")),
        ).toEqual(["0開始局面", "1☗7六歩", "2☖8四歩", "ここから別の手順", "3☗2六歩"]);
        // 題と同じ名前は、もう一度は書かない。
        await press("2手目へ戻る");
        expect(place()).toBe("2手目 ☖8四歩");
        expect(lineRows()).toEqual(whole);
        expect(screen.queryByRole("button", { name: "2手目へ戻る" })).toBeNull();
    });

    it("表題は手順を分かれても変わらず、棋譜から分かれたら棋譜へ戻れる", async () => {
        const { paste, press } = await show(startView({ start: HIRATE, startPly: 0, moves: [] }));
        await paste(FIRST);
        expect([title(), place()]).toEqual(["甲 対 乙", "2手目 ☖8四歩"]);
        await press(/^2五歩,/);
        await press("棋譜の2手目へ戻る");
        expect(place()).toBe("2手目 ☖8四歩");
        expect(lineRows()).toHaveLength(5);
        expect(screen.queryByRole("button", { name: /へ戻る$/ })).toBeNull();
    });

    it("分かれた所まで自分で戻ったら、棋譜の残りの手へだけ、手数を付けずに戻れる", async () => {
        const { paste, press } = await show(startView({ start: HIRATE, startPly: 0, moves: [] }));
        for (const name of [/^2六歩,/, /^8四歩,/]) await press(name);
        await pressKey("ArrowLeft");
        expect(screen.queryByRole("button", { name: /へ戻る$/ })).toBeNull();
        await paste(FIRST);
        await press(/^2五歩,/);
        await pressKey("ArrowLeft");
        expect(place()).toBe("2手目 ☖8四歩");
        await press("棋譜へ戻る");
        expect(place()).toBe("2手目 ☖8四歩");
        expect(lineRows()).toHaveLength(5);
        expect(screen.queryByRole("button", { name: /へ戻る$/ })).toBeNull();
    });
});

type Press = Awaited<ReturnType<typeof show>>["press"];

it.each([
    ["列の行", (press: Press) => press(/^1手目 ☗7六歩/), (press: Press) => press(/^1手目 ☗2六歩/)],
    ["キー", () => pressKey("ArrowDown"), () => pressKey("ArrowUp")],
])(
    "ツリーで別の手に替えた後、%sで元の手を選ぶと、その先で通った手も戻る",
    async (_, change, restore) => {
        const { press } = await show(startView({ start: HIRATE, startPly: 0, moves: [] }));
        await press("ツリー");
        // 最後の手は 2 位。手順を忘れて 1 位の手で延ばすと、2五歩 になる。
        for (const name of [/^2六歩,/, /^8四歩,/, /^1六歩,/]) await press(name);
        await pressKey("ArrowLeft");
        await pressKey("ArrowLeft");
        await change(press);
        expect(place()).toBe("1手目 ☗7六歩");
        await restore(press);
        expect(place()).toBe("1手目 ☗2六歩");
        await pressKey("ArrowRight");
        await pressKey("ArrowRight");
        expect(place()).toBe("3手目 ☗1六歩");
    },
);

it("ツリーの上下キーは、キーで移った先が送れる欄ならその欄に任せ、マウスで押した後は別の手を選ぶ", async () => {
    const { press } = await show(startView({ start: HIRATE, startPly: 0, moves: [] }));
    await press("ツリー");
    await press(/^2六歩,/);
    const button = screen.getAllByRole("button", { name: / の続き/ })[0];
    const pressDown = async () => {
        fireEvent.keyDown(button, { key: "ArrowDown" });
        await settle();
    };
    act(() => button.focus());
    await pressDown();
    expect([place(), document.activeElement]).toEqual(["1手目 ☗2六歩", button]);
    act(() => button.blur());
    fireEvent.pointerDown(button);
    act(() => button.focus());
    await pressDown();
    expect(place()).toBe("1手目 ☗7六歩");
});

it.each(["次の手", "ツリー"])(
    "修飾キーと組み合わせた矢印では、%s の画面で手を送らない",
    async (tab) => {
        const { press } = await show(
            startView({ start: HIRATE, startPly: 0, moves: ["2g2f", "8c8d"] }),
        );
        if (tab === "ツリー") await press(tab);
        await pressKey("ArrowRight");
        expect(place()).toBe("1手目 ☗2六歩");
        for (const key of ["ArrowRight", "ArrowLeft", "ArrowDown"]) {
            for (const held of ["altKey", "ctrlKey", "metaKey"]) {
                expect(fireEvent.keyDown(document.body, { key, [held]: true })).toBe(true);
            }
        }
        await settle();
        expect(place()).toBe("1手目 ☗2六歩");
    },
);

describe("渡された棋譜", () => {
    it("定跡にない手の前で開き、消えない 1 行で言う。押すとその手へ進む", async () => {
        const { paste, press } = await show(startView({ start: HIRATE, startPly: 0, moves: [] }));
        await paste(FIRST);
        // 同じ手を、下の表の行に重ねて出さない。
        expect(screen.queryByRole("button", { name: /^9六歩/ })).toBeNull();
        screen.getByRole("heading", { name: "棋譜" });
        expect(document.activeElement).toBe(screen.getByRole("heading", { name: /3手目/ }));
        await press("3手目 ☗9六歩 からは定跡にありません");
        expect(place()).toBe("3手目 ☗9六歩");
    });

    it("反則の手の前で開いて、わけを書き、その手を棋譜の終わりにする", async () => {
        const { paste, press } = await show(startView({ start: HIRATE, startPly: 0, moves: [] }));
        await paste(kifu("甲", "1 ２六歩(27)\n2 ８四歩(83)\n3 ２五歩打\n4 ３四歩(33)"));
        const told = "3手目 ☗2五歩打 は反則";
        // 止めた手とわけは、候補の上の 1 か所にだけ書く。
        expect(screen.getAllByText(told)).toHaveLength(1);
        expect(lineRows()).toEqual(["0開始局面", "1☗2六歩+44", "2☖8四歩+38", "3☗2五歩打反則"]);
        screen.getByText("持ち駒にありません。ここから先は開けません");
        await press("1 手進む（→）");
        expect(screen.getAllByText(told)).toHaveLength(1);
    });

    it("止めた手より先へは送れない", async () => {
        const { paste, press } = await show(startView({ start: HIRATE, startPly: 0, moves: [] }));
        await paste("position startpos moves 2g2f 8c8d 2g2f");
        await press("最後の局面へ");
        expect(place()).toBe("2手目 ☖8四歩");
        for (const name of ["1 手進む（→）", "最後の局面へ"]) {
            const button = screen.getByRole("button", { name });
            expect(button.matches(":disabled, [aria-disabled=true]")).toBe(true);
        }
    });

    it("止めた手の代わりに自分で指した手は、止めた手の下に分けて並べ、1 手ずつ戻れる", async () => {
        const { paste, press } = await show(startView({ start: HIRATE, startPly: 0, moves: [] }));
        await paste("position startpos moves 2g2f 8c8d 2g2f");
        await press(/^2五歩,/);
        await press(/^8五歩,/);
        const own = lineRows();
        expect(own.slice(3)).toEqual([
            "3☗2七 → 2六反則",
            "ここから別の手順",
            "3☗2五歩+40",
            "4☖8五歩+41",
        ]);
        await press("1 手戻る（←）");
        expect(place()).toBe("3手目 ☗2五歩");
        await press("1 手戻る（←）");
        expect(place()).toBe("2手目 ☖8四歩");
        await press("1 手進む（→）");
        expect(place()).toBe("3手目 ☗2五歩");
        expect(lineRows()).toEqual(own);
    });

    it("定跡から 2 度出たら、出てから戻る手前までを 1 つずつ並べ、押すとその手を選ぶ局面へ移る", async () => {
        const { paste, press } = await show(startView({ start: HIRATE, startPly: 0, moves: [] }));
        await paste("position startpos moves 4i4h 4a4b 4h4i 4b4a 2g2f 3c3d");
        const list = screen.getByRole("region", { name: "定跡にない手" });
        const texts = within(list)
            .getAllByRole("button")
            .map(({ textContent }) => textContent);
        expect(texts).toEqual(["1手目 ☗4八金 〜 3手目", "6手目 ☖3四歩"]);
        // jsdom には無い。
        const scrollIntoView = vi.fn<(this: Element) => void>();
        Object.defineProperty(Element.prototype, "scrollIntoView", {
            configurable: true,
            value: scrollIntoView,
        });
        try {
            await press("6手目 ☖3四歩");
        } finally {
            Reflect.deleteProperty(Element.prototype, "scrollIntoView");
        }
        expect(place()).toBe("5手目 ☗2六歩");
        // 横に並びきらずに切れていても、選んだ札は全部見せる。
        expect(scrollIntoView.mock.contexts.map((on) => (on as Element).textContent)).toContain(
            "6手目 ☖3四歩",
        );
    });

    it("駒の無い升から動かした反則は、升の名前で書く", async () => {
        const { paste } = await show(startView({ start: HIRATE, startPly: 0, moves: [] }));
        await paste("position startpos moves 2g2f 8c8d 2g2f");
        screen.getByText("3手目 ☗2七 → 2六 は反則");
    });

    it("読めない手で止めたら、書かれていた字を見せる", async () => {
        const { paste } = await show(startView({ start: HIRATE, startPly: 0, moves: [] }));
        await paste(kifu("甲", "1 ２六歩(27)\n2 ８四歩(83)\n3 ２四飛(36)\n4 ３四歩(33)"));
        screen.getByText("3手目「2四飛(36)」は読めませんでした");
        expect(lineRows().at(-1)).toBe("32四飛(36)読めない");
    });

    it("2 局目から戻ると、表題も 1 局目に戻る", async () => {
        const { paste, go } = await show(startView({ start: HIRATE, startPly: 0, moves: [] }));
        await paste(FIRST);
        await paste(SECOND);
        expect(title()).toBe("丙 対 乙");
        await go("back");
        expect([title(), place()]).toEqual(["甲 対 乙", "2手目 ☖8四歩"]);
        await go("forward");
        expect(title()).toBe("丙 対 乙");
        await go("back");
        await go("back");
        expect(title()).toBe("平手");
    });
});

describe("並べた駒から見つかった局面", () => {
    const found = (moves: string[]): PlacedResult => {
        const line = { start: HIRATE, startPly: 0, moves };
        const { sfen, position } = walkLine(line)[moves.length];
        const shared = { differences: [], changes: 0, places: 0, squares: [], best: null };
        const at = { ...shared, sfen, turn: position.turn, line, mirrored: false };
        return { matched: 1, positions: [at] };
    };
    const foundRows = () =>
        screen
            .queryAllByRole("button", { name: /手目 [☗☖]/ })
            .map(({ textContent }) => textContent);

    it("開いた後に駒を並べ直しても、その局面を見つけた一覧へ戻る", async () => {
        const placed = vi.fn(async (board: string) =>
            board.includes("7P1") ? found(["2g2f", "8c8d"]) : found(["2g2f"]),
        );
        const start = startView({ start: HIRATE, startPly: 0, moves: [] });
        const { press } = await show(start, NOTHING, { ...book, placed });
        const open = async () => {
            await press("局面を探す");
            await press("駒を並べる");
        };
        await open();
        await press("初期配置");
        const list = foundRows();
        expect(list).toHaveLength(1);
        await press(/^1手目 ☗2六歩/);
        await open();
        expect(foundRows()).not.toEqual(list);
        await press("閉じる");
        await press("見つかった局面へ戻る");
        expect(foundRows()).toEqual(list);
        // 並べ直した盤も、元に戻せる。
        await press("元に戻す");
        expect(foundRows()).not.toEqual(list);
    });

    it("読めなくなった定跡を欄の中から開き直すと、並べた盤のまま探し直し、ツリーも出したままにする", async () => {
        const placed = vi.fn(async () => found(["2g2f"]));
        const lost = { ...book.getState(), failure: "gone" as const };
        const broken: OpenBook = {
            ...book,
            id: SAMPLE_ID,
            getState: () => lost,
            placed: async () => Promise.reject(new Error("gone")),
        };
        const start = startView({ start: HIRATE, startPly: 0, moves: [] });
        const mended = { ...book, id: SAMPLE_ID, placed };
        const { press, onClose } = await show(start, NOTHING, broken, undefined, mended);
        const tree = () => screen.getByRole("button", { name: "ツリー" });
        await press("ツリー");
        expect(tree().getAttribute("aria-pressed")).toBe("true");
        await press("局面を探す");
        await press("駒を並べる");
        await press("初期配置");
        expect(foundRows()).toEqual([]);
        await press("もう一度");
        expect(placed.mock.calls).toEqual([[HIRATE.split(" ")[0], expect.anything()]]);
        expect(foundRows()).toHaveLength(1);
        screen.getByRole("button", { name: "元に戻す" });
        await press("閉じる");
        expect(tree().getAttribute("aria-pressed")).toBe("true");
        expect(onClose).not.toHaveBeenCalled();
    });

    it.each([
        ["替えた盤", false],
        ["閉じた欄と、進めた手", true],
    ])("開き直す間に%sは、開き直した後もそのままにする", async (_, closes) => {
        const waits = deferred();
        const lost = { ...book.getState(), failure: "gone" as const };
        const broken: OpenBook = {
            ...book,
            id: SAMPLE_ID,
            getState: () => lost,
            placed: async () => Promise.reject(new Error("gone")),
        };
        const mended = { ...book, id: SAMPLE_ID, placed: async () => found(["2g2f"]) };
        const start = startView({ start: HIRATE, startPly: 0, moves: [] });
        const { press } = await show(start, NOTHING, broken, undefined, mended, waits.promise);
        await press("局面を探す");
        await press("駒を並べる");
        await press("初期配置");
        await press("もう一度");
        const text = "置いた駒を含む定跡の局面が、ここに出ます";
        await press("空の盤");
        if (closes) {
            await press("閉じる");
            await pressKey("ArrowRight");
        }
        waits.resolve();
        await settle();
        expect(screen.queryByText(text) !== null).toBe(!closes);
        expect(place()).toBe(closes ? "1手目 ☗2六歩" : "0手目 開始局面");
    });

    it("離れて戻っても、並べかけの盤と、並べた盤へ戻る道を残す", async () => {
        const hirate = startView({ start: HIRATE, startPly: 0, moves: [] });
        const placing = { ...book, placed: async () => found(["2g2f"]) };
        const { press, leaveAndReturn } = await show(hirate, NOTHING, placing);
        await press("局面を探す");
        await press("駒を並べる");
        await press("初期配置");
        await leaveAndReturn();
        expect(foundRows()).toHaveLength(1);
        await press("空の盤");
        await press("元に戻す");
        expect(foundRows()).toHaveLength(1);
    });

    it("離れるときに、駒を並べていたときの盤の向きを渡す", async () => {
        const hirate = startView({ start: HIRATE, startPly: 0, moves: [] });
        const { router, press, left } = await show(hirate);
        await pressKey("f");
        await press("局面を探す");
        await press("駒を並べる");
        await press("閉じる");
        await pressKey("f");
        router.history.push("/studies");
        await settle();
        expect(router.history.location.state.book).toBeUndefined();
        expect(left()?.flipped).toBe(true);
    });

    it("途中の局面から始まる手順でも、押したらすぐに開く", async () => {
        const line = { start: PICTURED, startPly: 1, moves: [] };
        const [at] = found([]).positions;
        const never = new Promise<never>(() => undefined);
        const slow: OpenBook = {
            ...book,
            placed: async () => ({ matched: 1, positions: [{ ...at, sfen: PICTURED, line }] }),
            position: (sfen, signal) => (sfen === PICTURED ? never : book.position(sfen, signal)),
        };
        const hirate = startView({ start: HIRATE, startPly: 0, moves: [] });
        const { press } = await show(hirate, NOTHING, slow);
        await press("局面を探す");
        await press("駒を並べる");
        await press("初期配置");
        await press(/^1手目/);
        screen.getByRole("button", { name: "見つかった局面へ戻る" });
    });

    it("別の局面から並べ直した後に離れて、前に並べていた画面へ戻っても、いまの盤を残す", async () => {
        const hirate = startView({ start: HIRATE, startPly: 0, moves: [] });
        const placing = { ...book, placed: async () => found(["2g2f"]) };
        const { router, press } = await show(hirate, NOTHING, placing);
        await press("局面を探す");
        await press("駒を並べる");
        await press("初期配置");
        await press(/^1手目 ☗2六歩/);
        await press("局面を探す");
        await press("駒を並べる");
        router.history.push("/studies");
        await settle();
        router.history.go(-3);
        await settle();
        expect(router.history.location.state.book?.view).toMatchObject({ panel: "place", ply: 0 });
        expect(screen.queryByText("置いた駒を含む定跡の局面が、ここに出ます")).toBeNull();
        expect(foundRows()).toHaveLength(1);
    });

    it("似た局面を頼んで開き直したら、続けて似た局面を探す", async () => {
        const lost = { ...book.getState(), failure: "gone" as const };
        const broken: OpenBook = {
            ...book,
            id: SAMPLE_ID,
            getState: () => lost,
            similar: async () => Promise.reject(new Error("gone")),
        };
        const similar = vi.fn(async () => undefined);
        const mended = { ...book, id: SAMPLE_ID, similar };
        const start = startView({ start: HIRATE, startPly: 0, moves: [] });
        const { press } = await show(start, NOTHING, broken, undefined, mended);
        await press("局面を探す");
        await press("似た局面");
        await press("もう一度");
        expect(similar).toHaveBeenCalledOnce();
        screen.getByText("似た局面は定跡にありません");
        await press("閉じる");
        expect(screen.queryByText("似た局面は定跡にありません")).toBeNull();
    });

    it("似た局面を頼んだ後に別の局面へ移ったら、戻っても候補手を出す", async () => {
        const { press } = await show(startView({ start: HIRATE, startPly: 0, moves: [] }));
        await press("局面を探す");
        await press("似た局面");
        screen.getByText("似た局面は定跡にありません");
        await pressKey("ArrowRight");
        await pressKey("ArrowLeft");
        expect(screen.queryByText("似た局面は定跡にありません")).toBeNull();
        screen.getByRole("button", { name: /^2六歩,/ });
    });

    it("別の定跡を選び直したら、前の定跡で見つかった局面は出さずに、探し直す", async () => {
        const again = deferred<PlacedResult>();
        const lost = { ...book.getState(), failure: "gone" as const };
        const broken = {
            ...book,
            id: SAMPLE_ID,
            getState: () => lost,
            placed: async () => found(["2g2f"]),
        };
        const mended = { ...book, id: SAMPLE_ID, placed: () => again.promise };
        const start = startView({ start: HIRATE, startPly: 0, moves: [] });
        const { press } = await show(start, NOTHING, broken, undefined, mended);
        await press("局面を探す");
        await press("駒を並べる");
        await press("初期配置");
        expect(foundRows()).toHaveLength(1);
        await press("閉じる");
        await press("もう一度");
        await press("局面を探す");
        await press("駒を並べる");
        expect(foundRows()).toEqual([]);
        again.resolve(found(["2g2f", "8c8d"]));
        await settle();
        expect(foundRows()).toHaveLength(1);
    });

    it("入口から並べ始めたら、一覧へ戻って欄を閉じると、入口へ戻る", async () => {
        const placed = vi.fn(async () => found(["2g2f"]));
        const hirate = startView({ start: HIRATE, startPly: 0, moves: [] });
        const start = fromEntrance(setPanel(hirate, "place").view);
        const remember = vi.fn();
        const { press, onClose } = await show(start, NOTHING, { ...book, placed, remember });
        await press("初期配置");
        const list = foundRows();
        expect(list).toHaveLength(1);
        expect(remember).not.toHaveBeenCalled();
        await press(/^1手目 ☗2六歩/);
        const opened = { line: { moves: ["2g2f"] }, ply: 1 };
        expect(remember.mock.lastCall?.[0]).toMatchObject(opened);
        expect(screen.queryByRole("heading", { name: "駒を並べる" })).toBeNull();
        await press("見つかった局面へ戻る");
        expect(foundRows()).toEqual(list);
        expect(screen.queryByRole("button", { name: "見つかった局面へ戻る" })).toBeNull();
        expect(onClose).not.toHaveBeenCalled();
        await press("閉じる");
        expect(onClose).toHaveBeenCalledOnce();
        expect(remember.mock.lastCall?.[0]).toMatchObject(opened);
    });

    it("平手の局面が無い定跡でも、何も見ずに並べて開いた局面から戻ると、定跡の初めの局面に着く", async () => {
        const line = { start: HIRATE, startPly: 0, moves: ["2g2f", "8c8d"] };
        const { sfen } = walkLine(line)[2];
        const placed = vi.fn(async () => found(["2g2f", "8c8d", "2f2e"]));
        const start = startView({ start: sfen, startPly: 2, moves: [] });
        const { press } = await show(start, NOTHING, { ...book, placed });
        const first = place();
        await press("局面を探す");
        await press("駒を並べる");
        await press("初期配置");
        await press(/^3手目 ☗2五歩/);
        await press("見つかった局面へ戻る");
        await press("閉じる");
        expect(place()).toBe(first);
        screen.getByRole("button", { name: /^2五歩,/ });
    });

    it.each([
        ["同じ向き", false],
        ["先後を入れ替えた", true],
    ])(
        "入口から並べて開いた、%sの局面から戻ると、自分で回した向きだけを残す",
        async (_, mirrored) => {
            const { positions } = found(["2g2f"]);
            const placed = vi.fn(async () => ({
                matched: 1,
                positions: positions.map((at) => ({ ...at, mirrored })),
            }));
            const hirate = startView({ start: HIRATE, startPly: 0, moves: [] });
            const start = fromEntrance(setPanel(hirate, "place").view);
            const { press } = await show(start, NOTHING, { ...book, placed });
            await press("初期配置");
            /** 盤の左上が 1九。 */
            const flipped = () =>
                document.querySelector<HTMLElement>("[data-square]")?.dataset.square === "1i";
            for (const turns of [false, true]) {
                const before = flipped();
                await press(/手目 [☗☖]/);
                expect(flipped()).toBe(before !== mirrored);
                if (turns) await pressKey("f");
                await press("見つかった局面へ戻る");
                expect(flipped()).toBe(turns ? before === mirrored : before);
            }
        },
    );
});

describe("スマホの帯", () => {
    beforeEach(() => {
        width = 390;
        height = 664;
    });

    it("戦型の名前の下に、どの定跡かを書く", async () => {
        await show(startView(YAGURA, 2, { opening: "yagura" }));
        expect(title()).toBe("矢倉付属の定跡");
    });

    it("分かれても題は残し、戻る先の手数のボタンを足す", async () => {
        const { press } = await show(startView(YAGURA, 2, { opening: "yagura" }));
        await press(/^2六歩/);
        expect(title()).toContain("矢倉");
        await press("2手目へ戻る");
        expect(place()).toBe("2手目 ☖8四歩");
    });

    it.each([
        ["play", "対局へ", "平手付属の定跡"],
        ["study", "研究ノートへ", "平手"],
    ] as const)(
        "%s から来たら、戻るボタンの横に入る分だけ題を書く",
        async (from, back, expected) => {
            const hirate = startView({ start: HIRATE, startPly: 0, moves: [] });
            await show(hirate, NOTHING, book, { screen: from, index: 0 });
            screen.getByRole("button", { name: back });
            expect(title()).toBe(expected);
        },
    );
});

describe("画像の局面", () => {
    const hirate = startView({ start: HIRATE, startPly: 0, moves: [] });

    const IMAGE = new File([], "board.png", { type: "image/png" });

    async function openPictured(initial: BookView, then = "この局面を開く") {
        const shown = await show(initial);
        const clipboardData = { getData: () => "", files: [IMAGE] };
        fireEvent.paste(document.body, { clipboardData });
        await settle();
        await shown.press(then);
        return shown;
    }

    it("定跡を開き直しても、渡した画像を残す", async () => {
        const { press } = await openPictured(hirate, "開き直す");
        screen.getByText(IMAGE.name);
        await press("この局面を開く");
        expect(place()).toBe("1手目 ☗2六歩");
    });

    it("離れて戻っても、渡した画像を残す", async () => {
        const { leaveAndReturn } = await openPictured(hirate, "開き直す");
        await leaveAndReturn();
        screen.getByText(IMAGE.name);
    });

    it("欄を開いたまま離れても、送った位置を渡す", async () => {
        const { router, left } = await openPictured(hirate, "開き直す");
        router.history.push("/studies");
        await settle();
        expect(left()?.image).toMatchObject({ file: IMAGE, scroll: 120 });
    });

    it("定跡にある局面なら、定跡の手順の中の手数と名前で開く", async () => {
        const { router } = await openPictured(hirate);
        expect(place()).toBe("1手目 ☗2六歩");
        expect(lineRows()?.slice(0, 2)).toEqual(["0開始局面", "1☗2六歩+44"]);
        // 端末の外に残る URL には、渡された局面を書かない。
        expect(Object.keys(router.state.location.search)).toEqual(["book", "given"]);
    });

    it("スマホで戻るボタンが並んでも、題の下に、どの定跡かを書く", async () => {
        width = 390;
        height = 664;
        await openPictured(startView(YAGURA, 2, { opening: "yagura" }));
        expect(title()).toBe("画像の局面付属の定跡");
        screen.getByRole("button", { name: "画像へ戻る" });
    });

    it("戦型を見る前に開いたら、画像の欄へだけ戻れて、選んでいない平手へ戻る道は出さない", async () => {
        const { press } = await openPictured(hirate);
        expect(place()).toBe("1手目 ☗2六歩");
        await press("画像へ戻る");
        screen.getByText(IMAGE.name);
        expect(screen.queryByRole("button", { name: /へ戻る$/ })).toBeNull();
        await pressKey("Escape");
        expect(place()).toBe("0手目 開始局面");
        expect(screen.queryByRole("button", { name: /へ戻る$/ })).toBeNull();
    });

    it("入口で渡したら、題は定跡の名前で、開いた後に画像の欄へ戻って閉じると、入口へ戻る", async () => {
        const view = fromEntrance(openImage(hirate, "given").view);
        const image = { id: "given", file: IMAGE, unread: true };
        const given = { ...NOTHING, given: { message: null, image } };
        const { press, onClose } = await show(view, given);
        expect(title()).toBe("付属の定跡");
        await press("この局面を開く");
        expect(title()).toBe("画像の局面");
        expect(place()).toBe("1手目 ☗2六歩");
        await press("画像へ戻る");
        screen.getByText(IMAGE.name);
        expect(onClose).not.toHaveBeenCalled();
        await pressKey("Escape");
        expect(onClose).toHaveBeenCalledOnce();
    });

    it("戦型を見ていたら、画像の欄へ戻って閉じると、その手順に着く", async () => {
        const { press } = await openPictured(startView(YAGURA, 2, { opening: "yagura" }));
        await press("画像へ戻る");
        screen.getByText(IMAGE.name);
        await pressKey("Escape");
        expect([title(), place()]).toEqual(["矢倉", "2手目 ☖8四歩"]);
    });

    it("寄り道をしていれば、画像の欄より先に、分かれた所へ戻る", async () => {
        const { press } = await openPictured(hirate);
        await pressKey("ArrowRight");
        await press(/^1六歩/);
        await press(/^2手目へ戻る|の2手目へ戻る/);
        expect(place()).toBe("2手目 ☖8四歩");
        // 開いた手順の上に戻れば、手を進めていても、欄へ戻れる。
        await pressKey("b");
        screen.getByText(IMAGE.name);
    });

    it("画像の欄へ戻ってもう一度開いた後、ブラウザの戻るで前に開いた局面へ移っても、画像の欄へ戻れる", async () => {
        const { press, go } = await openPictured(startView(YAGURA, 2, { opening: "yagura" }));
        await press("画像へ戻る");
        await press("この局面を開く");
        await go("back");
        await go("back");
        expect(title()).toBe("画像の局面");
        await press("画像へ戻る");
        screen.getByText(IMAGE.name);
    });

    it("開いた後に別の画像を渡したら、前の画像の局面から、その画像へは戻さない", async () => {
        const { press } = await openPictured(startView(YAGURA, 2, { opening: "yagura" }));
        const other = new File([], "other.png", { type: "image/png" });
        const clipboardData = { getData: () => "", files: [other] };
        fireEvent.paste(document.body, { clipboardData });
        await settle();
        screen.getByText(other.name);
        await pressKey("Escape");
        expect(title()).toBe("画像の局面");
        await press("矢倉の2手目へ戻る");
        expect(title()).toBe("矢倉");
    });

    it("画像が残っていなければ、スマホでも手送りと検討のボタンを出す", async () => {
        width = 390;
        height = 664;
        await show(openImage(hirate, "lost").view);
        expect(screen.getByRole("button", { name: "1 手進む（→）" })).toBeTruthy();
        expect(screen.getByRole("button", { name: "検討" })).toBeTruthy();
    });
});

describe("入口から始めた駒並べ", () => {
    const hirate = startView({ start: HIRATE, startPly: 0, moves: [] });

    it("何も開かずに閉じたら、選んでいない平手の盤を出さずに、入口へ戻る", async () => {
        const { press, onClose } = await show(fromEntrance(setPanel(hirate, "place").view));
        await press("閉じる");
        expect(onClose).toHaveBeenCalledOnce();
    });

    it("画像が残っていなければ、候補手を出し、題の横から別の定跡へ移れるようにする", async () => {
        const { onClose } = await show(fromEntrance(openImage(hirate, "lost").view));
        screen.getByRole("button", { name: "検討" });
        expect(title()).not.toBe("付属の定跡");
        await pressKey("Escape");
        expect(onClose).not.toHaveBeenCalled();
    });

    it("候補手から開いた欄は、離れて戻ってきた後に閉じても、入口へ移らない", async () => {
        const { press, onClose } = await show(setPanel(hirate, "place").view);
        await press("閉じる");
        expect(onClose).not.toHaveBeenCalled();
        expect(screen.queryByRole("heading", { name: "駒を並べる" })).toBeNull();
    });

    it("欄を開いたまま戻ってきたら、見ていた局面の駒から始める", async () => {
        await show(setPanel(startView(YAGURA, 2), "place").view);
        const pieces = (square: string) =>
            document.querySelectorAll(`[data-square="${square}"] img`);
        expect(pieces("7f")).toHaveLength(1);
        expect(pieces("7g")).toHaveLength(0);
    });

    it("まだ何も並べていない画面で欄の履歴へ戻っても、見ていた局面の駒から始める", async () => {
        const seen = startView(YAGURA, 2);
        const { router, go } = await show(seen);
        for (const view of [setPanel(seen, "place").view, seen]) {
            router.history.push("/book", { book: { id: book.id, view } } as never);
        }
        await settle();
        await go("back");
        screen.getByRole("heading", { name: "駒を並べる" });
        expect(document.querySelectorAll(`[data-square="7f"] img`)).toHaveLength(1);
    });

    it("手順を見ている途中で開いた欄は、閉じると、見ていた局面へ戻る", async () => {
        const { press, onClose } = await show(startView(YAGURA, 2, { opening: "yagura" }));
        await press("局面を探す");
        await press(/^駒を並べる/);
        await press("閉じる");
        expect(onClose).not.toHaveBeenCalled();
        expect(place()).toBe("2手目 ☖8四歩");
    });
});

it("もう一度開き始めたら、前に開けなかった知らせをしまう", async () => {
    const { failOpening } = await show(startView(YAGURA, 2, { opening: "yagura" }));
    const source = { kind: "sample", url: "" } as const;
    await failOpening({ source, code: "network" });
    const failed = describeFailure("network", "sample").text;
    screen.getByText(failed);
    await failOpening(null);
    expect(screen.queryByText(failed)).toBeNull();
});

describe("矢印キーで手を送ったとき", () => {
    it("マウスで押したボタンに残ったフォーカスは外し、Tab で移したフォーカスは残す", async () => {
        await show(startView(YAGURA, 0, { opening: "yagura" }));
        const button = screen.getByRole("button", { name: "検討" });
        fireEvent.pointerDown(button);
        button.focus();
        fireEvent.keyDown(button, { key: "ArrowRight" });
        await settle();
        expect(place()).toMatch(/^1手目/);
        expect(document.activeElement).toBe(document.body);

        fireEvent.keyDown(document.body, { key: "Tab" });
        button.focus();
        fireEvent.keyDown(button, { key: "ArrowRight" });
        await settle();
        expect(place()).toMatch(/^2手目/);
        expect(document.activeElement).toBe(button);
    });

    it("似た局面の探しをやめた後に、別の局面へ移ってすぐ戻ったら、また探す", async () => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const similar = vi.fn<OpenBook["similar"]>(() => new Promise(() => {}));
        const moves = ["2g2f", "8c8d", "9g9f"];
        const { press } = await show(startView({ start: HIRATE, startPly: 0, moves }, 3), NOTHING, {
            ...book,
            similar,
        });
        await act(() => vi.advanceTimersByTimeAsync(2100));
        await press("やめる");
        await settle();
        expect(similar).toHaveBeenCalledOnce();
        fireEvent.keyDown(document.body, { key: "ArrowLeft" });
        fireEvent.keyDown(document.body, { key: "ArrowRight" });
        await settle();
        expect(place()).toMatch(/^3手目/);
        expect(similar).toHaveBeenCalledTimes(2);
        expect(screen.queryByRole("button", { name: "やめる" })).toBeNull();
    });
});

it("マウスを載せた行の足した手を取り消したら、盤の矢印を、残った最善の手へ戻す", async () => {
    const { book: added, setState } = createTestBook({ "": "7g7f:50 2g2f:44" });
    const { book: rest } = createTestBook({ "": "2g2f:44" });
    let isUndone = false;
    const opened: OpenBook = {
        ...added,
        similar: async () => undefined,
        line: (...asked) => (isUndone ? rest : added).line(...asked),
    };
    await show(startView({ start: HIRATE, startPly: 0, moves: [] }), NOTHING, opened);
    const arrows = () =>
        [...document.querySelectorAll("[data-arrow]")].map((arrow) => arrow.outerHTML);
    const [toPawn] = arrows();
    const row = document.querySelector("[data-book-candidate]") as HTMLElement;
    expect(row.getAttribute("aria-label")).toMatch(/^7六歩/);
    const { matchMedia } = window;
    vi.spyOn(window, "matchMedia").mockImplementation((query) =>
        query === "(hover: hover)"
            ? ({ matches: true } as MediaQueryList)
            : matchMedia.call(window, query),
    );
    fireEvent.pointerMove(row, { pointerType: "mouse", movementX: 1 });
    expect(arrows()).toEqual([toPawn]);
    isUndone = true;
    act(() => setState({ additions: { ...added.getState().additions, moves: 1 } }));
    await settle();
    expect(arrows()).toHaveLength(1);
    expect(arrows()).not.toEqual([toPawn]);
});

describe("共有リンク", () => {
    const COPY = "共有リンクをコピー";
    const writeText = vi.fn<(text: string) => Promise<void>>();
    beforeEach(() => {
        writeText.mockReset().mockResolvedValue();
        vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    });
    afterEach(() => vi.unstubAllGlobals());

    it("見本の定跡では、いま見ている局面が開く URL をコピーし、開いている欄は書かない", async () => {
        const { press } = await show(startView(YAGURA, 2, { opening: "yagura" }));
        await press(/^2六歩/);
        await press("定跡のメニュー");
        await press(COPY);
        const url = new URL(writeText.mock.lastCall?.[0] ?? "");
        expect(url.pathname).toBe("/book");
        expect(Object.fromEntries(url.searchParams)).toEqual({
            book: "sample",
            opening: "yagura",
            moves: "7g7f.8c8d.2g2f",
            ply: "3",
        });
        screen.getByText("共有リンクをコピーしました。");
        writeText.mockRejectedValue(new Error("denied"));
        await press("定跡のメニュー");
        await press(COPY);
        screen.getByText("共有リンクのコピーに失敗しました。");
    });

    it("渡した棋譜では、定跡にある局面だけを、棋譜を書かずに送れる", async () => {
        const { paste, press } = await show(startView(YAGURA, 2, { opening: "yagura" }));
        await paste(FIRST);
        await press("定跡のメニュー");
        await press(COPY);
        const url = new URL(writeText.mock.lastCall?.[0] ?? "");
        expect(Object.fromEntries(url.searchParams)).toEqual({
            book: "sample",
            moves: "2g2f.8c8d",
            ply: "2",
        });
        await press("最後の局面へ");
        await press("定跡のメニュー");
        screen.getByRole("button", { name: "盤を反転" });
        expect(screen.queryByRole("button", { name: COPY })).toBeNull();
    });
});
