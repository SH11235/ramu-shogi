import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BookMoveTree, type BookMoveTreeProps, type BookTreeNode } from "./BookMoveTree";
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
const NAMES = ["開始", "2六歩", "7六歩", "8四歩", "3四歩", "ほか3", "20手目に合流"];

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
        labels: {
            tree: "定跡の木",
            start: "開始",
            ply: (n) => `${n}手目`,
            value: "評価値",
            ahead: "続き",
            noValue: "値なし",
            open: (move) => `${move} の先を開く`,
            close: (move) => `${move} の先をたたむ`,
            zoomIn: "拡大",
            zoomOut: "縮小",
            toCurrent: "いまの局面へ",
        },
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
        expect(screen.getByText("20手目に合流").closest("button")).toBeNull();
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

    it("評価値と続きの見出しは、いまの局面の候補の列にだけ出す", () => {
        const { container } = show();
        const header = container.querySelector("[aria-hidden=true].sticky");
        expect([...(header?.children ?? [])].map((at) => at.textContent)).toEqual([
            "開始",
            "1手目",
            "2手目評価値続き",
            "3手目",
        ]);
    });

    it("検討の間は、読んだ値を評価値の横に並べ、上位から外れた値は色を外す", () => {
        show({
            describe: (id) => ({
                text: NAMES[id],
                label: NAMES[id],
                ...(id > 0 && { mark: "☗", value: 10 }),
                ...(id === 3 && {
                    read: { score: { kind: "cp", value: 82 }, past: "深さ 10", mate: "詰み" },
                }),
            }),
        });
        const read = screen.getByText("+82");
        expect(button("8四歩").contains(read)).toBe(true);
        expect(read.className).toContain("text-wafuu-sumi-light");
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

    it("拡大率を渡さない画面では、拡大・縮小のボタンを出さない", () => {
        const { onZoom, unmount } = show();
        fireEvent.click(button("縮小"));
        expect(onZoom).toHaveBeenCalledExactlyOnceWith(0.8);
        unmount();
        show({ onZoom: undefined });
        expect(screen.queryByRole("button", { name: "縮小" })).toBeNull();
    });
});
