import type { BookMove } from "@shogi/book-client";
import type { ShownRule } from "../layout";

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

/** 最善に近い手を、上から `limit` 手まで。 */
function pickNear(moves: readonly BookMove[], limit: number, isKept: (move: BookMove) => boolean) {
    // 値の無い定跡では、差で選べない。
    const scored = moves.at(0)?.value != null;
    const picked = moves.filter(
        (move, i) =>
            i < Math.min(limit, LEAST) ||
            isKept(move) ||
            (i < limit && (scored ? move.loss !== null && move.loss <= NEAR : true)),
    );
    const names = (list: readonly BookMove[]) => list.map(({ usi }) => usi);
    const filled = fillGaps(names(moves), new Set(names(picked)));
    return moves.filter(({ usi }) => filled.has(usi));
}

/** 1 位の手と残す手に、合わせて `limit` 手になるまで上から足す。 */
function pickTop(moves: readonly BookMove[], limit: number, isKept: (move: BookMove) => boolean) {
    const [first, ...others] = moves;
    let room = limit - 1 - others.filter(isKept).length;
    return moves.filter((move) => move === first || isKept(move) || room-- > 0);
}

/**
 * 初めに見せる手。1 位の手、利用者が足した手、`kept` の手は、いつも入れる。残りは「ほか n」にまとめる。
 * 数手しか入らない低い欄では、送れば見える所まで、最善に近い手を続ける。
 */
export function shortlist(
    moves: readonly BookMove[],
    { fits, near }: ShownRule,
    kept: readonly (string | null)[] = [],
): readonly BookMove[] {
    const isKept = ({ usi, origin }: BookMove) => origin !== "book" || kept.includes(usi);
    const close = near > 0 ? pickNear(moves, near, isKept) : [];
    const shown = close.length > fits ? close : pickTop(moves, fits, isKept);
    // 残りが 1 手なら、「ほか 1」と書く行にその手を出せる。
    return moves.length - shown.length <= 1 ? moves : shown;
}
