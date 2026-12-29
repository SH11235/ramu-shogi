import type { BookLine, SimilarPosition } from "@shogi/book-client";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, type ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { createTestBook, HIRATE } from "../book-test-support";
import { useRecordOutcome } from "../give/useConclusion";
import { bookLayout } from "../layout";
import { useBookLine } from "../useBookLine";
import { type BookView, openLine, startView } from "../view";
import {
    type BookViewer,
    BookViewerContext,
    type SimilarRequest,
    useBookViewer,
} from "../viewer/context";
import { SimilarAskProvider, useSimilarAsk } from "./ask";
import { SimilarPanel, useShowsSimilar } from "./SimilarPanel";

interface Blocker {
    disabled: boolean;
    shouldBlockFn: (args: { action: "BACK" }) => boolean;
}
const { useBlocker } = vi.hoisted(() => ({ useBlocker: vi.fn<(blocker: Blocker) => void>() }));
vi.mock("@tanstack/react-router", () => ({ useBlocker }));
/** 端末の「戻る」。開いている欄が無ければ何もしない。 */
const goBack = () =>
    act(async () => {
        const blocker = useBlocker.mock.lastCall?.[0];
        if (!blocker?.disabled) blocker?.shouldBlockFn({ action: "BACK" });
    });
const pressEscape = () => act(async () => void fireEvent.keyDown(document.body, { key: "Escape" }));

beforeEach(() => {
    height = 720;
    returning = [];
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const { book } = createTestBook({
    "": "2g2f:44 7g7f:40",
    "2g2f": "8c8d:38",
    "2g2f 8c8d": "2f2e:40",
});
const TREE_LINE: BookLine = { start: HIRATE, startPly: 0, moves: ["2g2f", "8c8d"] };

const found: SimilarPosition = {
    sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w -",
    turn: "gote",
    differences: [{ kind: "moved", from: "2f", to: "2g", piece: "P", foundPiece: "P" }],
    changes: 1,
    places: 2,
    squares: ["2f", "2g"],
    best: { usi: "8c8d", value: 38 },
};

/** 広い窓で、次の手の欄に使える高さ。 */
let height: number | undefined;

/** 1 手で定跡に戻る手。探し終えるまでは null。 */
let returning: string[] | null = [];
const analysis = { reading: false, toggle: () => undefined } as AnalysisSwitch;

function Candidates() {
    const { current } = useBookViewer();
    const { ask } = useSimilarAsk();
    if (useShowsSimilar(current)) {
        return (
            <SimilarPanel at={current} height={height} returning={returning} analysis={analysis} />
        );
    }
    return (
        <button type="button" onClick={ask}>
            候補手 {current.moves.length}
        </button>
    );
}

type Similar = (...args: Parameters<typeof book.similar>) => Promise<void>;

function show(
    start: BookView,
    similar: Similar = async (_, onFound) => onFound(found),
    {
        extend,
        failure = null,
        layout = bookLayout(1280, 800),
        children = <Candidates />,
    }: {
        extend?: number;
        failure?: BookViewer["failure"];
        layout?: BookViewer["layout"];
        children?: ReactNode;
    } = {},
) {
    const actions = {
        goTo: vi.fn(),
        openSimilar: vi.fn(),
        setPanel: vi.fn(),
    };
    let setFailure: (failure: BookViewer["failure"]) => void = () => undefined;
    const search = vi.fn(similar);
    const client: typeof book = {
        ...book,
        similar: search,
        line: (line, options) =>
            book.line(line, { ...options, ...(extend !== undefined && { extend }) }),
    };
    let setView: (view: BookView) => void = () => undefined;
    function Viewer(props: Omit<ComponentProps<typeof BookViewerContext>, "value">) {
        const [view, set] = useState(start);
        setView = set;
        const state = book.getState();
        const [request, setSimilar] = useState<SimilarRequest | null>(null);
        const [failed, fail] = useState(failure);
        setFailure = fail;
        const shown = useBookLine(client, view, state.additions);
        const viewer = {
            ...shown,
            record: useRecordOutcome(view, shown.line),
            book: client,
            state,
            view,
            layout,
            similar: request,
            setSimilar,
            failure: failed,
            actions,
        } as unknown as BookViewer;
        return <BookViewerContext value={viewer} {...props} />;
    }
    render(
        <Viewer>
            <SimilarAskProvider>{children}</SimilarAskProvider>
        </Viewer>,
    );
    return {
        actions,
        search,
        setView: (view: BookView) => act(async () => setView(view)),
        fail: () => act(async () => setFailure("gone")),
    };
}

const card = () => screen.findByRole("button", { name: /最善/ });
/** 定跡に無い手を 1 手指した局面。 */
const variants = ["8P/PPPPPPPP1", "P8/1PPPPPPPP", "4P4/PPPP1PPPP", "6P2/PPPPPP1PP"].map((rows) => ({
    ...found,
    sfen: `lnsgkgsnl/1r5b1/ppppppppp/9/9/${rows}/1B5R1/LNSGKGSNL w -`,
}));

describe("定跡に無い局面", () => {
    const outside: BookLine = { ...TREE_LINE, moves: [...TREE_LINE.moves, "9g9f"] };

    it("外れ方と、頼まれなくても探した札を出す", async () => {
        const { actions, search } = show(startView(outside, 3));
        await screen.findByRole("region", { name: "似た局面" });
        expect(screen.getByText("3手目 ☗9六歩 からは定跡にありません")).toBeTruthy();
        fireEvent.click(await card());
        expect(actions.openSimilar).toHaveBeenCalledWith([found], 0);
        expect(search).toHaveBeenCalledTimes(1);
    });

    it("候補にある手の先が無ければ、定跡の終わりだと書く", async () => {
        const ended = { ...TREE_LINE, moves: [...TREE_LINE.moves, "2f2e"] };
        show(startView(ended, 3));
        expect(await screen.findByText("定跡は3手目 ☗2五歩 までです")).toBeTruthy();
    });

    it("棋譜の結論がもう書いてあれば、同じことを 2 度書かない", async () => {
        const kifu = openLine(startView(TREE_LINE), outside, "kifu", { ply: 3 }).view;
        show(kifu);
        await card();
        expect(screen.queryByText(/定跡にない手です/)).toBeNull();
    });

    it("高さに入る枚数だけを出し、途中で切れた札を出さない", async () => {
        height = 520;
        const { actions } = show(startView(outside, 3), async (_, onFound) => {
            for (const position of variants) onFound(position);
        });
        await card().catch(() => undefined);
        const cards = await screen.findAllByRole("button", { name: /最善/ });
        expect(cards).toHaveLength(2);
        fireEvent.click(cards[1]);
        expect(actions.openSimilar).toHaveBeenCalledWith(variants.slice(0, 2), 1);
    });

    it("スマホでは、欄ごと送れるので、札を減らさない", async () => {
        height = 300;
        const findAll: Similar = async (_, onFound) => {
            for (const position of variants) onFound(position);
        };
        show(startView(outside, 3), findAll, { layout: bookLayout(390, 664) });
        expect(await screen.findAllByRole("button", { name: /最善/ })).toHaveLength(3);
    });

    it("低い欄のツリーの横では、盤の隣の言葉が折れないように、札の盤を小さくする", async () => {
        const Low = ({ tree }: { tree: boolean }) => (
            <SimilarPanel
                at={useBookViewer().current}
                height={190}
                returning={returning}
                tree={tree}
            />
        );
        const width = async (tree: boolean) => {
            show(startView(outside, 3), undefined, {
                layout: bookLayout(844, 390),
                children: <Low tree={tree} />,
            });
            const board = (await card()).querySelector("[data-cell]")?.parentElement;
            const shown = Number.parseFloat(board?.style.width ?? "");
            cleanup();
            return shown;
        };
        expect(await width(true)).toBeLessThan(await width(false));
    });

    it.each([
        ["横向きのスマホ", bookLayout(844, 390), 190],
        ["縦向きのスマホ", bookLayout(390, 664), 215],
        ["縦に長いスマホ", bookLayout(390, 844), 386],
    ])("%sでは、上の言葉ごと送り、局面が替わったら上から見せる", async (_, layout, room) => {
        vi.stubGlobal("ResizeObserver", function ResizeObserver(measure: () => void) {
            return { observe: measure, disconnect: () => undefined };
        });
        vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(room);
        vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockReturnValue(600);
        const more = () => document.querySelector("[data-more-below]");
        const Low = () => (
            <SimilarPanel at={useBookViewer().current} height={room} returning={returning} />
        );
        const findAll: Similar = async (_, onFound) => {
            for (const position of variants) onFound(position);
        };
        const { setView } = show(startView(outside, 3), findAll, { layout, children: <Low /> });
        const panel = await screen.findByRole("region", { name: "似た局面" });
        const cards = await screen.findAllByRole("button", { name: /最善/ });
        expect(cards).toHaveLength(3);
        const scrolls = (element: Element | null) => element?.className.includes("overflow-y-auto");
        const between = [...panel.querySelectorAll("*")].filter((box) => box.contains(cards[0]));
        expect(between.some(scrolls)).toBe(false);
        expect(scrolls(panel)).toBe(true);
        expect(more()).toBeTruthy();
        panel.scrollTop = 600 - room;
        fireEvent.scroll(panel);
        expect(more()).toBeNull();
        await setView(startView({ ...outside, moves: [...outside.moves, "3c3d"] }, 4));
        expect(screen.getByRole("region", { name: "似た局面" })).toBe(panel);
        expect(panel.scrollTop).toBe(0);
    });

    it("手番の違う局面は、題を付けて後ろにまとめる", async () => {
        const [near, other] = variants;
        const turned = {
            ...near,
            differences: [...near.differences, { kind: "turn" as const, found: "sente" as const }],
        };
        const { actions } = show(startView(outside, 3), async (_, onFound) => {
            for (const position of [turned, other]) onFound(position);
        });
        const heading = await screen.findByRole("heading", { name: "手番が違う局面", level: 4 });
        screen.getByRole("heading", { name: "似た局面", level: 3 });
        const cards = screen.getAllByRole("button", { name: /最善/ });
        const isAfter = (card: Element) =>
            Boolean(heading.compareDocumentPosition(card) & Node.DOCUMENT_POSITION_FOLLOWING);
        expect(cards.map(isAfter)).toEqual([false, true]);
        // 題と同じことを、札ごとには書かない。
        expect(screen.queryByText("手番も違う")).toBeNull();
        fireEvent.click(cards[1]);
        expect(actions.openSimilar).toHaveBeenCalledWith([turned, other], 0);
    });

    it("検討の表の下では、外れ方を書かずに札を続ける", async () => {
        height = undefined;
        show({ ...startView(outside, 3), panel: "analyze" });
        await card();
        expect(screen.queryByText(/定跡にない手です/)).toBeNull();
    });

    it("外れてから 10 手を過ぎたら、押すまで探さない", async () => {
        const shuffle = ["9c9d", "4i4h", "4a4b", "4h4i", "4b4a"];
        const long = {
            ...outside,
            moves: [...outside.moves, ...shuffle, ...shuffle.slice(1), "4i4h"],
        };
        const { search } = show(startView(long, 13));
        const button = await screen.findByRole("button", { name: "似た局面を探す" });
        expect(search).not.toHaveBeenCalled();
        await act(async () => void fireEvent.click(button));
        expect(search).toHaveBeenCalledTimes(1);
    });

    it("探せなければ、もう一度を出す", async () => {
        const { search } = show(startView(outside, 3), async () => {
            throw new Error("stopped");
        });
        const failed = await screen.findByText("似た局面を探せませんでした");
        await act(async () => {
            fireEvent.click(within(failed.parentElement as HTMLElement).getByRole("button"));
        });
        expect(search).toHaveBeenCalledTimes(2);
    });

    it("検討の表の下で、定跡を読めなくなって探せなければ、開き直させる", async () => {
        /** 検討の間は、候補手を読めなくなっても、表と一緒に残す。 */
        const Below = () => <SimilarPanel at={useBookViewer().current} flows returning={null} />;
        const similar = async () => Promise.reject(new Error("gone"));
        const view: BookView = { ...startView(outside, 3), panel: "analyze" };
        show(view, similar, { failure: "gone", children: <Below /> });
        await screen.findByText(/定跡ファイルを読めなくなりました/);
        expect(screen.queryByText("似た局面を探せませんでした")).toBeNull();
    });

    it("貼った局面には、外れた手が無いので、定跡に無いことだけを書く", async () => {
        show(startView({ start: found.sfen, startPly: 1, moves: [] }));
        expect(await screen.findByText("この局面は定跡にありません")).toBeTruthy();
    });

    it("似た局面が無ければ、そう書く", async () => {
        show(startView(outside, 3), async () => undefined);
        expect(await screen.findByText("似た局面は定跡にありません")).toBeTruthy();
    });
});

describe("長くかかる探し", () => {
    beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
    afterEach(() => void vi.useRealTimers());
    const outside: BookLine = { ...TREE_LINE, moves: [...TREE_LINE.moves, "9g9f"] };
    let report: (done: number, total: number) => void = () => undefined;
    const never: Similar = (_, _onFound, options) => {
        report = (done, total) => act(() => options?.onProgress?.({ done, total }));
        return new Promise(() => undefined);
    };
    it("2 秒を過ぎたら進みとやめるを出し、やめた後は初めから探せる", async () => {
        const { search } = show(startView(outside, 3), never);
        await waitFor(() => expect(search).toHaveBeenCalledOnce());
        report(1, 10);
        expect(screen.queryByRole("button", { name: "やめる" })).toBeNull();
        report(42, 100);
        await act(() => vi.advanceTimersByTimeAsync(2100));
        expect(screen.getByText("42%")).toBeTruthy();
        expect(screen.getByRole("status").textContent).toBe("似た局面を探しています");
        const stop = screen.getByRole("button", { name: "やめる" });
        stop.focus();
        fireEvent.click(stop);
        expect(document.activeElement?.textContent).toBe("似た局面を探す");
        expect(search.mock.lastCall?.[2]?.signal?.aborted).toBe(true);
        expect(screen.queryByText("42%")).toBeNull();
        await act(
            async () =>
                void fireEvent.click(screen.getByRole("button", { name: "似た局面を探す" })),
        );
        expect(search).toHaveBeenCalledTimes(2);
        expect(screen.getByText("似た局面を探しています")).toBeTruthy();
    });

    it("やめた探しは、表とツリーの切り替えで欄を作り直しても、頼まれるまで始めない", async () => {
        let rebuild: () => void = () => undefined;
        function Rebuilt() {
            const [count, setCount] = useState(0);
            rebuild = () => act(() => setCount((n) => n + 1));
            return <Candidates key={count} />;
        }
        const { search } = show(startView(TREE_LINE, 0), never, { children: <Rebuilt /> });
        fireEvent.click(await screen.findByRole("button", { name: "候補手 2" }));
        await waitFor(() => expect(search).toHaveBeenCalledOnce());
        report(42, 100);
        await act(() => vi.advanceTimersByTimeAsync(2100));
        fireEvent.click(screen.getByRole("button", { name: "やめる" }));
        rebuild();
        const again = screen.getByRole("button", { name: "似た局面を探す" });
        expect(search).toHaveBeenCalledOnce();
        fireEvent.click(again);
        expect(search).toHaveBeenCalledTimes(2);
    });
});

describe("検討の間の頼み方", () => {
    const outside: BookLine = { ...TREE_LINE, moves: [...TREE_LINE.moves, "9g9f"] };
    function Ask() {
        const { asked, ask } = useSimilarAsk();
        return (
            <button type="button" onClick={ask}>
                {asked ? "頼んだ" : "探す"}
            </button>
        );
    }

    it.each([
        ["定跡に無い局面では、似た局面を探しても検討を止めない", outside, 3, 0],
        ["定跡にある局面では、候補手の欄と替わるので、検討を止める", TREE_LINE, 0, 1],
    ])("%s", async (_, line, ply, stopped) => {
        const { actions } = show({ ...startView(line, ply), panel: "analyze" }, undefined, {
            children: <Ask />,
        });
        fireEvent.click(await screen.findByRole("button", { name: "探す" }));
        expect(actions.setPanel).toHaveBeenCalledTimes(stopped);
        expect(screen.queryByRole("button", { name: "頼んだ" }) !== null).toBe(stopped === 0);
    });
});

describe("定跡にある局面", () => {
    it("手順の上の局面と、候補手を 1 手指した局面は札にせず、次に近い 3 つを出す", async () => {
        const start = { ...found, sfen: HIRATE };
        const { actions, search } = show(startView(TREE_LINE, 0), async (_, onFound, options) => {
            for (const position of [start, found, ...variants]) {
                options?.signal?.throwIfAborted();
                onFound(position);
            }
        });
        fireEvent.click(await screen.findByRole("button", { name: "候補手 2" }));
        const [nearest] = await screen.findAllByRole("button", { name: /最善/ });
        fireEvent.click(nearest);
        expect(actions.openSimilar).toHaveBeenCalledWith(variants.slice(0, 3), 0);
        expect(search.mock.lastCall?.[2]?.signal?.aborted).toBe(true);
        expect(screen.getByRole("status").textContent).toBe("似た局面 3");
    });

    it.each([
        ["戻る", goBack],
        ["Esc", pressEscape],
    ])("開いている間の「%s」は、欄だけを閉じる", async (_, dismiss) => {
        show(startView(TREE_LINE, 0));
        fireEvent.click(await screen.findByRole("button", { name: "候補手 2" }));
        await screen.findByRole("region", { name: "似た局面" });
        await dismiss();
        expect(screen.getByRole("button", { name: "候補手 2" })).toBeTruthy();
        await dismiss();
        expect(screen.getByRole("button", { name: "候補手 2" })).toBeTruthy();
    });

    it("定跡を読めなくなって欄が引っ込んでいる間は、「戻る」を欄のために使わない", async () => {
        const { fail } = show(startView(TREE_LINE, 0));
        fireEvent.click(await screen.findByRole("button", { name: "候補手 2" }));
        await screen.findByRole("region", { name: "似た局面" });
        expect(useBlocker.mock.lastCall?.[0].disabled).toBe(false);
        await fail();
        expect(screen.queryByRole("region", { name: "似た局面" })).toBeNull();
        expect(useBlocker.mock.lastCall?.[0].disabled).toBe(true);
    });

    it("千日手で手順が終わる局面でも開ける", async () => {
        const repeated = { ...TREE_LINE, moves: ["4i4h", "4a4b", "4h4i", "4b4a"] };
        show(startView(repeated, 4), async (_, onFound) => onFound(variants[0]), { extend: 0 });
        fireEvent.click(await screen.findByRole("button", { name: "候補手 2" }));
        expect(await screen.findByRole("region", { name: "似た局面" })).toBeTruthy();
        expect(await card()).toBeTruthy();
    });

    it("開くと見出しへフォーカスを移す", async () => {
        show(startView(TREE_LINE, 0));
        fireEvent.click(await screen.findByRole("button", { name: "候補手 2" }));
        const heading = await screen.findByRole("region", { name: "似た局面" });
        expect(document.activeElement).toBe(heading);
    });

    it("頼むと候補手と替わり、閉じるか別の局面へ移ると候補手に戻る。頼み直しても探し直さない", async () => {
        const { search, setView } = show(startView(TREE_LINE, 0), async (_, onFound) =>
            onFound(variants[0]),
        );
        fireEvent.click(await screen.findByRole("button", { name: "候補手 2" }));
        await screen.findByRole("region", { name: "似た局面" });
        await card();
        await pressEscape();
        fireEvent.click(screen.getByRole("button", { name: "候補手 2" }));
        await card();
        await setView(startView(TREE_LINE, 1));
        expect(await screen.findByRole("button", { name: "候補手 1" })).toBeTruthy();
        expect(search).toHaveBeenCalledOnce();
    });
});
