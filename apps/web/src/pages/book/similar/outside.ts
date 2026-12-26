interface Reached {
    ply: number;
    /** この局面へ進んだ手。開始局面は null。 */
    move: string | null;
    known: boolean | null;
    moves: readonly { usi: string }[];
}

/** 定跡からの外れ方。 */
export type OutsideReason =
    /** 候補手にある手を指したが、その先が無い。`ply` はその手。 */
    | { kind: "bookUntil"; ply: number }
    /** 候補手に無い手を指した。`ply` はその手。 */
    | { kind: "notCandidate"; ply: number }
    | { kind: "unknownPosition" }
    | { kind: "unknownRecord" };

export interface Outside {
    reason: OutsideReason;
    /** 候補手がある最後の局面の手数。無ければ null。 */
    lastPly: number | null;
    /** 定跡を外れてから指した手の数。 */
    distance: number;
}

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
    const inBook = moves.some(({ usi }) => usi === played.move);
    return {
        reason: { kind: inBook ? "bookUntil" : "notCandidate", ply: played.ply },
        lastPly,
        distance: ply - (inBook ? played.ply : lastPly),
    };
}
