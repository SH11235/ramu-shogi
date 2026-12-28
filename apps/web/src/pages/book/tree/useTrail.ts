import type { BookLine } from "@shogi/book-client";
import { useState } from "react";

type Moves = readonly string[];

/** 覚えておく手順の数。 */
const KEPT = 200;

const startsWith = (moves: Moves, head: Moves) =>
    head.length <= moves.length && head.every((move, i) => move === moves[i]);

/** 通った手順を覚え、`moves` から始まる最後の手順の、その先の手を返す。通ったことが無ければ空。 */
export function useTrail({ start, moves }: BookLine): (moves: Moves) => Moves {
    const [trail, setTrail] = useState({ start, now: moves, lines: [moves as Moves] });
    if (trail.start !== start) {
        setTrail({ start, now: moves, lines: [moves] });
    } else if (trail.now !== moves) {
        // 手前の手まで戻っただけなら、その先を忘れない。
        const longer = trail.lines.find((line) => startsWith(line, moves)) ?? moves;
        const others = trail.lines.filter((line) => !startsWith(longer, line));
        setTrail({ start, now: moves, lines: [longer, ...others].slice(0, KEPT) });
    }
    return (head) => trail.lines.find((line) => startsWith(line, head))?.slice(head.length) ?? [];
}
