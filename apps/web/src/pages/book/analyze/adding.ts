import type { AddedGroup, AddedStep, AheadMove, BookMove } from "@shogi/book-client";
import { bookMoveKey, isFile, undoCount } from "../added/entries";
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

/** 定跡に入れること。 */
export type RowPut =
    /** `steps` は、途中の手も含む。`lands` は、指すと定跡の局面に戻る手の、読んだ値の代わりに入る値。 */
    | { kind: "add"; steps: AddedStep[]; lands: number | null }
    | { kind: "revise"; steps: AddedStep[] };

/** `count` は、続けて足した手も含めて消える手の数。 */
export interface RowUndo {
    kind: "undo";
    id: string;
    count: number;
}

/** 行の右端で、その手にできること。 */
export interface RowActions {
    put: RowPut | null;
    undo: RowUndo | null;
    /** 値を決めている先の手。この手の値は、そこを読んで替える。 */
    source: RowSource | null;
}

export type RowSource =
    /** 最善の続きの最後の手。`ply` は手数で、長くて数え切れていなければ null。 */
    { ply: number | null } | "repetition";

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

/** その手 (`bookMoveKey`) を足した、いま使われているまとまり。読み込んだファイルの中の手は、1 手だけでは取り消せない。 */
const groupOf = (groups: readonly AddedGroup[], key: string) =>
    groups.find(
        (group) =>
            !isFile(group) &&
            group.steps.some((step, i) => group.used[i] && bookMoveKey(step) === key),
    );

/**
 * この手の値を決めている所。行き先が定跡に載っていれば、使える手が無くても、値はこの手に付いていない (`"empty"`)。
 * この手に付いていれば null。
 */
function sourceOf(
    { usi, count, empty, end }: AheadMove,
    line: readonly ViewerPosition[],
    from: ViewerPosition,
): RowSource | "empty" | null {
    if (end === "repetition") {
        if (count > 0) return "repetition";
        // 手順の前の局面へ戻る手。その局面が定跡に無ければ、値はこの手に付いている。
        const to = sfenAfter(from.position, usi);
        return line.some(({ sfen, known }) => sfen === to && known === false) ? null : "repetition";
    }
    if (count > 0) return { ply: end === "limit" ? null : from.ply + 1 + count };
    return empty ? "empty" : null;
}

interface Selection {
    line: readonly ViewerPosition[];
    /** いまの局面の、`line` の中の位置。 */
    index: number;
    row: Pick<MoveRow, "usi" | "book" | "read">;
    ahead: AheadMove | undefined;
    /** 定跡に無い手を指すと着く、定跡の局面の値。定跡に戻らなければ null。 */
    lands?: number | null;
    groups: readonly AddedGroup[];
    writable: boolean;
}

/**
 * 行の手に対してできること。読んでいる間も、止めた後も同じにする。まだ読んでいない手には、入れる値が無い。
 * 値が定跡と同じか、足したときより浅く読んだ間は、替えることが無い。
 */
export function rowActions({
    line,
    index,
    row: { usi, book, read },
    ahead,
    lands = null,
    groups,
    writable,
}: Selection): RowActions {
    if (!writable) return { put: null, undo: null, source: null };
    const from = line[index];
    const { sfen, ply, known } = from;
    const key = bookMoveKey({ sfen, usi });
    const group = groupOf(groups, key);
    const undo: RowUndo | null = group
        ? { kind: "undo", id: group.id, count: undoCount(groups, group.id) }
        : null;
    const actions = { put: null, undo, source: null };
    if (!read) return actions;
    const value = bookValueOf(read.score);
    const step: AddedStep = { sfen, ply, usi, value, depth: read.depth };
    if (book) {
        const source = ahead && sourceOf(ahead, line, from);
        if (source === undefined || source === "empty") return actions;
        if (source) return { ...actions, source };
        const added = group?.steps.find((at) => bookMoveKey(at) === key);
        const same = value === book.value || read.depth <= (added?.depth ?? 0);
        return { ...actions, put: same ? null : { kind: "revise", steps: [step] } };
    }
    if (group) return actions;
    const before = known === null ? null : stepsBefore(line, index);
    return { ...actions, put: before && { kind: "add", steps: [...before, step], lands } };
}
