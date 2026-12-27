import type { BookMove } from "@shogi/book-client";

/** 最善との差がこれを超える手は、初めは出さない。 */
const NEAR = 30;
/** 差によらず出す手の数。1 行だけだと、手が 1 つしか無いように見える。 */
const LEAST = 3;
/** 出す手の間に隠れるのがこの数までなら、その手も出す。順位が飛ぶと、行が消えたように見える。 */
const GAP = 2;

/** `shown` の手に、その間の少しの手を足したもの。 */
function fillGaps(ranked: readonly string[], shown: ReadonlySet<string>) {
    const filled = new Set(shown);
    let from = -1;
    ranked.forEach((usi, i) => {
        if (!shown.has(usi)) return;
        if (from >= 0 && i - from - 1 <= GAP) {
            for (const between of ranked.slice(from + 1, i)) filled.add(between);
        }
        from = i;
    });
    return filled;
}

/**
 * 初めに見せる手。最善に近い手を `limit` 手までと、利用者が足した手と、`kept` の手。残りは「ほか n」に
 * まとめる。
 */
export function shortlist(
    moves: readonly BookMove[],
    limit: number,
    kept: readonly (string | null)[] = [],
): readonly BookMove[] {
    // 値の無い定跡では、差で選べない。
    const scored = moves.at(0)?.value != null;
    const picked = moves.filter(
        ({ usi, loss, origin }, i) =>
            i < Math.min(limit, LEAST) ||
            origin !== "book" ||
            kept.includes(usi) ||
            (i < limit && (scored ? loss !== null && loss <= NEAR : true)),
    );
    const names = (list: readonly BookMove[]) => list.map(({ usi }) => usi);
    const filled = fillGaps(names(moves), new Set(names(picked)));
    const shown = moves.filter(({ usi }) => filled.has(usi));
    // 残りが 1 手なら、「ほか 1」と書く行にその手を出せる。
    return moves.length - shown.length <= 1 ? moves : shown;
}
