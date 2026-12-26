import type { AddedGroup, CutRequest, CutResult } from "@shogi/book-client";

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

/** `.db` は索引ができるまで局面数が分からないので、`positions` が null なら大きさで比べる。 */
interface BookSize {
    positions: number | null;
    bytes: number;
}

/** 最後までたどると、分の単位で待つ定跡。 */
const isLarge = ({ positions, bytes }: BookSize) =>
    positions === null ? bytes > 200 * 2 ** 20 : positions > 2_000_000;

/** 自分の手は 1 つに決め、相手の手は広めに備える。いまの手番の側を自分とみなす。 */
export function initialConditions(turn: "sente" | "gote", book: BookSize): ChosenConditions {
    return {
        margins: {
            sente: turn === "sente" ? 0 : REPLY_MARGIN,
            gote: turn === "gote" ? 0 : REPLY_MARGIN,
        },
        maxPlies: isLarge(book) ? 20 : null,
    };
}

/** 切り出した定跡が元の半分を超えるなら、元に対する割合。 */
export function largeShare({ file, positions }: CutResult, original: BookSize): number | null {
    const share =
        original.positions === null
            ? file.size / Math.max(1, original.bytes)
            : positions / Math.max(1, original.positions);
    return share > 0.5 ? Math.min(100, Math.round(100 * share)) : null;
}
