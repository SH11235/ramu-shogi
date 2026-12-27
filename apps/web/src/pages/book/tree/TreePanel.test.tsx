import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { bookLayout } from "../layout";
import { useBookLine } from "../useBookLine";
import { type BookPanel, type BookView, choose, goTo, startView } from "../view";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { useBookKeys } from "../viewer/useBookKeys";
import { TreePanel } from "./TreePanel";
import { useTreeView } from "./useTreeView";
import { ViewSwitch } from "./ViewSwitch";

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
}

function show({
    moves = [],
    ply = 0,
    size = [1280, 800],
    panel = "moves",
    height = 200,
}: Shown = {}) {
    const test = createTestBook(TREE);
    const seen: { view: BookView | null } = { view: null };
    function Page() {
        const [view, setView] = useState<BookView>({
            ...startView({ start: HIRATE, startPly: 0, moves }, ply),
            panel,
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
            tree: true,
            disabled: false,
            onAnalysis: () => undefined,
            onHelp: () => undefined,
        });
        return (
            <BookViewerContext value={viewer}>
                <ViewSwitch tree={tree} />
                <output>{tree.shown}</output>
                <TreePanel tree={tree} height={height} />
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

it("表とツリーの選びを、次に開いたときも使う", async () => {
    const first = show();
    expect(screen.getByRole("status").textContent).toBe("table");
    await press(/^ツリー$/);
    expect(screen.getByRole("status").textContent).toBe("tree");
    first.unmount();
    show();
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("tree"));
});

it("スマホでは、替わる先だけを書いた 1 つのボタンにし、拡大・縮小を出さない", async () => {
    show({ size: [390, 664] });
    expect(screen.queryByRole("button", { name: "表" })).toBeNull();
    await press(/^ツリー$/);
    expect(screen.queryByRole("button", { name: "ツリー" })).toBeNull();
    expect(screen.getByRole("button", { name: "表" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "拡大" })).toBeNull();
});

it("ほかの欄を開いている間は、切り替えを出さない", () => {
    show({ panel: "added" });
    expect(screen.queryByRole("button", { name: "ツリー" })).toBeNull();
});
