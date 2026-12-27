import type { BookMove } from "@shogi/book-client";

/** 最善との差がこれを超える手は、初めは出さない。 */
const NEAR = 30;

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
    const shown = moves.filter(
        ({ usi, loss, origin }, i) =>
            i === 0 ||
            origin !== "book" ||
            kept.includes(usi) ||
            (i < limit && (scored ? loss !== null && loss <= NEAR : true)),
    );
    // 残りが 1 手なら、「ほか 1」と書く行にその手を出せる。
    return moves.length - shown.length <= 1 ? moves : shown;
}
