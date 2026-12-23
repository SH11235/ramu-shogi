import type { BookTree, BookTreeNode } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import {
    formatRecordMove,
    type MoveDisplayNotation,
    parseToSquare,
} from "../../notation/moveDisplay";

export function moveLabel(
    tree: BookTree,
    node: BookTreeNode,
    notation: MoveDisplayNotation,
): string {
    if (node.parent === null || !node.move) return t("book.position.startLabel");
    const parent = tree.nodes[node.parent];
    return formatRecordMove(
        notation,
        node.move,
        parent.position.turn,
        parent.position.board,
        parseToSquare(parent.move ?? ""),
    );
}

/** 評価値の色。先手よし（正）は先手の印と同じ朱、後手よし（負）は藍。 */
export function valueClass(value: number) {
    if (value > 0) return "text-wafuu-shu";
    if (value < 0) return "text-wafuu-ai";
    return "text-wafuu-sumi-light";
}
