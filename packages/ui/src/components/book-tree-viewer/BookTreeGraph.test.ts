import {
    applyMoveWithState,
    type BookTree,
    type BookTreeNode,
    createInitialPositionState,
} from "@shogi/app-core";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BookTreeGraph, dockPlacement, layoutBookGraph } from "./BookTreeGraph";

const position = createInitialPositionState();
/** 親の番号の並びから木を作る（`parents[i]` が i 番の手の親）。 */
function treeOf(parents: (number | null)[]): BookTree {
    const nodes: BookTreeNode[] = parents.map((parent, id) => ({
        id,
        key: String(id),
        position,
        parent,
        children: [],
    }));
    for (const node of nodes) if (node.parent !== null) nodes[node.parent].children.push(node.id);
    return {
        nodes,
        firstByKey: new Map(),
    };
}
const rows = (tree: BookTree, open: (node: BookTreeNode) => boolean) =>
    Object.fromEntries(
        layoutBookGraph(tree, open).items.map(({ id, col, row }) => [id, [col, row]]),
    );

describe("dockPlacement（局面の欄の置き方）", () => {
    it("欄の上に手が入らない低い枠では、木に重ねずに左の列にする", () => {
        for (const height of [523, 525, 580]) {
            expect(dockPlacement(height, 965, true).column).toBe(true);
            expect(dockPlacement(height, 677, true)).toEqual(dockPlacement(height, 965, true));
        }
    });

    it("欄の上に手が入る高さでは、木の左下に重ねる", () => {
        for (const height of [650, 700, 800, 1012])
            expect(dockPlacement(height, 965, true).column).toBe(false);
    });
});

describe("layoutBookGraph", () => {
    it("最初の手は親と同じ行、分かれた手は、深い列の枝に押されずに親のすぐ下の行に置く", () => {
        // 0 → 1 → 2 → 3 / 2 → 4 / 2 → 5、0 → 6
        const tree = treeOf([null, 0, 1, 2, 2, 2, 0]);
        expect(rows(tree, () => true)).toEqual({
            0: [0, 0],
            1: [1, 0],
            2: [2, 0],
            3: [3, 0],
            4: [3, 1],
            5: [3, 2],
            6: [1, 1],
        });
    });
    it("先のある手は、同じ列の前の手から伸びる線と重ならない行に置く", () => {
        // 0 → 1 → {2, 3, 4}、0 → 5 → 6
        const tree = treeOf([null, 0, 1, 1, 1, 0, 5]);
        const placed = rows(tree, () => true);
        expect(placed[5]).toEqual([1, 3]);
        expect(placed[6]).toEqual([2, 3]);
    });
    it("閉じた手の先は置かない", () => {
        const tree = treeOf([null, 0, 1, 0]);
        expect(Object.keys(rows(tree, (node) => node.id !== 1))).toEqual(["0", "1", "3"]);
    });
});

describe("BookTreeGraph", () => {
    afterEach(() => {
        cleanup();
        vi.useRealTimers();
    });

    const studyJump = {
        kind: "forks" as const,
        nodeIds: [],
        onKindChange: () => {},
        bookmarked: new Set<number>(),
        exits: () => null,
        positionVisible: true,
        listVisible: false,
        setPositionVisible: () => {},
        setListVisible: () => {},
    };

    it("手に80msマウスを置くと局面が切り替わり、欄を離れて300msで選択局面に戻る", async () => {
        const tree = treeOf([null, 0]);
        tree.nodes[1].move = "7g7f";
        tree.nodes[1].position = applyMoveWithState(position, "7g7f").next;
        render(
            createElement(BookTreeGraph, {
                tree,
                studyJump,
                valueFor: () => undefined,
                selected: 0,
                explore: true,
                onSelect: () => {},
            }),
        );
        const dock = screen.getByRole("complementary", { name: "局面" });
        const move = screen.getByRole("button", { name: /^☗7六歩/ });
        vi.useFakeTimers({ shouldAdvanceTime: true });
        const advance = (ms: number) =>
            act(async () => {
                await vi.advanceTimersByTimeAsync(ms);
            });
        fireEvent.pointerMove(move, { pointerType: "mouse" });
        expect(dock.textContent).toContain("選んでいる手");
        await advance(80);
        expect(dock.textContent).toContain("1手目 ☗7六歩(77)");
        fireEvent.pointerLeave(move);
        fireEvent.pointerEnter(dock);
        await advance(300);
        expect(dock.textContent).toContain("マウスを置いた手");
        fireEvent.pointerLeave(dock);
        await advance(100);
        expect(dock.textContent).toContain("マウスを置いた手");
        await advance(200);
        expect(dock.textContent).toContain("選んでいる手");
    });
    // 0 → 1 → 2 → … → 42（1 の先に 41 手）、0 → 43
    const parents = [null, 0, ...Array.from({ length: 41 }, (_, index) => index + 1), 0];
    const draw = (selected: number) =>
        render(
            createElement(BookTreeGraph, {
                tree: treeOf(parents),
                studyJump,
                valueFor: () => undefined,
                selected,
                onSelect: () => {},
            }),
        );
    it("後ろに兄弟のある大きな枝は初めからたたみ、先の手の数を添える", () => {
        const { container } = draw(0);
        expect(screen.getByRole("button", { name: /の先を開く（41 手）/ }).textContent).toBe(
            "41手",
        );
        expect(container.querySelector('[data-node="2"]')).toBeNull();
        expect(container.querySelector('[data-node="43"]')).not.toBeNull();
    });
    it("同じ局面から出る手が 2 つ以上あれば帯で囲む", () => {
        const { container } = draw(0);
        const bands = [...container.querySelectorAll("section rect")];
        expect(bands).toHaveLength(1);
        expect(Number(bands[0].getAttribute("height"))).toBeGreaterThan(26);
    });
    it("たたんだ枝の中の手を選ぶと、その枝を開く", () => {
        const { container } = draw(2);
        expect(container.querySelector('[data-node="2"]')).not.toBeNull();
        expect(container.querySelector('[data-node="3"]')).not.toBeNull();
    });
    it("Shift を押しながら開くと、先のたたんだ枝もまとめて開く", () => {
        // 0 → 1 → 2 → 3 → … → 43（2 の先に 41 手）、1 → 44、0 → 45
        const nested = [null, 0, 1, ...Array.from({ length: 41 }, (_, index) => index + 2), 1, 0];
        const drawNested = () =>
            render(
                createElement(BookTreeGraph, {
                    tree: treeOf(nested),
                    studyJump,
                    valueFor: () => undefined,
                    selected: 0,
                    onSelect: () => {},
                }),
            );
        const plain = drawNested();
        fireEvent.click(screen.getByRole("button", { name: /の先を開く（43 手）/ }));
        expect(plain.container.querySelector('[data-node="2"]')).not.toBeNull();
        expect(plain.container.querySelector('[data-node="3"]')).toBeNull();
        cleanup();
        const deep = drawNested();
        fireEvent.click(screen.getByRole("button", { name: /の先を開く（43 手）/ }), {
            shiftKey: true,
        });
        expect(deep.container.querySelector('[data-node="3"]')).not.toBeNull();
    });
    it("たたんだ枝は開ける", () => {
        const { container } = draw(0);
        fireEvent.click(screen.getByRole("button", { name: /の先を開く（41 手）/ }));
        expect(container.querySelector('[data-node="2"]')).not.toBeNull();
    });
});
