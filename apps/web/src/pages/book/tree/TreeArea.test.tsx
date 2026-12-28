import type { BookMove } from "@shogi/book-client";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { createTestBook, HIRATE } from "../book-test-support";
import { bookLayout, rem, shownRule, tableWidth } from "../layout";
import { useMoveTable } from "../moves/useMoveTable";
import { SimilarAskProvider } from "../similar/ask";
import { useBookLine } from "../useBookLine";
import { type BookView, startView } from "../view";
import { type BookViewer, BookViewerContext, useBookViewer } from "../viewer/context";
import { PastRow } from "./PastRow";
import { TreeArea } from "./TreeArea";
import { useTreeView } from "./useTreeView";

vi.mock("@tanstack/react-router", () => ({ useBlocker: () => undefined }));
beforeEach(() => localStorage.clear());

/** 3 手目で、どちらの初手からも同じ局面になる。 */
const TREE: Record<string, string> = {
    "": "2g2f:44 7g7f:44 1g1f:30",
    "2g2f": "3c3d:44 8c8d:50",
    "2g2f 3c3d": "7g7f:44",
    "2g2f 3c3d 7g7f": "4c4d:44",
    "2g2f 3c3d 7g7f 4c4d": "3i4h:44",
    "7g7f": "3c3d:44",
    "7g7f 3c3d": "2g2f:44",
};
const analysis = { reading: false } as AnalysisSwitch;

function show(moves: string[], size: readonly [number, number] = [1280, 800], tree = TREE) {
    const { book, requests } = createTestBook(tree);
    const [choose, goTo] = [vi.fn(), vi.fn()];
    const layout = bookLayout(size[0], size[1]);
    const height = layout.panelHeight;
    function Area() {
        const { book, view } = useBookViewer();
        const shown = useTreeView(book.id, view);
        const table = useMoveTable(analysis, new Map(), shownRule(layout, height));
        const props = { table, analysis, tree: shown, height };
        return <TreeArea {...props} ready told={false} similar={false} />;
    }
    function Page({ view }: { view: BookView }) {
        const state = book.getState();
        const viewer = {
            ...useBookLine(book, view, state.additions),
            ...{ book, state, view, layout, changed: new Set(), setPreview: () => undefined },
            actions: { choose, goTo },
        } as unknown as BookViewer;
        return (
            <BookViewerContext value={viewer}>
                <SimilarAskProvider>
                    <Area />
                </SimilarAskProvider>
            </BookViewerContext>
        );
    }
    render(<Page view={startView({ start: HIRATE, startPly: 0, moves }, moves.length)} />);
    return { choose, goTo, requests, layout };
}

const past = () => within(screen.getByRole("region", { name: "いままでの手" }));
/** 次の候補の列。 */
const nextColumn = () => screen.getByRole("region", { name: "いままでの手" }).nextElementSibling;

it("どの手数でも、次の候補を、表と同じ幅で同じ所に並べる", async () => {
    for (const moves of [[], ["2g2f"], ["2g2f", "3c3d", "7g7f"]]) {
        const { layout } = show(moves);
        await screen.findAllByRole("button", { name: /1位/ });
        const { width } = (nextColumn() as HTMLElement).style;
        expect(width).toBe(rem(tableWidth(layout)));
        const row = nextColumn()?.querySelector<HTMLElement>("[data-book-row] > div");
        expect(row?.style.height).toBe(rem(layout.moveRow));
        cleanup();
    }
});

it("いままでの手は、手数ごとの列に候補を並べる。別の手を押すと 1 回で替わる", async () => {
    const { choose, goTo } = show(["2g2f", "3c3d"]);
    const now = await screen.findByRole("button", { name: /^2手目 ☖3四歩/, current: "step" });
    expect(now.getAttribute("aria-label")).toBe("2手目 ☖3四歩 1位 評価値 +44");
    for (const head of ["1手目", "2手目"]) expect(past().getByText(head)).toBeTruthy();
    expect(past().getAllByRole("button", { name: /^1手目/ })).toHaveLength(3);
    fireEvent.click(past().getByRole("button", { name: /^1手目 ☗7六歩/ }));
    expect(choose).toHaveBeenCalledExactlyOnceWith("7g7f", 0, [], []);
    fireEvent.click(past().getByRole("button", { name: /^1手目 ☗2六歩/ }));
    expect(goTo).toHaveBeenCalledExactlyOnceWith(1);
});

it("続きを何行でも開き、中の手を押すとその手まで進む", async () => {
    const { choose, requests } = show([]);
    const opens = await screen.findAllByRole("button", { name: /の続き/ });
    expect(opens.map((button) => button.getAttribute("aria-label"))).toEqual([
        "2六歩 の続き",
        "7六歩 の続き",
    ]);
    for (const button of opens) await act(async () => void fireEvent.click(button, { detail: 1 }));
    expect(screen.getAllByRole("button", { name: /の続き/, expanded: true })).toHaveLength(2);
    const [first] = document.querySelectorAll<HTMLElement>("[data-book-row]");
    fireEvent.click(within(first).getByRole("button", { name: "4手目 ☖4四歩" }));
    expect(choose).toHaveBeenCalledExactlyOnceWith("2g2f", undefined, ["3c3d", "7g7f", "4c4d"]);
    const read = () => requests.filter((request) => request.startsWith("continuation"));
    expect(read()).toEqual(["continuation 2g2f", "continuation 7g7f"]);
    // 畳んで開き直しても、読み直さない。
    for (let i = 0; i < 2; i++) {
        await act(async () => void fireEvent.click(opens[0], { detail: 1 }));
    }
    expect(read()).toHaveLength(2);
});

it("スマホでは 1 列にし、どの列にも、どちらの手番の何手目かを書く", async () => {
    show(["2g2f", "3c3d", "7g7f"], [390, 664]);
    await screen.findByRole("button", { name: /^3手目/, current: "step" });
    const columns = [
        ...screen.getByRole("region", { name: "いままでの手" }).querySelectorAll("ul"),
    ];
    expect(columns).toHaveLength(1);
    expect(past().getByText("3手目").parentElement?.textContent).toMatch(/^3手目 ☗/);
    expect(nextColumn()?.textContent).toMatch(/^4手目 ☖/);
});

it("列に入りきらない手は「ほか n」で開き、また畳める", async () => {
    const usis = ["2g2f", "7g7f", "1g1f", "9g9f", "5g5f", "4g4f", "3g3f", "6g6f", "8g8f", "6i7h"];
    const many = { "": usis.map((usi, i) => `${usi}:${90 - i * 5}`).join(" "), "2g2f": "3c3d:44" };
    show(["2g2f"], [390, 664], many);
    await screen.findByRole("button", { name: /^1手目 ☗2六歩/, current: "step" });
    const moves = () => past().getAllByRole("button", { name: /^1手目 ☗/ });
    const before = moves().length;
    expect(before).toBeLessThan(usis.length);
    fireEvent.click(past().getByRole("button", { name: `1手目 ほか${usis.length - before}` }));
    expect(moves()).toHaveLength(usis.length);
    fireEvent.click(past().getByRole("button", { name: "たたむ" }));
    expect(moves()).toHaveLength(before);
});

it("選ばなかった手の先が定跡に無ければ、移る前に「ここまで」と書く", async () => {
    show(["2g2f"]);
    await screen.findByRole("button", { name: "1手目 ☗1六歩 3位 評価値 +30 ここまで" });
    expect(past().getByRole("button", { name: "1手目 ☗7六歩 1位 評価値 +44" })).toBeTruthy();
});

it.each([
    [360, 640, "12六歩+44"],
    [340, 640, "2六歩+44"],
    [320, 568, "2六歩"],
    [600, 960, "12六歩+44"],
    [900, 700, "2六歩+44"],
])(
    "%i×%i の、いままでの手の列の行は「%s」で、読み上げる名前には順位と評価値をいつも入れる",
    async (w, h, text) => {
        show(["2g2f"], [w, h]);
        const chosen = await past().findByRole("button", { name: "1手目 ☗2六歩 1位 評価値 +44" });
        expect(chosen.textContent).toBe(text);
    },
);

it.each([360, 320])("幅 %i のスマホでも、定跡に無い長い手の、名前と補足を出す", async (w) => {
    show(["7g7f", "3c3d", "8h2b"], [w, 568]);
    const chosen = await past().findByRole("button", { name: "3手目 ☗2二角不成 定跡にない" });
    expect(chosen.textContent).toBe("2二角不成定跡にない");
});

it("名前だけで 2 段になる手では、補足を読み上げる名前にだけ入れる", () => {
    const move = { usi: "4e3c", book: null, rank: null, played: false };
    const rest = { chosen: true, current: true, landed: null, outside: true, end: null };
    render(
        <PastRow
            move={move}
            name="3三桂右不成"
            title="51手目 ☗3三桂右不成"
            width={72}
            {...rest}
            onSelect={() => undefined}
        />,
    );
    const row = screen.getByRole("button", { name: "51手目 ☗3三桂右不成 定跡にない" });
    expect(row.textContent).toBe("3三桂右不成");
});

it("値の無い定跡の手も、順位と値の無いことを読み上げる", () => {
    const book: BookMove = { usi: "2g2f", value: null, loss: null, depth: 0, origin: "book" };
    render(
        <PastRow
            move={{ usi: "2g2f", book, rank: 2, played: false }}
            name="2六歩"
            title="1手目 ☗2六歩"
            width={80}
            {...{ chosen: false, current: false, landed: null, outside: false, end: null }}
            onSelect={() => undefined}
        />,
    );
    const row = screen.getByRole("button", { name: "1手目 ☗2六歩 2位 値なし" });
    expect(row.textContent).toBe("2六歩—値なし");
});
