import type { Player, PositionState } from "./board";
import { isKingInCheck } from "./csa-move";
import { getCurrentNode, type KifuNode, type KifuTree } from "./kifu-tree";
import { positionToSfen } from "./position-sfen";
import type { GameResult } from "./result";

const positionKeys = new WeakMap<PositionState, string>();

function keyOf(position: PositionState): string {
    // 対局サーバーと同じく、手数と残りパス権は局面の同一性に含めない。
    let key = positionKeys.get(position);
    if (key === undefined) {
        key = positionToSfen(position);
        positionKeys.set(position, key);
    }
    return key;
}

/** 現在の手順だけを遡り、同一局面4回のうち最初と最後の間の王手を調べる。 */
export function repetitionResult(tree: KifuTree): GameResult | null {
    const current = getCurrentNode(tree);
    if (current.ply < 6) return null;
    const currentKey = keyOf(current.positionAfter);
    const interval: PositionState[] = [];
    let matches = 0;
    let node: KifuNode | undefined = current;
    while (node) {
        if (
            node.positionAfter.turn === current.positionAfter.turn &&
            keyOf(node.positionAfter) === currentKey
        ) {
            if (++matches === 4) break;
        }
        interval.push(node.positionAfter);
        node = node.parentId === null ? undefined : tree.nodes.get(node.parentId);
    }
    if (matches < 4) return null;
    const continuous = { sente: true, gote: true };
    for (const position of interval) {
        const mover = position.turn === "sente" ? "gote" : "sente";
        if (continuous[mover] && !isKingInCheck(position)) continuous[mover] = false;
    }
    if (continuous.sente !== continuous.gote) {
        const loser: Player = continuous.sente ? "sente" : "gote";
        return {
            reason: { kind: "perpetual_check", loser },
            winner: loser === "sente" ? "gote" : "sente",
            totalMoves: current.ply,
        };
    }
    return { reason: { kind: "repetition" }, winner: null, totalMoves: current.ply };
}
