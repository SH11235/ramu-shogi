import type { AddedGroup, AddedStep } from "@shogi/book-client";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { bookLayout } from "../layout";
import { useBookLine } from "../useBookLine";
import { startView } from "../view";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { AnalyzePanel } from "./AnalyzePanel";
import type { Reading } from "./reading";

const read = vi.hoisted(() => ({ current: null as Reading | null }));
vi.mock("./useBookReader", () => ({
    useBookReader: () => ({
        readings: new Map(read.current ? [[read.current.sfen, read.current]] : []),
        ready: true,
        trouble: null,
    }),
}));

const { book, setState } = createTestBook({ "": "2g2f:44 9g9f:40" });
const VIEW = { ...startView({ start: HIRATE, startPly: 0, moves: [] }), panel: "analyze" as const };
const analysis = {
    reading: true,
    failed: false,
    start: () => undefined,
    stop: () => undefined,
    fail: () => undefined,
    toggle: () => undefined,
};

let groups: AddedGroup[] = [];
const setGroups = (next: AddedGroup[]) => {
    groups = next;
    setState({ additions: { ...book.getState().additions, groups, moves: groups.length } });
};
const additions = {
    add: vi.fn(async (steps: AddedStep[]) => {
        const group = {
            id: `${groups.length}`,
            addedAt: 0,
            steps,
            line: VIEW.line,
            connected: true,
        };
        setGroups([...groups, group]);
        return group;
    }),
    remove: vi.fn(async (id: string) => {
        const group = groups.find((found) => found.id === id) as AddedGroup;
        setGroups(groups.filter((found) => found !== group));
        return group;
    }),
};
const notify = vi.fn();

function Page() {
    const state = book.getState();
    const viewer = {
        ...useBookLine(book, VIEW, state.additions),
        book: { ...book, additions },
        state,
        view: VIEW,
        layout: bookLayout(1280, 800),
        actions: { notify },
        setBoardMarks: () => undefined,
    } as unknown as BookViewer;
    return (
        <BookViewerContext value={viewer}>
            <AnalyzePanel analysis={analysis} exporting={false} />
        </BookViewerContext>
    );
}

/** 良い順の `手:値`。 */
function reading(depth: number, moves: string): Reading {
    return {
        sfen: HIRATE,
        depth,
        running: true,
        moves: moves.split(" ").map((entry) => {
            const [usi, value] = entry.split(":");
            return { usi, depth, score: { kind: "cp", value: Number(value) }, pv: [] };
        }),
    };
}

let rerender: () => Promise<void>;
/** 読みが進んだ。 */
async function advance(depth: number, moves: string, ms = 5000) {
    read.current = reading(depth, moves);
    await rerender();
    await act(() => vi.advanceTimersByTimeAsync(ms));
}
const press = async (key: string) => {
    fireEvent.keyDown(document.body, { key });
    await rerender();
    await act(() => vi.advanceTimersByTimeAsync(1000));
};

beforeEach(async () => {
    vi.useFakeTimers();
    read.current = reading(10, "9g9f:20 1g1f:10");
    const page = render(<Page />);
    rerender = async () => {
        page.rerender(<Page />);
        await act(() => vi.advanceTimersByTimeAsync(0));
    };
    // 候補手と「この先」が届くまで。
    for (let i = 0; i < 3; i++) await act(() => vi.advanceTimersByTimeAsync(500));
});
afterEach(() => {
    vi.useRealTimers();
    setGroups([]);
    vi.clearAllMocks();
});

it("A は足すか値を替えるだけで、足した手を取り消さない", async () => {
    await press("a");
    expect(additions.add.mock.lastCall?.[0]).toMatchObject([{ usi: "9g9f", value: 20, depth: 10 }]);
    expect(screen.getByText("☗9六歩 を +20 に替えた")).toBeTruthy();

    await press("a");
    expect(additions.add).toHaveBeenCalledTimes(1);
    expect(additions.remove).not.toHaveBeenCalled();

    await advance(11, "9g9f:30 1g1f:10");
    await press("a");
    expect(groups).toMatchObject([{ steps: [{ usi: "9g9f", value: 30, depth: 11 }] }]);
    expect(screen.getByText("☗9六歩 を +30 に替えた")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "9六歩 取り消す" }));
    await rerender();
    expect(groups).toEqual([]);
    expect(notify.mock.lastCall?.[0].message).toBe("☗9六歩 を取り消した");
});

it("選ばないうちに並べ替えでボタンの手が替わった直後は、押しても足さない", async () => {
    await advance(11, "1g1f:40 9g9f:20", 200);
    const button = screen.getByRole("button", { name: "1六歩 を定跡に足す" });
    fireEvent.click(button);
    expect(additions.add).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(400));
    fireEvent.click(button);
    expect(additions.add.mock.lastCall?.[0]).toMatchObject([{ usi: "1g1f" }]);
    await rerender();
    expect(screen.getByText("☗1六歩 を足した")).toBeTruthy();
});

it("自分で選んだ手は、続けて押してもすぐに足す", async () => {
    fireEvent.keyDown(document.body, { key: "2" });
    fireEvent.keyDown(document.body, { key: "a" });
    expect(additions.add.mock.lastCall?.[0]).toMatchObject([{ usi: "1g1f" }]);
});

it("選んだ手が上位から外れたら、値と一緒に、それを読んだ深さを出す", async () => {
    fireEvent.keyDown(document.body, { key: "2" });
    await advance(18, "9g9f:20 3g3f:15");
    const row = (name: RegExp) => screen.getByRole("button", { name });
    expect(row(/^1六歩 検討 \+10/).textContent).toContain("深さ 10");
    expect(row(/^3六歩 検討/).textContent).not.toContain("深さ");
});

it("定跡に入らない大きさの値は、足せない理由を知らせる", async () => {
    const error = Object.assign(new Error(), { name: "BookError", code: "outOfRange" });
    additions.add.mockRejectedValueOnce(error);
    await press("a");
    expect(notify.mock.lastCall?.[0].message).toContain("範囲を超えていて、足せない");
    expect(screen.queryByText(/に替えた$/)).toBeNull();
});
