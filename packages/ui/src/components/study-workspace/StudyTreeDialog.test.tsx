import { applyStudyOps, studyChildNodeId } from "@shogi/app-core";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ShogiBoard } from "../shogi-board";
import { StudyTreeDialog } from "./StudyTreeDialog";
import { cp, createTestStudy, putScoreOp, TEST_LAYER_ID } from "./study-test-support";
import * as exits from "./studyExits";
import { buildStudyViewTree, formatStudyScore } from "./studyView";

beforeEach(() => {
    localStorage.removeItem("shogi:studyTreePosition");
    localStorage.removeItem("shogi:studyTreeList");
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
});

function fixture() {
    const { doc, ids } = createTestStudy([null, cp(30)]);
    const a = ids[1];
    const b = studyChildNodeId(ids[0], "5g5f");
    const branched = applyStudyOps(doc, [
        { type: "deleteSubtree", nodeId: ids[2] },
        { type: "addMoves", parentId: ids[0], moves: ["5g5f"] },
        putScoreOp(b, cp(20)),
    ]);
    const props = {
        open: true,
        onOpenChange: vi.fn(),
        currentNodeId: a,
        flipBoard: false,
        onSelect: vi.fn(),
        returnFocus: { current: null },
        tree: buildStudyViewTree(branched, TEST_LAYER_ID).tree,
        storedTree: branched.tree,
        boardFooter: <span>選んだ局面の読み方</span>,
    };
    return { a, b, props, branched };
}

const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
function openExits() {
    if (screen.getByRole("button", { name: "一覧" }).getAttribute("aria-pressed") === "false")
        click("一覧");
    click("手順の末尾");
}
const candidates = () => screen.getByRole("switch", { name: "伸ばしていない候補を除く" });
const table = () => within(screen.getByRole("table"));
const graph = () => within(screen.getByRole("region", { name: "変化の木" }));

const POSITION_KEY = "shogi:studyTreePosition";
const positionToggle = () => screen.getByRole("button", { name: /^局面$/ });

it("木を開いても局面の既定値は保存せず、手動の切り替えだけを保存する", () => {
    const { props } = fixture();
    const view = render(<StudyTreeDialog {...props} />);
    expect(positionToggle().getAttribute("aria-pressed")).toBe("true");
    expect(localStorage.getItem(POSITION_KEY)).toBeNull();
    fireEvent.click(positionToggle());
    expect(positionToggle().getAttribute("aria-pressed")).toBe("false");
    expect(localStorage.getItem(POSITION_KEY)).toBe("false");

    view.unmount();
    render(<StudyTreeDialog {...props} />);
    expect(positionToggle().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(positionToggle());
    expect(localStorage.getItem(POSITION_KEY)).toBe("true");
});

it.each(["null", "0", '""', "{", "{}"])(
    "壊れた保存値 %s なら局面を表示し、値を勝手に直さない",
    (stored) => {
        const { props } = fixture();
        localStorage.setItem(POSITION_KEY, stored);
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        render(<StudyTreeDialog {...props} />);
        expect(positionToggle().getAttribute("aria-pressed")).toBe("true");
        expect(localStorage.getItem(POSITION_KEY)).toBe(stored);
        warn.mockRestore();
    },
);

it("別タブの更新や削除では最新の保存値を読み、既定値を書き戻さない", () => {
    const { props } = fixture();
    render(<StudyTreeDialog {...props} />);
    act(() => {
        localStorage.setItem(POSITION_KEY, "false");
        window.dispatchEvent(new StorageEvent("storage", { key: POSITION_KEY, newValue: "true" }));
    });
    expect(positionToggle().getAttribute("aria-pressed")).toBe("false");
    expect(localStorage.getItem(POSITION_KEY)).toBe("false");

    act(() => {
        localStorage.removeItem(POSITION_KEY);
        window.dispatchEvent(new StorageEvent("storage", { key: POSITION_KEY, newValue: null }));
    });
    expect(positionToggle().getAttribute("aria-pressed")).toBe("true");
    expect(localStorage.getItem(POSITION_KEY)).toBeNull();
});

it("SSRではブラウザーに触れず、局面の設定を書かない", () => {
    const { props } = fixture();
    const storage = localStorage;
    vi.stubGlobal("window", undefined);
    vi.stubGlobal("localStorage", undefined);
    try {
        expect(() => renderToString(<StudyTreeDialog {...props} />)).not.toThrow();
        expect(storage.getItem(POSITION_KEY)).toBeNull();
    } finally {
        vi.unstubAllGlobals();
    }
});

it("手がない編集可能なノートの一覧にだけ、手の足し方を出す", () => {
    const { props, branched } = fixture();
    const doc = applyStudyOps(branched, [
        ...branched.tree.nodes[branched.tree.rootId].children.map(
            (nodeId) => ({ type: "deleteSubtree", nodeId }) as const,
        ),
    ]);
    const empty = {
        ...props,
        tree: buildStudyViewTree(doc, TEST_LAYER_ID).tree,
        storedTree: doc.tree,
        currentNodeId: doc.tree.rootId,
    };
    const hint = "盤で指すと手を足せます。";
    const renderBoard = () => <div>局面の盤</div>;
    const view = render(<StudyTreeDialog {...empty} renderBoard={renderBoard} />);
    const list = within(screen.getByRole("complementary", { name: "局面へ移動" }));
    expect(list.getByText("分岐点はありません")).toBeTruthy();
    expect(list.queryByText(hint)).toBeNull();
    expect(screen.getByText("局面の盤")).toBeTruthy();
    view.rerender(<StudyTreeDialog {...empty} renderBoard={renderBoard} canAddMoves />);
    expect(list.getByText(hint)).toBeTruthy();
    click("手順の末尾");
    expect(list.getByText("手順の末尾はありません")).toBeTruthy();
    click("しおり");
    expect(list.getByText("しおりはありません")).toBeTruthy();
});

it("手順の末尾を開いたときだけ列挙し、読みの途中値は選択と独立して一つの手順の末尾に重ねる", () => {
    const enumerate = vi.spyOn(exits, "studyExits");
    const { props, a, b } = fixture();
    const view = render(
        <StudyTreeDialog {...props} currentNodeId={b} live={{ nodeId: a, score: null }} />,
    );
    expect(enumerate).not.toHaveBeenCalled();
    click("手順の末尾");
    expect(enumerate).toHaveBeenCalledTimes(1);
    expect(candidates().getAttribute("aria-checked")).toBe("true");
    expect(table().getAllByRole("row")).toHaveLength(2);
    fireEvent.click(candidates());
    function expectReading(label: string, expected: number) {
        expect(table().getAllByText("●")).toHaveLength(1);
        expect(table().getByRole("cell", { name: `読み中 +${expected}` })).toBeTruthy();
        const dotted = graph()
            .getAllByRole("button")
            .filter((card) => card.classList.contains("border-dotted"));
        expect(dotted).toHaveLength(1);
        expect(dotted[0].getAttribute("aria-label")).toContain(`評価値 +${expected}、読み中`);
        expect(dotted[0].textContent).toContain(label);
    }
    expectReading("7六歩", 30);
    view.rerender(
        <StudyTreeDialog {...props} currentNodeId={b} live={{ nodeId: a, score: cp(90) }} />,
    );
    expect(graph().getByRole("button", { name: /7六歩.*評価値 \+90、読み中/ })).toBeTruthy();
    view.rerender(
        <StudyTreeDialog {...props} currentNodeId={a} live={{ nodeId: b, score: cp(110) }} />,
    );
    expectReading("5六歩", 110);
    expect(table().getByRole("cell", { name: "+30" })).toBeTruthy();
    expect(
        graph()
            .getByRole("button", { name: /7六歩.*評価値 \+30/ })
            .classList.contains("border-dotted"),
    ).toBe(false);
    expect(enumerate).toHaveBeenCalledTimes(1);
});

it("枝の増減で番号が変わっても解析順、絞り込み、フォーカスを保つ", () => {
    const { props, a, b, branched } = fixture();
    const view = render(<StudyTreeDialog {...props} />);
    fireEvent.click(graph().getByRole("button", { name: /^☗5六歩/ }));
    expect(props.onSelect).toHaveBeenCalledWith(b);
    view.rerender(<StudyTreeDialog {...props} currentNodeId={b} />);
    expect(screen.getByText("1手目 ☗5六歩(57)", { selector: "output" })).toBeTruthy();
    openExits();
    fireEvent.click(candidates());
    click("解析 ▼");
    const filter = screen.getByRole("combobox");
    fireEvent.change(filter, { target: { value: "sente" } });
    filter.focus();
    const next = applyStudyOps(branched, [
        { type: "addMoves", parentId: a, moves: ["3c3d", "2g2f"] },
        putScoreOp(b, cp(100), { depth: 18 }),
    ]);
    view.rerender(
        <StudyTreeDialog
            {...props}
            currentNodeId={b}
            tree={buildStudyViewTree(next, TEST_LAYER_ID).tree}
            storedTree={next.tree}
        />,
    );
    expect(screen.getByText("1手目 ☗5六歩(57)", { selector: "output" })).toBeTruthy();
    expect(document.activeElement).toBe(filter);
    expect((filter as HTMLSelectElement).value).toBe("sente");
    expect(screen.getByRole("button", { name: "解析 ▲" })).toBeTruthy();
    expect(
        table()
            .getAllByRole("row")
            .slice(1)
            .map((row) => row.textContent),
    ).toEqual([expect.stringContaining("5六歩"), expect.stringContaining("2六歩")]);
    expect(screen.getByText(/並びはそのまま/)).toBeTruthy();
    table().getByRole("button", { name: /5六歩/ }).focus();
    const removed = applyStudyOps(next, [{ type: "deleteSubtree", nodeId: b }]);
    view.rerender(
        <StudyTreeDialog
            {...props}
            tree={buildStudyViewTree(removed, TEST_LAYER_ID).tree}
            storedTree={removed.tree}
        />,
    );
    expect(screen.queryByRole("switch", { name: "伸ばしていない候補を除く" })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole("complementary", { name: "局面へ移動" }));
});

it("棋譜の値の降順で開き、後手の手順の末尾がない理由を表示する", () => {
    const { props, a, branched } = fixture();
    const next = applyStudyOps(branched, [
        {
            type: "setSource",
            nodeId: a,
            value: { kind: "kif", score: cp(80), elapsedMs: null, pv: null },
        },
    ]);
    render(<StudyTreeDialog {...props} storedTree={next.tree} />);
    openExits();
    expect(screen.getByRole("button", { name: "棋譜の値 ▼" })).toBeTruthy();
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "gote" } });
    expect(screen.getByText("後手の手で終わる手順はありません")).toBeTruthy();
});

it("編集盤の Escape は先に駒の選択を取り消し、次で木を閉じる", () => {
    const { props } = fixture();
    const cancel = vi.fn();
    const dialog = (selected: boolean) => (
        <StudyTreeDialog
            {...props}
            renderBoard={() => (
                <ShogiBoard
                    grid={[[{ id: "5e", piece: null }]]}
                    onCancelSelection={selected ? cancel : undefined}
                />
            )}
        />
    );
    const view = render(dialog(true));
    const cell = screen.getByRole("button", { name: "5e 空マス" });
    cell.focus();
    fireEvent.keyDown(cell, { key: "Escape" });
    expect(cancel).toHaveBeenCalledOnce();
    expect(props.onOpenChange).not.toHaveBeenCalled();
    view.rerender(dialog(false));
    const next = screen.getByRole("button", { name: "5e 空マス" });
    next.focus();
    fireEvent.keyDown(next, { key: "Escape" });
    expect(props.onOpenChange).toHaveBeenCalledWith(false);
});

it("カードにマウスを置くと盤だけがプレビューに切り替わる", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { props } = fixture();
    render(<StudyTreeDialog {...props} />);
    const card = graph().getByRole("button", { name: /5六歩/ });
    fireEvent.pointerMove(card, { pointerType: "mouse" });
    const dock = within(screen.getByRole("complementary", { name: "局面" }));
    await act(() => vi.advanceTimersByTimeAsync(300));
    expect(dock.getByText("マウスを置いた手")).toBeTruthy();
    expect(dock.getByText(/5六歩/)).toBeTruthy();
    expect(dock.getByText("選んだ局面の読み方")).toBeTruthy();
});

it("768px から列表示を経て戻ると一覧にフォーカスし、Esc で一覧だけを閉じる", () => {
    const { happyDOM } = window as unknown as import("happy-dom").Window;
    const original = { width: window.innerWidth, height: window.innerHeight };
    happyDOM.setViewport({ width: 960, height: 1024 });
    try {
        const { props } = fixture();
        render(<StudyTreeDialog {...props} />);
        act(() => happyDOM.setViewport({ width: 768, height: 1024 }));
        click("一覧");
        const name = "局面へ移動";
        expect(document.activeElement).toBe(screen.getByRole("dialog", { name }));
        act(() => happyDOM.setViewport({ width: 960, height: 1024 }));
        expect(document.activeElement).not.toBe(screen.getByRole("complementary", { name }));
        act(() => happyDOM.setViewport({ width: 768, height: 1024 }));
        const overlay = screen.getByRole("dialog", { name });
        expect(document.activeElement).toBe(overlay);
        fireEvent.keyDown(overlay, { key: "Escape" });
        expect(overlay.isConnected).toBe(false);
        expect(props.onOpenChange).not.toHaveBeenCalled();
    } finally {
        act(() => happyDOM.setViewport(original));
    }
});

it.each([false, true])(
    "375px で欄を開く前の盤の開閉（折りたたみ %s）に戻り、選ぶと木にフォーカスする",
    (collapsed) => {
        const { happyDOM } = window as unknown as import("happy-dom").Window;
        const original = { width: window.innerWidth, height: window.innerHeight };
        happyDOM.setViewport({ width: 375, height: 812 });
        try {
            const { props, b, a, branched } = fixture();
            const next = applyStudyOps(branched, [
                { type: "addMoves", parentId: branched.tree.rootId, moves: ["pass"] },
            ]);
            const config = {
                ...props,
                storedTree: next.tree,
                tree: buildStudyViewTree(next, TEST_LAYER_ID).tree,
            };
            const view = render(<StudyTreeDialog {...config} />);
            if (collapsed) click("盤をたたむ");
            const trail = screen.getByRole("navigation", { name: "選んだ手までの道筋" });
            expect(trail.previousElementSibling?.textContent).toBe("局面");
            click("一覧");
            const overlay = screen.getByRole("dialog", { name: "局面へ移動" });
            expect(document.activeElement).toBe(overlay);
            fireEvent.keyDown(overlay, { key: "Escape" });
            expect(overlay.isConnected).toBe(false);
            expect(props.onOpenChange).not.toHaveBeenCalled();
            openExits();
            expect(screen.queryByRole("button", { name: "盤をたたむ" })).toBeNull();
            expect(screen.getByText("選んだ局面の読み方")).toBeTruthy();
            click("解析 ▼");
            fireEvent.change(screen.getByRole("combobox"), { target: { value: "sente" } });
            fireEvent.click(candidates());
            fireEvent.click(table().getByRole("button", { name: /5六歩/ }));
            expect(props.onSelect).toHaveBeenCalledWith(b);
            expect(screen.queryByRole("dialog", { name: "局面へ移動" })).toBeNull();
            expect(document.activeElement).toBe(screen.getByRole("region", { name: "変化の木" }));
            expect(
                screen.getByRole("button", { name: collapsed ? "盤を出す" : "盤をたたむ" }),
            ).toBeTruthy();
            view.rerender(
                <StudyTreeDialog
                    {...config}
                    currentNodeId={b}
                    live={{ nodeId: a, score: cp(1) }}
                />,
            );
            click("一覧");
            expect(screen.getByRole("button", { name: "解析 ▲" })).toBeTruthy();
            expect((screen.getByRole("combobox") as HTMLSelectElement).value).toBe("sente");
            expect(candidates().getAttribute("aria-checked")).toBe("false");
            expect(screen.getByText(/並びはそのまま/)).toBeTruthy();
            expect(table().getAllByRole("row")[1].textContent).toContain("5六歩");
        } finally {
            happyDOM.setViewport(original);
        }
    },
);

it.each([
    [1280, 800, 740, 27, 294],
    [1000, 1000, 610, 21, 288],
])(
    "盤の欄を %i × %i に収めて読み方の高さを空ける",
    (width, height, frameWidth, expectedCell, expectedWidth) => {
        function observeSize(callback: ResizeObserverCallback) {
            const observer = {
                observe(target: Element) {
                    callback(
                        [
                            {
                                target,
                                contentRect: {
                                    width: target.tagName === "SECTION" ? frameWidth : width,
                                    height,
                                },
                            } as ResizeObserverEntry,
                        ],
                        observer,
                    );
                },
                unobserve() {},
                disconnect() {},
            };
            return observer;
        }
        vi.stubGlobal("ResizeObserver", observeSize);
        try {
            const { props } = fixture();
            render(
                <StudyTreeDialog
                    {...props}
                    renderBoard={({ cellSize }) => <span>{cellSize}px のマス</span>}
                />,
            );
            const dock = screen.getByRole("complementary", { name: "局面" });
            expect(within(dock).getByText(`${expectedCell}px のマス`)).toBeTruthy();
            expect(dock.style.width).toBe(`${expectedWidth}px`);
            click("縮小");
            expect(screen.getByText("80%")).toBeTruthy();
            click("拡大");
            expect(screen.getByText("100%", { selector: "output" })).toBeTruthy();
        } finally {
            vi.unstubAllGlobals();
        }
    },
);

it.each([768, 1024])("%i px の移動欄は盤の帯を覆わない", (width) => {
    const { happyDOM } = window as unknown as import("happy-dom").Window;
    const original = { width: window.innerWidth, height: window.innerHeight };
    happyDOM.setViewport({ width, height: 800 });
    try {
        const { props } = fixture();
        render(<StudyTreeDialog {...props} renderBoard={() => <span>選んだ盤</span>} />);
        openExits();
        const dock = screen.getByRole("complementary", { name: "局面" });
        expect(dock.classList.contains("absolute")).toBe(width === 1024);
        expect(Boolean(within(dock).queryByText("選んだ盤"))).toBe(width === 1024);
        expect(within(dock).getByText("選んだ局面の読み方")).toBeTruthy();
        if (width < 1024)
            expect(dock.parentElement).not.toBe(
                screen.getByRole("dialog", { name: "局面へ移動" }).parentElement,
            );
    } finally {
        happyDOM.setViewport(original);
    }
});

it("手前の枝が増減しても道筋でフォーカスした手は同じ局面を選ぶ", () => {
    const { props, a, b, branched } = fixture();
    const line = applyStudyOps(branched, [{ type: "addMoves", parentId: b, moves: ["3c3d"] }]);
    const element = (doc: typeof line) => (
        <StudyTreeDialog
            {...props}
            currentNodeId={studyChildNodeId(b, "3c3d")}
            tree={buildStudyViewTree(doc, TEST_LAYER_ID).tree}
            storedTree={doc.tree}
        />
    );
    const view = render(element(line));
    const trail = within(screen.getByRole("navigation", { name: "選んだ手までの道筋" }));
    const button = trail.getByRole("button", { name: /5六歩/ });
    button.focus();
    const expanded = applyStudyOps(line, [{ type: "addMoves", parentId: a, moves: ["3c3d"] }]);
    for (const doc of [expanded, line]) {
        view.rerender(element(doc));
        expect(document.activeElement).toBe(button);
        fireEvent.click(button);
        expect(props.onSelect).toHaveBeenLastCalledWith(b);
    }
});

it.each(["しおり", "分岐点"])("%s の行は枝の増減後も同じ局面を指し、消えたら欄に戻る", (kind) => {
    const { props, a, b, branched } = fixture();
    const marked = applyStudyOps(branched, [
        { type: "setBookmark", nodeId: b, value: true },
        { type: "addMoves", parentId: b, moves: ["3c3d"] },
        { type: "addMoves", parentId: b, moves: ["8c8d"] },
    ]);
    const element = (doc: typeof marked) => (
        <StudyTreeDialog
            {...props}
            tree={buildStudyViewTree(doc, TEST_LAYER_ID).tree}
            storedTree={doc.tree}
        />
    );
    const view = render(element(marked));
    click(kind);
    const panel = screen.getByRole("complementary", { name: "局面へ移動" });
    const button = within(panel).getByRole("button", { name: /5六歩/ });
    button.focus();
    const expanded = applyStudyOps(marked, [{ type: "addMoves", parentId: a, moves: ["3c3d"] }]);
    view.rerender(element(expanded));
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(props.onSelect).toHaveBeenCalledWith(b);
    view.rerender(element(applyStudyOps(expanded, [{ type: "deleteSubtree", nodeId: b }])));
    expect(document.activeElement).toBe(panel);
});

it("解析順の固定後に増えた手順の末尾を通知し、同じ見出しで降順に組み直す", () => {
    const { props, a, b, branched } = fixture();
    const base = applyStudyOps(branched, [
        putScoreOp(a, cp(10), { depth: 20 }),
        putScoreOp(b, null, { depth: 20 }),
    ]);
    const element = (doc: typeof base) => (
        <StudyTreeDialog
            {...props}
            tree={buildStudyViewTree(doc, TEST_LAYER_ID).tree}
            storedTree={doc.tree}
        />
    );
    const view = render(element(base));
    openExits();
    fireEvent.click(candidates());
    const c = studyChildNodeId(base.tree.rootId, "2g2f");
    view.rerender(
        element(
            applyStudyOps(base, [
                { type: "addMoves", parentId: base.tree.rootId, moves: ["2g2f"] },
                putScoreOp(c, cp(90)),
            ]),
        ),
    );
    expect(screen.getByText(/並びはそのまま/)).toBeTruthy();
    const labels = () =>
        table()
            .getAllByRole("row")
            .slice(1)
            .map((row) => row.textContent);
    expect(labels()).toEqual(
        ["7六歩", "5六歩", "2六歩"].map((label) => expect.stringContaining(label)),
    );
    click("解析 ▼");
    expect(labels()).toEqual(
        ["2六歩", "7六歩", "5六歩"].map((label) => expect.stringContaining(label)),
    );
    expect(screen.queryByText(/並びはそのまま/)).toBeNull();
});

it("局面と一覧の表示を記憶し、盤を隠しても読み方と途中の読みを保つ", () => {
    const { props } = fixture();
    const content = (
        <StudyTreeDialog
            {...props}
            reading
            readingLine={{ score: cp(42), depth: 17, bestMove: null }}
            boardFooter={<input aria-label="読み方の設定" defaultValue="停止" />}
        />
    );
    const view = render(content);
    const toggle = (name: string) => screen.getByRole("button", { name });
    expect(toggle("局面").getAttribute("aria-pressed")).toBe("true");
    expect(toggle("一覧").getAttribute("aria-pressed")).toBe("true");
    const frame = screen.getByRole("region", { name: "変化の木" });
    const column = screen.getByRole("complementary", { name: "局面へ移動" });
    expect(frame.parentElement?.nextElementSibling).toBe(column);
    fireEvent.change(screen.getByRole("textbox", { name: "読み方の設定" }), {
        target: { value: "読む" },
    });
    click("一覧");
    expect(frame.parentElement?.nextElementSibling).toBeNull();
    click("局面");
    expect(screen.queryByRole("complementary", { name: "局面" })).toBeNull();
    const status = screen.getByRole("status", { name: "局面の読み" });
    expect(status.textContent).toContain("読んでいます");
    expect(status.textContent).toContain("+42 深さ 17");
    click("局面");
    expect(screen.getByDisplayValue("読む")).toBeTruthy();
    click("局面");
    view.unmount();
    render(content);
    expect(toggle("局面").getAttribute("aria-pressed")).toBe("false");
    expect(toggle("一覧").getAttribute("aria-pressed")).toBe("false");
});

it("一覧を明示的に開くとフォーカスし、同じ手順の末尾を押し直してもその手へ送る", () => {
    const { props } = fixture();
    render(<StudyTreeDialog {...props} />);
    const panel = () => screen.getByRole("complementary", { name: "局面へ移動" });
    expect(panel().contains(document.activeElement)).toBe(false);
    click("一覧");
    click("一覧");
    expect(document.activeElement).toBe(panel());
    openExits();
    fireEvent.click(candidates());
    const frame = screen.getByRole("region", { name: "変化の木" });
    Object.defineProperty(frame, "clientWidth", { value: 500 });
    frame.scrollLeft = 900;
    const scroll = vi.spyOn(frame, "scrollTo");
    fireEvent.click(table().getByRole("button", { name: /7六歩/ }));
    expect(props.onSelect).not.toHaveBeenCalled();
    expect(scroll).toHaveBeenCalledWith(expect.objectContaining({ left: 107 }));
});

it.each([
    [32, "text-wafuu-shu"],
    [-32, "text-wafuu-ai"],
    [0, "text-wafuu-sumi"],
] as const)("読みの値 %i を先手・後手の色で表示する", (value, color) => {
    const { props } = fixture();
    render(
        <StudyTreeDialog
            {...props}
            readingLine={{ score: cp(value), depth: 12, bestMove: null }}
        />,
    );
    click("局面");
    const summary = within(screen.getByRole("status", { name: "局面の読み" }));
    expect(summary.getByText(formatStudyScore(cp(value))).classList.contains(color)).toBe(true);
});

it("盤が選んだ手の先の局面を出している間は見出しだけを替え、矢印キーは木の手を移る", () => {
    const { a, props } = fixture();
    const onSelect = vi.fn();
    render(
        <StudyTreeDialog
            {...props}
            onSelect={onSelect}
            boardTitle="2手目 ☖8四歩(83)"
            renderBoard={() => <div>答えの盤</div>}
        />,
    );
    const dialog = screen.getByRole("dialog", { name: "変化の木" });
    expect(within(dialog).getAllByText("2手目 ☖8四歩(83)")).toHaveLength(2);
    expect(within(dialog).getByText("盤に出している手")).toBeTruthy();
    fireEvent.keyDown(dialog, { key: "ArrowLeft" });
    expect(onSelect).toHaveBeenCalledOnce();
    expect(onSelect).not.toHaveBeenCalledWith(a);
});
