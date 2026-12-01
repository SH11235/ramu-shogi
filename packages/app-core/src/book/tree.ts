import { createInitialPositionState, type PositionState } from "../game/board";
import { parseStudySfen } from "../study/sfen";
import { normalizeBookKey, positionToBookKey } from "./book";
import { applyUsiMoveStrict } from "./usi-move";

export interface BookTreeNode {
    id: number;
    key: string;
    position: PositionState;
    parent: number | null;
    move?: string;
    /** 親の局面の定跡に登録された手か（false は、登録は無いが定跡の局面へつながる合法手） */
    inBook?: boolean;
    children: number[];
    status: "pending" | "ready" | "error" | "merge";
    mergeTo?: number;
    error?: string;
}
export interface BookTree {
    nodes: BookTreeNode[];
    firstByKey: Map<string, number>;
}

/**
 * 貼られた局面（`sfen …`・盤面だけの SFEN・`position startpos|sfen … moves …`）を、定跡の局面のキーにする。
 * 読めなければ投げる。
 */
export function bookKeyFromPositionText(text: string): string {
    const tokens = text.trim().split(/\s+/);
    if (tokens[0] === "position") tokens.shift();
    const movesAt = tokens.indexOf("moves");
    const head = movesAt === -1 ? tokens : tokens.slice(0, movesAt);
    const moves = movesAt === -1 ? [] : tokens.slice(movesAt + 1);
    let state =
        head.length === 1 && head[0] === "startpos"
            ? createInitialPositionState()
            : parseStudySfen(normalizeBookKey(head.join(" ")));
    for (const move of moves) {
        const result = applyUsiMoveStrict(state, move);
        if (!result.ok) throw new Error(`指せない手です: ${move}`);
        state = result.next;
    }
    return positionToBookKey(state);
}
