import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Reading } from "../analyze/reading";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { createTestBook, HIRATE, testReading } from "../book-test-support";
import { bookLayout } from "../layout";
import { useMoveTable } from "../moves/useMoveTable";
import { useBookLine } from "../useBookLine";
import { type BookPanel, type BookView, choose, goTo, startView } from "../view";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { useBookKeys } from "../viewer/useBookKeys";
import { TreePanel } from "./TreePanel";
import { type TreeView, useTreeView } from "./useTreeView";

vi.mock("@tanstack/react-router", () => ({ useBlocker: () => undefined }));

beforeEach(() => {
    localStorage.clear();
    // 見えている所だけを読むので、枠の大きさが要る。
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(700);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
    HTMLElement.prototype.scrollTo = () => undefined;
});
afterEach(() => vi.restoreAllMocks());

const TREE = {
    "": "2g2f:44 7g7f:40 5g5f:30 1g1f:20 9g9f:10 3g3f:0",
    "2g2f": "8c8d:44 3c3d:50",
    "2g2f 8c8d": "7g7f:44",
    "7g7f": "3c3d:40 8c8d:45",
    "7g7f 3c3d": "2g2f:40 6g6f:35",
};

interface Shown {
    moves?: string[];
    ply?: number;
    size?: [number, number];
    panel?: BookPanel;
    /** 木に使える高さ。省くと、上位 4 手まで出る。 */
    height?: number;
    /** 検討の間だけ渡す。 */
    reading?: Reading;
}

function show({
    moves = [],
    ply = 0,
    size = [1280, 800],
    panel = "moves",
    height = 200,
    reading,
}: Shown = {}) {
    const test = createTestBook(TREE);
    const seen: { view: BookView | null } = { view: null };
    function Page() {
        const [view, setView] = useState<BookView>({
            ...startView({ start: HIRATE, startPly: 0, moves }, ply),
            panel: reading ? "analyze" : panel,
        });
        seen.view = view;
        const state = test.book.getState();
        const { moves: shown, ...line } = useBookLine(test.book, view, state.additions);
        const viewer = {
            ...line,
            book: test.book,
            state,
            view,
            layout: bookLayout(...size),
            actions: {
                goTo: (to: number) => setView(goTo(view, to, shown).view),
                choose: (usi: string, at?: number, then?: string[]) =>
                    setView(choose(view, usi, shown, at, then).view),
            },
            setPreview: () => undefined,
        } as unknown as BookViewer;
        const tree = useTreeView(HIRATE);
        useBookKeys(viewer, {
            rows: [],
            tree: true,
            disabled: false,
            onAnalysis: () => undefined,
            onHelp: () => undefined,
        });
        return (
            <BookViewerContext value={viewer}>
                <Panel tree={tree} height={height} reading={reading} />
            </BookViewerContext>
        );
    }
    const { container, unmount } = render(<Page />);
    const names = () =>
        [...container.querySelectorAll("[data-tree-move]")].map((at) =>
            at.getAttribute("aria-label")?.replace(/ 評価値.*/, ""),
        );
    return { ...test, seen, names, unmount };
}
function Panel({ reading, ...rest }: { tree: TreeView; height: number; reading?: Reading }) {
    const analysis = { reading: reading?.running === true } as AnalysisSwitch;
    const table = useMoveTable(analysis, new Map(reading ? [[reading.sfen, reading]] : []));
    return <TreePanel table={table} {...rest} />;
}
async function press(name: RegExp) {
    const button = await screen.findByRole("button", { name });
    await act(async () => void fireEvent.click(button));
}

it("候補手を押すと、その局面へ移り、いまの手の印も移る", async () => {
    const { seen } = show();
    await press(/^1手目 7六歩/);
    expect(seen.view).toMatchObject({ ply: 1, line: { moves: ["7g7f"] } });
    const [current] = screen.getAllByRole("button", { current: "step" });
    expect(current.getAttribute("aria-label")).toBe("1手目 7六歩 評価値 +40");
    await screen.findByRole("button", { name: /^2手目 8四歩/ });
});

it("手順の外の先の手を押すと、間の手も入れて 1 回で移る", async () => {
    const { seen } = show();
    await press(/^1手目 7六歩.* の先を開く/);
    await press(/^2手目 3四歩 評価値/);
    expect(seen.view).toMatchObject({ ply: 2, line: { moves: ["7g7f", "3c3d"] } });
    expect(seen.view?.before?.line.moves).toEqual([]);
});

it("「ほか」を押すと、残りの候補手が出る", async () => {
    const { names } = show();
    await press(/^1手目 ほか2/);
    expect(names().filter((name) => name?.startsWith("1手目"))).toEqual([
        "1手目 2六歩",
        "1手目 7六歩",
        "1手目 5六歩",
        "1手目 1六歩",
        "1手目 9六歩",
        "1手目 3六歩",
    ]);
});

it("上下のキーで、同じ局面の別の手へ移る", async () => {
    const { seen } = show({ moves: ["7g7f"], ply: 1 });
    await screen.findByRole("button", { name: /^1手目 2六歩/ });
    const key = (name: string) =>
        act(async () => void fireEvent.keyDown(document.body, { key: name }));
    await key("ArrowDown");
    expect(seen.view).toMatchObject({ ply: 1, line: { moves: ["5g5f"] } });
    await key("ArrowUp");
    await key("ArrowUp");
    expect(seen.view).toMatchObject({ ply: 1, line: { moves: ["2g2f"] } });
    // 1 位より上は無い。前の手へも戻らない。
    await key("ArrowUp");
    expect(seen.view).toMatchObject({ ply: 1, line: { moves: ["2g2f"] } });
});

it("検討の間は、箱を動かさずに読んだ値を並べ、見つけた手を下に足す", async () => {
    const plain = show();
    await screen.findByRole("button", { name: /^1手目 5六歩/ });
    const before = plain.names().filter((name) => name?.startsWith("1手目"));
    plain.unmount();
    const { names } = show({ reading: testReading(HIRATE, 9, "4g4f:60 7g7f:50 2g2f:30") });
    await screen.findByRole("button", { name: "1手目 7六歩 評価値 +40 今の読み +50" });
    expect(names().filter((name) => name?.startsWith("1手目"))).toEqual([
        ...before,
        "1手目 4六歩 定跡にない 今の読み +60",
    ]);
});

it("スマホでは、拡大・縮小を出さない", async () => {
    show({ size: [390, 664] });
    await screen.findByRole("button", { name: /^1手目 2六歩 評価値/ });
    expect(screen.queryByRole("button", { name: "拡大" })).toBeNull();
});
