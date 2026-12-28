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

/** `.db` は索引ができるまで局面数が分からないので、`positions` が null なら大きさで比べる。 */
interface BookSize {
    positions: number | null;
    bytes: number;
}

/** 最後までたどると、分の単位で待つ定跡。 */
const isLarge = ({ positions, bytes }: BookSize) =>
    positions === null ? bytes > 200 * 2 ** 20 : positions > 2_000_000;

/** 初めは全部を残す。枝を落とすのは、待てない大きさの定跡だけにする。 */
export function initialConditions(book: BookSize): ChosenConditions {
    const large = isLarge(book);
    const margin = large ? 30 : null;
    return { margins: { sente: margin, gote: margin }, maxPlies: large ? 20 : null };
}

/** 切り出した定跡が元の半分を超えるなら、元に対する割合。 */
export function largeShare({ file, positions }: CutResult, original: BookSize): number | null {
    const share =
        original.positions === null
            ? file.size / Math.max(1, original.bytes)
            : positions / Math.max(1, original.positions);
    return share > 0.5 ? Math.min(100, Math.round(100 * share)) : null;
}
