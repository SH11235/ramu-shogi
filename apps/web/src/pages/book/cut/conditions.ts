import type { AddedGroup, CutRequest, CutSize } from "@shogi/book-client";

/** 1 位との差の選択肢。null は全部。 */
export const MARGINS = [0, 10, 30, null] as const;
/** 何手先まで。null は最後まで。 */
export const PLIES = [20, 40, null] as const;

export type Margin = (typeof MARGINS)[number];

export interface ChosenConditions {
    margins: { sente: Margin; gote: Margin };
    maxPlies: (typeof PLIES)[number];
}

/** 同じものが切り出される間は変わらない印。足した手も切り出しに入る。 */
export const cutKey = (request: CutRequest, groups: readonly AddedGroup[]) =>
    JSON.stringify([request, groups.map(({ id }) => id)]);

const REPLY_MARGIN = 30;

/** 自分の手は 1 つに決め、相手の手は広めに備える。いまの手番の側を自分とみなす。 */
export function initialConditions(turn: "sente" | "gote"): ChosenConditions {
    return {
        margins: {
            sente: turn === "sente" ? 0 : REPLY_MARGIN,
            gote: turn === "gote" ? 0 : REPLY_MARGIN,
        },
        maxPlies: null,
    };
}

/**
 * 切り出した定跡が元の半分を超えるなら、元に対する割合。
 * `.db` は索引ができるまで局面数が分からないので、大きさで比べる。
 */
export function largeShare(
    size: CutSize,
    original: { positions: number | null; bytes: number },
): number | null {
    const share =
        original.positions === null
            ? size.bytes / Math.max(1, original.bytes)
            : size.positions / Math.max(1, original.positions);
    return share > 0.5 ? Math.min(100, Math.round(100 * share)) : null;
}
