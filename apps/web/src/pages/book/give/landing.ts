interface Reached {
    ply: number;
    /** この局面へ進んだ手。開始局面は null。 */
    move: string | null;
    known: boolean | null;
    moves: readonly { usi: string }[];
}

export interface Landing {
    /** 開く手数。候補手がある最後の局面。1 つも無ければ開始局面。 */
    ply: number;
    /** 定跡に載っている最後の手の手数。1 手も 1 局面も載っていなければ null。 */
    bookPly: number | null;
}

/** 渡された棋譜の、どこを開くか。 */
export function landingOf(positions: readonly Reached[]): Landing {
    const last = positions.map(({ moves }) => moves.length > 0).lastIndexOf(true);
    // 指した先の局面が載っていなくても、候補手にある手なら、その手までは定跡。
    const inBook = positions
        .map(
            ({ move, known }, i) =>
                known === true || !!positions[i - 1]?.moves.some(({ usi }) => usi === move),
        )
        .lastIndexOf(true);
    return {
        ply: positions[Math.max(last, 0)].ply,
        bookPly: inBook < 0 ? null : positions[inBook].ply,
    };
}
