import { parseStudySfen } from "@shogi/app-core";
import type {
    AddedGroup,
    AddedStatus,
    AddedStep,
    AdditionsState,
    BookLine,
} from "@shogi/book-client";
import { sfenAfter, walkLine } from "../positions";
import type { Removal } from "./removals";

/** 足した手と、その状態。`status` は、まだ調べていなければ null。 */
export interface AddedMove {
    step: AddedStep;
    status: AddedStatus | null;
}

/** 一覧の 1 行。`key` は、取り消した所の行が、取り消した手の行と同じになる。 */
export type AddedEntry = { key: string } & (
    | {
          kind: "move";
          group: AddedGroup;
          move: AddedMove;
          /** 手を足した局面までの手順。読み込んだ手には無い。 */
          line: BookLine | null;
          /** まとまりの最初の行だけにある、取り消すと消える手の数。 */
          undo: number | null;
      }
    /** 読み込んだファイルの見出し。取り消すのはファイルごと。 */
    | { kind: "file"; group: AddedGroup; count: number; undo: number }
    /** 取り消した手があった所。 */
    | { kind: "removed"; removal: Removal }
);

/** まとまりの中の、定跡に使われている手。後から足した同じ手に替わったものは除く。 */
export const usedMovesOf = ({ steps, used, status }: AddedGroup): AddedMove[] =>
    steps.map((step, i) => ({ step, status: status?.[i] ?? null })).filter((_, i) => used[i]);

const countOf = (groups: readonly AddedGroup[]) =>
    groups.reduce((sum, group) => sum + usedMovesOf(group).length, 0);

/** ファイルから読み込んだまとまり。手どうしはつながっていない。 */
const isFile = ({ line, steps }: AddedGroup) => line === null && steps.length > 1;

const lineTo = (line: BookLine, ply: number): BookLine => ({
    ...line,
    moves: line.moves.slice(0, ply - line.startPly),
});

type Move = Pick<AddedStep, "sfen" | "usi">;
const keyOf = ({ sfen, usi }: Move) => `${sfen} ${usi}`;

/** `steps[index]` の局面へ進んだ手。開始局面か、読み込んだ手なら null。 */
function moveBefore({ steps, line }: AddedGroup, index: number): Move | null {
    if (index > 0) return steps[index - 1];
    if (!line) return null;
    const points = walkLine(lineTo(line, steps[index].ply));
    const last = points[points.length - 1];
    return last.move === null ? null : { sfen: points[points.length - 2].sfen, usi: last.move };
}

/**
 * まとまりごとの、支えているまとまり。どれも無くなると、最初の手の局面へ着けなくなる。
 * 元の定跡から着くまとまりと、読み込んだファイルは入らない。
 */
function supportsOf(groups: readonly AddedGroup[]) {
    const holders = new Map<string, { group: AddedGroup; inBook: boolean }[]>();
    const reaching = new Map<string, Set<AddedGroup>>();
    for (const group of groups) {
        group.steps.forEach((step, i) => {
            const held = holders.get(keyOf(step)) ?? [];
            held.push({ group, inBook: Boolean(group.status?.[i]?.before) });
            holders.set(keyOf(step), held);
            // 読み込んだ手は 1 万手になることがあるので、指した先の局面は作らない。
            if (isFile(group)) return;
            const next = sfenAfter(parseStudySfen(step.sfen), step.usi);
            reaching.set(next, (reaching.get(next) ?? new Set()).add(group));
        });
    }
    const supports = new Map<AddedGroup, Set<AddedGroup>>();
    for (const group of groups) {
        const first = group.used.indexOf(true);
        if (first < 0 || isFile(group) || group.status?.[first]?.known !== false) continue;
        const before = moveBefore(group, first);
        const held = before ? holders.get(keyOf(before)) : [];
        // 足した手でなければ、元の定跡の手。その先だけが載っていない。
        if (!held || held.some(({ inBook }) => inBook)) continue;
        const reached = [...(reaching.get(group.steps[first].sfen) ?? [])];
        const all = new Set([...held.map(({ group }) => group), ...reached]);
        all.delete(group);
        if (all.size > 0) supports.set(group, all);
    }
    return supports;
}

function withFollowers(
    supports: ReturnType<typeof supportsOf>,
    removed: AddedGroup,
): Set<AddedGroup> {
    const all = new Set([removed]);
    let size = 0;
    while (size < all.size) {
        size = all.size;
        for (const [group, by] of supports) {
            if ([...by].every((support) => all.has(support))) all.add(group);
        }
    }
    return all;
}

/** `id` を取り消すと、一緒に取り消すまとまり。その先に続けて足した、ほかの道からは着けない手が入る。 */
export function removedWith(groups: readonly AddedGroup[], id: string): AddedGroup[] {
    const removed = groups.find((group) => group.id === id);
    if (!removed) return [];
    const all = withFollowers(supportsOf(groups), removed);
    return groups.filter((group) => all.has(group));
}

/** `id` を取り消すと消える手の数。 */
export const undoCount = (groups: readonly AddedGroup[], id: string) =>
    countOf(removedWith(groups, id));

/**
 * 足した手の一覧。続けて足した手は、元の手のすぐ下に並べ、取り消すと消える行が続くようにする。
 * ほかは `rank` と手数の順。取り消した手は、あった所に 1 行で残す。
 */
export function addedEntries(
    present: readonly AddedGroup[],
    removals: readonly Removal[],
    rank: (line: BookLine | null) => number,
): AddedEntry[] {
    const ids = new Set(present.map(({ id }) => id));
    const removalOf = new Map<string, Removal>();
    for (const removal of removals) {
        for (const { id } of removal.groups) if (!ids.has(id)) removalOf.set(id, removal);
    }
    const gone = new Map(
        [...removalOf].map(([id, { groups }]) => [id, groups.find((group) => group.id === id)]),
    );
    const all = [...present, ...[...gone.values()].filter((group) => group !== undefined)];
    const supports = supportsOf(all);
    const standing = supportsOf(present);

    const placed = all
        .map((group) => ({ group, moves: usedMovesOf(group) }))
        .filter(({ moves }) => moves.length > 0)
        .map(({ group, moves }) => ({ group, moves, ply: moves[0].step.ply }))
        .sort(
            (a, b) =>
                Number(isFile(a.group)) - Number(isFile(b.group)) ||
                rank(a.group.line) - rank(b.group.line) ||
                a.ply - b.ply ||
                a.group.addedAt - b.group.addedAt,
        );

    const entries: AddedEntry[] = [];
    const seen = new Set<AddedGroup>();
    const told = new Set<Removal>();
    /** 続きになっている手がまだ取り消されていれば、先に戻しても行き場が無い。 */
    const canRestore = ({ groups }: Removal) => {
        const back = new Set(groups.map(({ id }) => id));
        return groups.every((group) => {
            const by = supports.get(gone.get(group.id) ?? group);
            return !by || [...by].some(({ id }) => ids.has(id) || back.has(id));
        });
    };

    function place({ group, moves }: (typeof placed)[number]) {
        if (seen.has(group)) return;
        seen.add(group);
        const removal = removalOf.get(group.id);
        if (removal) {
            if (!told.has(removal) && canRestore(removal)) {
                entries.push({ key: group.id, kind: "removed", removal });
            }
            told.add(removal);
        } else {
            const undo = countOf([...withFollowers(standing, group)]);
            const loaded = isFile(group);
            if (loaded) {
                entries.push({ key: group.id, kind: "file", group, count: moves.length, undo });
            }
            moves.forEach((move, i) => {
                entries.push({
                    key: i === 0 && !loaded ? group.id : `${group.id} ${i}`,
                    kind: "move",
                    group,
                    move,
                    line: group.line && lineTo(group.line, move.step.ply),
                    undo: i === 0 && !loaded ? undo : null,
                });
            });
        }
        for (const next of placed) if (supports.get(next.group)?.has(group)) place(next);
    }
    // 元の手より先に、続きの手から並べない。
    for (const entry of placed) if (!supports.has(entry.group)) place(entry);
    for (const entry of placed) place(entry);
    return entries;
}

/** Safari は、7 日のあいだ触らないサイトの保存分を消すことがある。その前に声をかける。 */
const BACKUP_AFTER = 3 * 24 * 60 * 60 * 1000;

/** ファイルに保存していない手が、足してから 3 日を過ぎても残っているか。 */
export const needsBackup = (
    { unfiledSince }: Pick<AdditionsState, "unfiledSince">,
    now: number,
): boolean => unfiledSince !== null && now - unfiledSince > BACKUP_AFTER;
