import type { AddedGroup, AddedStep, AheadMove } from "@shogi/book-client";
import { sfenAfter } from "../positions";
import type { ViewerPosition } from "../viewer/context";
import { type AnalysisRow, bookValueOf } from "./reading";

export type AddAction =
    /** `through` は、一緒に足す途中の手の数。 */
    | { kind: "add"; steps: AddedStep[]; through: number; ready: boolean }
    | { kind: "revise"; steps: AddedStep[]; value: number; ready: boolean }
    /** `replacement` は、足したときより深く読んで値が変わったとき、値を替えたまとまり。 */
    | {
          kind: "undo";
          group: AddedGroup;
          replacement: { steps: AddedStep[]; value: number } | null;
      }
    | { kind: "derived" }
    | { kind: "readOnly" };

/** 足すか替える手。取り消すか、まだできなければ null。 */
export function changeOf(action: AddAction | null | undefined) {
    if (action?.kind === "undo") return action.replacement;
    if (action?.kind === "add" || action?.kind === "revise") return action.ready ? action : null;
    return null;
}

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

/**
 * 自分で選んで足した、いま使われている手のまとまり。途中の手と、読み込んだファイルの中の 1 手は含めない。
 */
const chosenGroup = (groups: readonly AddedGroup[], sfen: string, usi: string) =>
    groups.find(({ steps, line, used }) => {
        const last = steps.length - 1;
        const isChosen = used[last] && (line !== null || last === 0);
        return isChosen && steps[last].sfen === sfen && steps[last].usi === usi;
    });

/** この手の値が、先の局面から決まるか。行き先が定跡に載っていれば、使える手が無くてもそうなる。 */
function isDerived(
    { usi, count, empty, end, mergePly }: AheadMove,
    line: readonly ViewerPosition[],
    from: ViewerPosition,
): boolean {
    if (count > 0 || empty) return true;
    if (end === "merge") return line.some(({ ply, known }) => ply === mergePly && known === true);
    if (end !== "repetition") return false;
    // 手順の前の局面へ戻る手。その局面が定跡に無ければ、値はこの手に付いている。
    const to = sfenAfter(from.position, usi);
    return !line.some(({ sfen, known }) => sfen === to && known === false);
}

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
    const from = line[index];
    const { sfen, ply, known } = from;
    const { usi, read, book } = row;
    if (!writable) return { kind: "readOnly" };
    const group = chosenGroup(groups, sfen, usi);
    if (!read) return group ? { kind: "undo", group, replacement: null } : null;
    const derived = book !== null && ahead !== undefined && isDerived(ahead, line, from);
    const value = bookValueOf(read.score);
    const step: AddedStep = { sfen, ply, usi, value, depth: read.depth };
    if (group) {
        const last = group.steps[group.steps.length - 1];
        const deeper = ahead !== undefined && !derived && read.depth > last.depth;
        const steps = [...group.steps.slice(0, -1), { ...last, value, depth: read.depth }];
        const replacement = deeper && value !== last.value ? { steps, value } : null;
        return { kind: "undo", group, replacement };
    }
    if (derived) return { kind: "derived" };
    if (book) return { kind: "revise", steps: [step], value, ready: ahead !== undefined };
    const before = known === null ? null : stepsBefore(line, index);
    return {
        kind: "add",
        steps: [...(before ?? []), step],
        through: before?.length ?? 0,
        ready: before !== null,
    };
}
