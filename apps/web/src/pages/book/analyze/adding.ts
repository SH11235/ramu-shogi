import type { AddedGroup, AddedStep, AheadMove } from "@shogi/book-client";
import type { ViewerPosition } from "../viewer/context";
import { type AnalysisRow, bookValueOf } from "./reading";

export type AddAction =
    /** `through` は、一緒に足す途中の手の数。 */
    | { kind: "add"; steps: AddedStep[]; through: number; ready: boolean }
    | { kind: "revise"; steps: AddedStep[]; value: number; ready: boolean }
    | { kind: "undo"; group: string }
    | { kind: "derived" }
    | { kind: "readOnly" };

/**
 * `index` の局面へ来るまでの、定跡に無い手。候補手がある局面まで手順をさかのぼる。
 * そこまで着かなければ空。まだ定跡を引き終えていなければ null。
 */
export function stepsBefore(line: readonly ViewerPosition[], index: number): AddedStep[] | null {
    const steps: AddedStep[] = [];
    for (let i = index; line[i].moves.length === 0; i--) {
        if (line[i].known === null) return null;
        const from = line[i - 1];
        const { move } = line[i];
        if (!from || move === null) return [];
        // 候補手に載っている手なら、その先が無いだけで、手はもう定跡にある。
        if (from.moves.some(({ usi }) => usi === move)) break;
        steps.unshift({ sfen: from.sfen, ply: from.ply, usi: move, value: null, depth: 0 });
    }
    return steps;
}

/** 自分で選んで足した手のまとまり。途中の手と、読み込んだファイルの中の 1 手は含めない。 */
const chosenGroup = (groups: readonly AddedGroup[], sfen: string, usi: string) =>
    [...groups].reverse().find(({ steps, line }) => {
        const last = steps[steps.length - 1];
        return (line !== null || steps.length === 1) && last.sfen === sfen && last.usi === usi;
    });

/** この手の値が、先の局面から決まるか。 */
const isDerived = ({ count, end, mergePly }: AheadMove, line: readonly ViewerPosition[]) =>
    count > 0 ||
    end === "repetition" ||
    (end === "merge" && line.some(({ ply, known }) => ply === mergePly && known === true));

interface Selection {
    line: readonly ViewerPosition[];
    /** いまの局面の、`line` の中の位置。 */
    index: number;
    row: AnalysisRow;
    ahead: AheadMove | undefined;
    groups: readonly AddedGroup[];
    writable: boolean;
}

/** 選んだ手に対してできること。検討の値が無くて足せないときは null。 */
export function addAction({
    line,
    index,
    row,
    ahead,
    groups,
    writable,
}: Selection): AddAction | null {
    const { sfen, ply, known } = line[index];
    const { usi, read, book } = row;
    if (!writable) return { kind: "readOnly" };
    const group = chosenGroup(groups, sfen, usi);
    if (group) return { kind: "undo", group: group.id };
    if (book && ahead && isDerived(ahead, line)) return { kind: "derived" };
    if (!read) return null;
    const value = bookValueOf(read.score);
    const step: AddedStep = { sfen, ply, usi, value, depth: read.depth };
    if (book) return { kind: "revise", steps: [step], value, ready: ahead !== undefined };
    const before = known === null ? null : stepsBefore(line, index);
    return {
        kind: "add",
        steps: [...(before ?? []), step],
        through: before?.length ?? 0,
        ready: before !== null,
    };
}
