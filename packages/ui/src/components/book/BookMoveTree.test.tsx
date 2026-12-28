import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    BookMoveTree,
    type BookMoveTreeProps,
    type BookTreeBox,
    type BookTreeNode,
    BookTreeZoom,
} from "./BookMoveTree";
import { movePointer, stubHover } from "./look-test-support";

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

const node = (key: string, children: number[], part: Partial<BookTreeNode> = {}): BookTreeNode => ({
    key,
    children,
    onPath: false,
    kind: "move",
    fan: null,
    ...part,
});

/** 根から 2 手目へ進んだ所。2 手目の候補が 2 つと「ほか 3」。 */
const NODES = [
    node("/", [1, 2], { onPath: true, fan: true }),
    node("/a/", [3, 4, 5], { onPath: true, fan: true }),
    node("/b/", [], { fan: false }),
    node("/a/c/", [6], { onPath: true }),
    node("/a/d/", []),
    node("/a/+", [], { kind: "more" }),
    node("/a/c/=", [], { kind: "note" }),
];
const NAMES = ["開始", "2六歩", "7六歩", "8四歩", "3四歩", "ほか3", "20手目に戻る"];

const LABELS: BookMoveTreeProps["labels"] = {
    tree: "定跡の木",
    start: "開始",
    ply: (n) => `${n}手目`,
    value: "評価値",
    ahead: "続き",
    noValue: "値なし",
    open: (move) => `${move} の先を開く`,
    close: (move) => `${move} の先をたたむ`,
    toCurrent: "いまの局面へ",
};

function show(props: Partial<BookMoveTreeProps> = {}) {
    const all: BookMoveTreeProps = {
        nodes: NODES,
        describe: (id) => ({
            text: NAMES[id],
            label: NAMES[id],
            ...(id > 0 && id < 5 && { mark: "☗", value: id * 10 }),
            ...((id === 3 || id === 4) && { ahead: `${id}手` }),
        }),
        current: 1,
        startPly: 0,
        zoom: 1,
        onZoom: vi.fn(),
        onSelect: vi.fn(),
        onToggle: vi.fn(),
        onMore: vi.fn(),
        contain: true,
        labels: LABELS,
        ...props,
    };
    return { ...all, ...render(<BookMoveTree {...all} />) };
}
const button = (name: string) => screen.getByRole("button", { name });

describe("BookMoveTree", () => {
    it("いまの手だけに印を付け、手でない所は押せる手にしない", () => {
        const { container } = show();
        const marked = container.querySelectorAll("[aria-current]");
        expect([...marked].map((at) => at.getAttribute("aria-label"))).toEqual(["2六歩"]);
        expect(container.querySelectorAll("[data-tree-move]")).toHaveLength(5);
        expect(screen.getByText("20手目に戻る").closest("button")).toBeNull();
    });

    it("手・開閉・ほかを押し分ける", () => {
        const { onSelect, onToggle, onMore } = show();
        fireEvent.click(button("3四歩"));
        expect(onSelect).toHaveBeenCalledExactlyOnceWith(4);
        fireEvent.click(button("7六歩 の先を開く"));
        expect(onToggle).toHaveBeenLastCalledWith(2);
        fireEvent.click(button("2六歩 の先をたたむ"));
        expect(onToggle).toHaveBeenLastCalledWith(1);
        fireEvent.click(button("ほか3"));
        expect(onMore).toHaveBeenCalledExactlyOnceWith(5);
        expect(onSelect).toHaveBeenCalledTimes(1);
    });

    it("「ほか」を出した後の「たたむ」も、手ではなく開閉として押せる", () => {
        const fold = node("/a/+", [], { kind: "fold" });
        const nodes = NODES.map((at, id) => (id === 5 ? fold : at));
        const describe = (id: number) => {
            const text = id === 5 ? "たたむ" : NAMES[id];
            return { text, label: text };
        };
        const { onSelect, onMore } = show({ nodes, describe });
        fireEvent.click(button("たたむ"));
        expect(onMore).toHaveBeenCalledExactlyOnceWith(5);
        expect(onSelect).not.toHaveBeenCalled();
    });

    it("手に添える言葉は手の名前の後に、先の長さはいつも「最善の続き」の列に書く", () => {
        const describe = (id: number) => ({
            text: NAMES[id],
            label: NAMES[id],
            ...(id === 3 && { value: 10, ahead: "6手", tag: "足した手" }),
        });
        show({ describe });
        expect(button("8四歩").textContent).toBe("8四歩足した手+106手");
    });

    it("続けて 2 回押しても、動いてきた別の手へは進まない", () => {
        const now = vi.spyOn(performance, "now").mockReturnValue(1000);
        const { onSelect } = show();
        fireEvent.click(button("8四歩"));
        now.mockReturnValue(1200);
        fireEvent.click(button("3四歩"));
        expect(onSelect).toHaveBeenCalledTimes(1);
        now.mockReturnValue(1600);
        fireEvent.click(button("3四歩"));
        expect(onSelect).toHaveBeenLastCalledWith(4);
    });

    it("値の列の名前は、どの列にも書き、検討の間は次の手の列だけ替える", () => {
        const reads = { value: "定跡", ahead: "今の読み" };
        const { container } = show({ labels: { ...LABELS, reads } });
        const header = container.querySelector("[aria-hidden=true].sticky");
        expect([...(header?.children ?? [])].map((at) => at.textContent)).toEqual([
            "開始",
            "1手目評価値続き",
            "2手目定跡今の読み",
            "3手目評価値続き",
        ]);
    });

    it("矢印と同じ色で塗るのは、定跡の最善では手番の印、検討の間は矢印の印と箱の全体にする", () => {
        const describe = (read?: BookTreeBox["read"]) => (id: number) => ({
            text: NAMES[id],
            label: NAMES[id],
            ...(id > 0 && { mark: "☗" as const, value: 10 }),
            ...(id === 3 && { best: true, read }),
        });
        const { unmount } = show({ describe: describe() });
        expect(button("8四歩").textContent).toBe("18四歩+10");
        expect(button("3四歩").textContent).toBe("☗3四歩+10");
        unmount();
        show({ describe: describe({ score: { kind: "cp", value: 82 }, mate: "詰み" }) });
        expect(button("8四歩").textContent).toBe("8四歩+10+82");
        expect(button("8四歩").querySelector("svg")?.classList).toContain("fill-wafuu-shu");
        expect(button("8四歩").classList).toContain("bg-wafuu-shu/15");
        expect(button("3四歩").classList).not.toContain("bg-wafuu-shu/15");
    });

    it("マウスを乗せて知らせるのは、いまの局面の候補だけ", () => {
        const onHover = vi.fn();
        show({ onHover });
        stubHover();
        const over = (name: string) => movePointer(button(name));
        over("7六歩");
        over("ほか3");
        expect(onHover).not.toHaveBeenCalled();
        over("3四歩");
        expect(onHover).toHaveBeenLastCalledWith(4);
        fireEvent.pointerLeave(button("3四歩"), { pointerType: "mouse" });
        expect(onHover).toHaveBeenLastCalledWith(null);
    });

    it("自分で送った先に手が 1 つも無ければ、いまの手順の手まで縦に送る", () => {
        vi.useFakeTimers();
        const size = (length: number) => ({ configurable: true, get: () => length });
        const scrollTo = vi.fn();
        const { container } = show();
        const tree = container.querySelector("section") as HTMLElement;
        Object.defineProperties(tree, {
            clientWidth: size(400),
            clientHeight: size(200),
            scrollTo: { value: scrollTo },
        });
        const send = (top: number) => {
            tree.scrollTop = top;
            fireEvent.scroll(tree);
            vi.advanceTimersByTime(300);
        };
        send(0);
        expect(scrollTo).not.toHaveBeenCalled();
        send(900);
        expect(scrollTo).toHaveBeenCalledExactlyOnceWith(
            expect.objectContaining({ left: 0, top: 0 }),
        );
        vi.useRealTimers();
    });

    it("拡大・縮小は 1 段ずつ動かし、いちばん小さい所では縮小を押せない", () => {
        const onZoom = vi.fn();
        const labels = { zoomIn: "拡大", zoomOut: "縮小" };
        const { rerender } = render(<BookTreeZoom zoom={1} onZoom={onZoom} labels={labels} />);
        fireEvent.click(button("縮小"));
        expect(onZoom).toHaveBeenLastCalledWith(0.8);
        rerender(<BookTreeZoom zoom={0.64} onZoom={onZoom} labels={labels} />);
        expect(button("縮小")).toHaveProperty("disabled", true);
        fireEvent.click(button("拡大"));
        expect(onZoom).toHaveBeenCalledTimes(2);
    });
});
