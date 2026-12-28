export interface Reached {
    ply: number;
    /** この局面へ進んだ手。開始局面は null。 */
    move: string | null;
    known: boolean | null;
    moves: readonly { usi: string }[];
}

/** 定跡から出た所。 */
export interface Leave {
    /** 定跡に無い最初の手の手数。その手をまだ指していないことがある。 */
    ply: number;
    /** 候補手にある手を指した先で、定跡の方が終わっていた。 */
    ends: boolean;
}

export interface Departure extends Leave {
    /** また候補手のある局面に着いた手数。着かなければ null。 */
    until: number | null;
}

/** 手順の `i` 番目の手が、手前の局面の候補手にあるか。 */
const isListed = (line: readonly Reached[], i: number) =>
    line[i - 1].moves.some(({ usi }) => usi === line[i].move);

const lastInBook = (line: readonly Reached[], index: number) =>
    line
        .slice(0, index + 1)
        .map(({ moves }) => moves.length > 0)
        .lastIndexOf(true);

/** 候補手の無い局面 `index` まで来る間に、最後に定跡から出た所。候補手のある局面を通っていなければ null。 */
function leaveBefore(line: readonly Reached[], index: number): Leave | null {
    const next = line[lastInBook(line, index) + 1];
    if (next === line[0]) return null;
    const ends = isListed(line, line.indexOf(next));
    return { ply: next.ply + (ends ? 1 : 0), ends };
}

/**
 * 手順が定跡から出た所の全部。候補手に無い手でも、指した先が候補手のある局面なら、出たとは数えない。
 * 引き終えた手順だけを渡す。
 */
export function departures(line: readonly Reached[]): Departure[] {
    const found: Departure[] = [];
    const last = line[line.length - 1].ply;
    for (let at = 1; at < line.length; at++) {
        if (line[at].moves.length > 0) continue;
        const back = line.findIndex(({ moves }, i) => i > at && moves.length > 0);
        const until = back < 0 ? null : line[back].ply;
        const leave = leaveBefore(line, at) ?? { ply: line[at].ply, ends: false };
        if (leave.ply <= last && leave.ply !== until) found.push({ ...leave, until });
        if (back < 0) break;
        at = back;
    }
    return found;
}

/** 候補手に無い手。指した先が候補手のある局面なら `returns`。候補手にある手と、まだ引き終えていない手は null。 */
export function unlisted(line: readonly Reached[], i: number): "outside" | "returns" | null {
    if (i <= 0 || line[i - 1].known === null || line[i].known === null) return null;
    if (isListed(line, i)) return null;
    return line[i].moves.length > 0 ? "returns" : "outside";
}

/** 候補手の無い局面の、定跡からの外れ方。 */
export type Outside = {
    /** 定跡を外れてから指した手の数。 */
    distance: number;
} & (
    | { kind: "left"; leave: Departure }
    /** 手順の始まりから、候補手のある局面を 1 度も通っていない。 */
    | { kind: "unknown" }
);

/** 手数 `ply` の、候補手が無い局面の外れ方。まだ引き終わっていない局面が手前にあれば null。 */
export function outsideOf(line: readonly Reached[], ply: number): Outside | null {
    const index = ply - line[0].ply;
    if (line.slice(0, index + 1).some(({ known }) => known === null)) return null;
    const leave = leaveBefore(line, index);
    if (!leave) return { kind: "unknown", distance: index };
    const back = line.find((at) => at.ply > ply && at.moves.length > 0);
    return {
        kind: "left",
        leave: { ...leave, until: back?.ply ?? null },
        distance: ply - leave.ply + 1,
    };
}
