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
import { TreeArea } from "./TreeArea";
import { useTreeView } from "./useTreeView";

vi.mock("@tanstack/react-router", () => ({ useBlocker: () => undefined }));
beforeEach(() => localStorage.clear());

/** 3 手目で、どちらの初手からも同じ局面になる。 */
const TREE = {
    "": "2g2f:44 7g7f:44 1g1f:30",
    "2g2f": "3c3d:44 8c8d:50",
    "2g2f 3c3d": "7g7f:44",
    "2g2f 3c3d 7g7f": "4c4d:44",
    "2g2f 3c3d 7g7f 4c4d": "3i4h:44",
    "7g7f": "3c3d:44",
    "7g7f 3c3d": "2g2f:44",
};
const analysis = { reading: false } as AnalysisSwitch;

function show(moves: string[], size: readonly [number, number] = [1280, 800]) {
    const { book, requests } = createTestBook(TREE);
    const [choose, goTo] = [vi.fn(), vi.fn()];
    const layout = bookLayout(size[0], size[1]);
    const height = layout.panelHeight;
    function Area() {
        const tree = useTreeView(useBookViewer().view);
        const table = useMoveTable(analysis, new Map(), shownRule(layout, height));
        const props = { table, analysis, tree, height };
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

it("いままでの手は、手数ごとに候補を全部並べ、どの手の続きかを見出しに書く。別の手を押すと 1 回で替わる", async () => {
    const { choose, goTo } = show(["2g2f", "3c3d"]);
    const now = await screen.findByRole("button", { name: /^2手目 ☖3四歩/, current: "step" });
    expect(now.getAttribute("aria-label")).toBe("2手目 ☖3四歩 1位 評価値 +44");
    expect(past().getByText("☗2六歩")).toBeTruthy();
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

it("スマホでは 1 列にし、列に出ていない手数へは、上の札で盤ごと移る", async () => {
    const { goTo } = show(["2g2f", "3c3d", "7g7f"], [390, 664]);
    await screen.findByRole("button", { name: /^3手目/, current: "step" });
    const chip = past().getByRole("button", { name: "2手目へ" });
    expect(chip.textContent).toBe("2手目");
    fireEvent.click(chip);
    expect(goTo).toHaveBeenCalledExactlyOnceWith(2);
});

it("1 列の狭い幅でも、分かれた所か 1 つ前の手数へ移る札を必ず出す", async () => {
    for (const width of [360, 390, 844, 1024]) {
        for (const moves of [["1g1f"], ["7g7f", "3c3d", "2g2f"]]) {
            show(moves, [width, width === 844 ? 390 : 768]);
            await screen.findByRole("button", { name: /手目/, current: "step" });
            const chips = past().getAllByRole("button", { name: /へ$/ });
            expect(chips.length).toBeGreaterThan(0);
            cleanup();
        }
    }
});
