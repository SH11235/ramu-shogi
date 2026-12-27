import type { AddedGroup, AddedStep, AheadMove, BookMove } from "@shogi/book-client";
import { undoCount } from "../added/entries";
import { sfenAfter } from "../positions";
import type { ViewerPosition } from "../viewer/context";
import { bookValueOf, type ReadMove } from "./reading";

/** 次の手の 1 行。 */
export interface MoveRow {
    usi: string;
    /** 定跡に載っていない手は null。 */
    book: BookMove | null;
    /** 定跡の評価値の順。 */
    rank: number | null;
    /** 検討がまだ読んでいない手は null。 */
    read: ReadMove | null;
}

/** 行の右端のボタンですること。 */
export type RowAction =
    /** `steps` は、途中の手も含む。 */
    | { kind: "add"; steps: AddedStep[] }
    /** 値が定跡と同じ間 (`same`) は、替えることが無い。 */
    | { kind: "revise"; steps: AddedStep[]; same: boolean }
    /** この行の手だけが消える。 */
    | { kind: "undo"; group: AddedGroup };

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
export const chosenGroup = (groups: readonly AddedGroup[], sfen: string, usi: string) =>
    groups.find(({ steps, line, used }) => {
        const last = steps.length - 1;
        const isChosen = used[last] && (line !== null || last === 0);
        return isChosen && steps[last].sfen === sfen && steps[last].usi === usi;
    });

/** この手の値が、先の局面から決まるか。行き先が定跡に載っていれば、使える手が無くてもそうなる。 */
function isDerived(
    { usi, count, empty, end }: AheadMove,
    line: readonly ViewerPosition[],
    from: ViewerPosition,
): boolean {
    if (count > 0 || empty) return true;
    if (end !== "repetition") return false;
    // 手順の前の局面へ戻る手。その局面が定跡に無ければ、値はこの手に付いている。
    const to = sfenAfter(from.position, usi);
    return !line.some(({ sfen, known }) => sfen === to && known === false);
}

/** 定跡にある手の値が、先の手から決まっていて、この手では替えられないか。まだ調べていなければ false。 */
export const settlesLater = (
    ahead: AheadMove | undefined,
    line: readonly ViewerPosition[],
    from: ViewerPosition,
) => ahead !== undefined && isDerived(ahead, line, from);

interface Selection {
    line: readonly ViewerPosition[];
    /** いまの局面の、`line` の中の位置。 */
    index: number;
    row: Pick<MoveRow, "usi" | "book" | "read">;
    ahead: AheadMove | undefined;
    groups: readonly AddedGroup[];
    writable: boolean;
    /** 検討が読み続けている。 */
    reading: boolean;
}

/**
 * 行の手に対してできること。まだ読んでいない手と、値が先の手から決まる手には無い。
 * 足した手は、足したときより深く読んで止めたら、値を替えられる。
 */
export function rowAction({
    line,
    index,
    row: { usi, book, read },
    ahead,
    groups,
    writable,
    reading,
}: Selection): RowAction | null {
    if (!writable) return null;
    const from = line[index];
    const { sfen, ply, known } = from;
    const group = chosenGroup(groups, sfen, usi);
    const undo: RowAction | null =
        group && undoCount(groups, group.id) === 1 ? { kind: "undo", group } : null;
    if (!read) return undo;
    const value = bookValueOf(read.score);
    const step: AddedStep = { sfen, ply, usi, value, depth: read.depth };
    if (book) {
        const same = value === book.value;
        const deeper = !reading && !same && read.depth > (group?.steps.at(-1)?.depth ?? 0);
        if (group && !deeper) return undo;
        if (ahead === undefined || isDerived(ahead, line, from)) return undo;
        return { kind: "revise", steps: [step], same };
    }
    if (group) return undo;
    const before = known === null ? null : stepsBefore(line, index);
    return before && { kind: "add", steps: [...before, step] };
}
