export interface Reached {
    ply: number;
    /** この局面へ進んだ手。開始局面は null。 */
    move: string | null;
    known: boolean | null;
    moves: readonly { usi: string }[];
}

/** 定跡からの外れ方。`returns` は、後でまた定跡の局面に戻ること。 */
export type OutsideReason =
    /** 候補手にある手を指したが、その先が無い。`ply` は、定跡に無い最初の手で、まだ指していないことがある。 */
    | { kind: "bookUntil"; ply: number; returns: boolean }
    /** 候補手のある局面で、候補手に無い手を指した。`ply` はその手。 */
    | { kind: "notCandidate"; ply: number; returns: boolean }
    | { kind: "unknownPosition" }
    | { kind: "unknownRecord" };

export interface Outside {
    reason: OutsideReason;
    /** 候補手がある最後の局面の手数。無ければ null。 */
    lastPly: number | null;
    /** 定跡を外れてから指した手の数。 */
    distance: number;
}

/** 手順の `i` 番目の手が、定跡に無いか。まだ引き終わっていなければ、無いとは言わない。 */
export const isOutside = (line: readonly Reached[], i: number): boolean =>
    i > 0 &&
    line[i - 1].known !== null &&
    !line[i - 1].moves.some(({ usi }) => usi === line[i].move);

const isInBook = ({ known, moves }: Reached) => known === true || moves.length > 0;

/**
 * 手数 `ply` の、候補手が無い局面が、定跡からどう外れているか。まだ引き終わっていない局面が
 * 手前にあれば null。
 */
export function outsideOf(
    line: readonly Reached[],
    ply: number,
    isRecord: boolean,
): Outside | null {
    const index = ply - line[0].ply;
    const before = line.slice(0, index + 1);
    if (before.some(({ known }) => known === null)) return null;
    const last = before.map(({ moves }) => moves.length > 0).lastIndexOf(true);
    if (last < 0) {
        const unknownRecord = isRecord && line.length > 1 && !line.some(isInBook);
        return {
            reason: { kind: unknownRecord ? "unknownRecord" : "unknownPosition" },
            lastPly: null,
            distance: index,
        };
    }
    const { ply: lastPly, moves } = line[last];
    const played = line[last + 1];
    const returns = line.slice(index + 1).some((at) => at.moves.length > 0);
    if (moves.some(({ usi }) => usi === played.move)) {
        const reason = { kind: "bookUntil", ply: played.ply + 1, returns } as const;
        return { reason, lastPly, distance: ply - played.ply };
    }
    const reason = { kind: "notCandidate", ply: played.ply, returns } as const;
    return { reason, lastPly, distance: ply - lastPly };
}
