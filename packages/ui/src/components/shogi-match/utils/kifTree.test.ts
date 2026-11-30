import { createInitialPositionState, getCurrentNode, getMovesToCurrent } from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import { buildKifTree, getKifuLeafLines } from "./kifTree";

const startSfen = "startpos";

describe("buildKifTree", () => {
    it("同じ手を一つのノードにまとめ、変化で本譜にない評価値とコメントを補う", () => {
        const tree = buildKifTree(
            createInitialPositionState(),
            startSfen,
            [{ usiMove: "7g7f" }, { usiMove: "3c3d" }],
            [
                {
                    parentMoveIndex: 0,
                    moveData: [{ usiMove: "3c3d", evalCp: 42, depth: 18, comment: "変化の注釈" }],
                },
            ],
        );

        expect(tree.nodes.size).toBe(3);
        expect(getCurrentNode(tree)).toMatchObject({
            usiMove: "3c3d",
            eval: { scoreCp: 42, depth: 18, normalized: true },
            comment: "変化の注釈",
        });
    });

    it("評価値とコメントが両方にあれば本譜を優先する", () => {
        const tree = buildKifTree(
            createInitialPositionState(),
            startSfen,
            [{ usiMove: "7g7f" }, { usiMove: "3c3d", evalCp: 0, comment: "本譜の注釈" }],
            [
                {
                    parentMoveIndex: 0,
                    moveData: [{ usiMove: "3c3d", evalMate: -3, comment: "変化の注釈" }],
                },
            ],
        );

        const node = getCurrentNode(tree);
        expect(node.comment).toBe("本譜の注釈");
        expect(node.eval?.scoreCp).toBe(0);
        expect(node.eval?.scoreMate).toBeUndefined();
    });

    it("本譜の評価値を残し、変化の深さと読み筋を補う", () => {
        const tree = buildKifTree(
            createInitialPositionState(),
            startSfen,
            [{ usiMove: "7g7f" }, { usiMove: "3c3d", evalCp: 42 }],
            [
                {
                    parentMoveIndex: 0,
                    moveData: [{ usiMove: "3c3d", depth: 18, pv: ["2g2f", "8c8d"] }],
                },
            ],
        );

        expect(tree.nodes.size).toBe(3);
        expect(getCurrentNode(tree).eval).toMatchObject({
            scoreCp: 42,
            depth: 18,
            pv: ["2g2f", "8c8d"],
        });
    });

    it("本譜に深さだけがあれば変化の評価値を補い、本譜の深さとコメントを残す", () => {
        const tree = buildKifTree(
            createInitialPositionState(),
            startSfen,
            [{ usiMove: "7g7f" }, { usiMove: "3c3d", depth: 12, comment: "本譜の注釈" }],
            [
                {
                    parentMoveIndex: 0,
                    moveData: [{ usiMove: "3c3d", evalMate: -3, depth: 20, comment: "変化の注釈" }],
                },
            ],
        );

        expect(getCurrentNode(tree)).toMatchObject({
            eval: { scoreMate: -3, depth: 12 },
            comment: "本譜の注釈",
        });
    });

    it("入れ子の変化を再掲された手に接続し、各 leaf までの手順を返す", () => {
        const tree = buildKifTree(
            createInitialPositionState(),
            startSfen,
            [{ usiMove: "7g7f" }, { usiMove: "3c3d" }, { usiMove: "2g2f" }],
            [
                {
                    parentMoveIndex: 0,
                    moveData: [{ usiMove: "3c3d" }, { usiMove: "6g6f" }],
                },
                {
                    parentMoveIndex: 3,
                    moveData: [{ usiMove: "5g5f" }],
                },
                {
                    parentMoveIndex: 4,
                    moveData: [{ usiMove: "8c8d" }],
                },
            ],
        );

        expect(tree.nodes.size).toBe(7);
        expect(getMovesToCurrent(tree)).toEqual(["7g7f", "3c3d", "2g2f"]);
        expect([...getKifuLeafLines(tree)]).toEqual([
            ["7g7f", "3c3d", "2g2f"],
            ["7g7f", "3c3d", "5g5f"],
            ["7g7f", "3c3d", "6g6f", "8c8d"],
        ]);
    });
});
