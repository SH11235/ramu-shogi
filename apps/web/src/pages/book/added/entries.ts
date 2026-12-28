import { parseStudySfen } from "@shogi/app-core";
import type {
    AddedGroup,
    AddedStatus,
    AddedStep,
    AdditionsState,
    BookLine,
} from "@shogi/book-client";
import { asSenteMove, sfenAfter, walkLine } from "../positions";
import type { Removal } from "./removals";

export interface AddedMove {
    step: AddedStep;
    /** まだ調べていなければ null。 */
    status: AddedStatus | null;
    /** 足した局面までの手順。読み込んだ手には無い。 */
    line: BookLine | null;
}

/** 一覧の 1 項目。`key` は、取り消した所の行が、取り消した手の項目と同じになる。 */
export type AddedEntry = {
    key: string;
    /** 読み込んだファイルの見出しと、その中の手。 */
    inFile: boolean;
} & (
    | {
          kind: "moves";
          /** 続けて足した手。途中で分かれるときは、分かれた先ごとに 1 本。 */
          paths: AddedMove[][];
          /** 元の定跡にある手の、値だけを替えた。 */
          revised: boolean;
          /** 取り消すまとまり。読み込んだファイルの中の手は、見出しの所で取り消すので null。 */
          undo: readonly string[] | null;
      }
    /** 読み込んだファイルの見出し。 */
    | { kind: "file"; undo: readonly string[]; count: number }
    /** 取り消した手があった所。 */
    | { kind: "removed"; removal: Removal }
);

/** ファイルから読み込んだまとまり。手どうしはつながっていない。 */
export const isFile = ({ line, steps }: AddedGroup) => line === null && steps.length > 1;

const lineTo = (line: BookLine, ply: number): BookLine => ({
    ...line,
    moves: line.moves.slice(0, ply - line.startPly),
});

/** まとまりの中の、定跡に使われている手。後から足した同じ手に替わったものは除く。 */
export const usedMovesOf = ({ steps, used, status, line }: AddedGroup): AddedMove[] =>
    steps.flatMap((step, i) =>
        used[i] ? { step, status: status?.[i] ?? null, line: line && lineTo(line, step.ply) } : [],
    );

type Move = Pick<AddedStep, "sfen" | "usi">;
const knownKeys = new WeakMap<Move, string>();

/** 定跡の中で同じ手なら、同じ文字列。盤を回して先後を入れ替えた手も、同じ手になる。 */
export function bookMoveKey(move: Move): string {
    // 読み込んだ手は 1 万手になることがあるので、回した局面を覚えておく。
    const known = knownKeys.get(move);
    if (known !== undefined) return known;
    const { sfen, usi } = asSenteMove(move);
    const key = `${sfen} ${usi}`;
    knownKeys.set(move, key);
    return key;
}

/** 定跡の中で同じ局面なら、同じ文字列。 */
const positionKey = (sfen: string) => asSenteMove({ sfen, usi: "" }).sfen;

const keysOf = (groups: readonly AddedGroup[]) =>
    groups.flatMap(({ steps }) => steps.map(bookMoveKey));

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
            const held = holders.get(bookMoveKey(step)) ?? [];
            held.push({ group, inBook: Boolean(group.status?.[i]?.before) });
            holders.set(bookMoveKey(step), held);
            // 読み込んだ手は 1 万手になることがあるので、指した先の局面は作らない。
            if (isFile(group)) return;
            const next = positionKey(sfenAfter(parseStudySfen(step.sfen), step.usi));
            reaching.set(next, (reaching.get(next) ?? new Set()).add(group));
        });
    }
    const supports = new Map<AddedGroup, Set<AddedGroup>>();
    for (const group of groups) {
        const first = group.used.indexOf(true);
        if (first < 0 || isFile(group) || group.status?.[first]?.known !== false) continue;
        const before = moveBefore(group, first);
        const held = before ? holders.get(bookMoveKey(before)) : [];
        // 足した手でなければ、元の定跡の手。その先だけが載っていない。
        if (!held || held.some(({ inBook }) => inBook)) continue;
        const reached = [...(reaching.get(positionKey(group.steps[first].sfen)) ?? [])];
        const all = new Set([...held.map(({ group }) => group), ...reached]);
        all.delete(group);
        if (all.size > 0) supports.set(group, all);
    }
    return supports;
}

/**
 * `later` の手に値を替えられた、前のまとまり。残すと、`later` を取り消したときに、前の値の手が出てくる。
 * ファイルを読み込む前から足してあった手は、そのファイルを取り消しても残す。
 */
function replacedBy(groups: readonly AddedGroup[], later: AddedGroup): AddedGroup[] {
    if (isFile(later)) return [];
    const keys = new Set(later.steps.map(bookMoveKey));
    return groups.slice(0, groups.indexOf(later)).filter(
        // ファイルから読み込んだ手は、値を替える前の、読み込んだ値へ戻す。
        (group) => !isFile(group) && group.steps.some((step) => keys.has(bookMoveKey(step))),
    );
}

function withFollowers(
    groups: readonly AddedGroup[],
    supports: ReturnType<typeof supportsOf>,
    removed: Iterable<AddedGroup>,
): Set<AddedGroup> {
    const all = new Set(removed);
    let size = 0;
    while (size < all.size) {
        size = all.size;
        for (const group of [...all]) {
            for (const older of replacedBy(groups, group)) all.add(older);
        }
        for (const [group, by] of supports) {
            if ([...by].every((support) => all.has(support))) all.add(group);
        }
    }
    return all;
}

/**
 * `ids` を取り消すと、一緒に取り消すまとまり。同じ手の前の値と、その先に続けて足した、ほかの道からは
 * 着けない手が入る。
 */
export function removedWith(groups: readonly AddedGroup[], ids: readonly string[]): AddedGroup[] {
    const removed = groups.filter(({ id }) => ids.includes(id));
    if (removed.length === 0) return [];
    const all = withFollowers(groups, supportsOf(groups), removed);
    return groups.filter((group) => all.has(group));
}

/** `id` を取り消すと消える手の数。 */
export const undoCount = (groups: readonly AddedGroup[], id: string) =>
    removedWith(groups, [id]).reduce((sum, group) => sum + usedMovesOf(group).length, 0);

/** 一覧の 1 項目に入れるまとまりを決める。どれを取り消してもほかの項目の手が消えないように、互いに分ける。 */
function joiner(groups: readonly AddedGroup[], supports: ReturnType<typeof supportsOf>) {
    const own = groups.map((group) => withFollowers(groups, supports, [group]));
    return (head: AddedGroup): AddedGroup[] => {
        let all = withFollowers(groups, supports, [head]);
        for (;;) {
            const near = own.find((some) => {
                const shared = [...some].filter((group) => all.has(group)).length;
                return shared > 0 && shared < some.size;
            });
            // 値を替えた手を、替えられた前の手より先に並べる。
            if (near) all = withFollowers(groups, supports, [...near, ...all]);
            else break;
        }
        return [...all].sort((a, b) => Number(supports.has(a)) - Number(supports.has(b)));
    };
}

const isRevised = ({ status }: AddedMove) => Boolean(status?.before);

/** 足した手の数と、値を替えただけの手の数。 */
export function countAdditions(groups: readonly AddedGroup[]) {
    const moves = groups.flatMap(usedMovesOf);
    const revised = moves.filter(isRevised).length;
    return { added: moves.length - revised, revised };
}

interface Node {
    move: AddedMove;
    next: Node[];
}

/** 続けて足したまとまりを、手のつながる順に並べる。分かれた先は、その手から始まる別の 1 本にする。 */
function pathsOf(members: readonly AddedGroup[]): AddedMove[][] {
    const nodes = new Map<string, Node>();
    const roots: Node[] = [];
    for (const group of members) {
        group.steps.forEach((step, i) => {
            if (!group.used[i]) return;
            const status = group.status?.[i] ?? null;
            const line = group.line && lineTo(group.line, step.ply);
            const node: Node = { move: { step, status, line }, next: [] };
            const before = moveBefore(group, i);
            const parent = before && nodes.get(bookMoveKey(before));
            (parent ? parent.next : roots).push(node);
            nodes.set(bookMoveKey(step), node);
        });
    }
    const paths: AddedMove[][] = [];
    function walk(node: Node, path: AddedMove[]) {
        path.push(node.move);
        const [first, ...others] = node.next;
        if (first) walk(first, path);
        for (const other of others) start(other);
    }
    function start(node: Node) {
        const path: AddedMove[] = [];
        paths.push(path);
        walk(node, path);
    }
    for (const root of roots) start(root);
    return paths;
}

const firstUsed = (group: AddedGroup) => group.steps[Math.max(0, group.used.indexOf(true))];

/**
 * 足した手の一覧。続けて足した手は 1 つの項目にまとめ、一緒に消える手がその中に全部見えるようにする。
 * 並びは `rank` と手数の順。取り消した手は、あった所に 1 行で残す。
 */
export function addedEntries(
    present: readonly AddedGroup[],
    removals: readonly Removal[],
    rank: (line: BookLine | null) => number,
): AddedEntry[] {
    const standing = supportsOf(present);
    const ids = new Set(present.map(({ id }) => id));
    const held = new Set(present.flatMap(usedMovesOf).map(({ step }) => bookMoveKey(step)));
    const gone = removals.filter(({ groups }, i) => {
        if (groups.every(({ id }) => ids.has(id))) return false;
        // 同じ手をまた足したか、また取り消したら、前に取り消した行は残さない。
        const keys = keysOf(groups);
        const later = removals.slice(i + 1).map((other) => new Set(keysOf(other.groups)));
        return ![held, ...later].some((other) => keys.every((key) => other.has(key)));
    });
    const lost = gone.flatMap(({ groups }) => groups.filter(({ id }) => !ids.has(id)));
    const supports = supportsOf([...present, ...lost]);
    /** 続きになっている手がまだ取り消されていれば、先に戻しても行き場が無い。 */
    const canRestore = ({ groups }: Removal) => {
        const back = new Set(groups.map(({ id }) => id));
        return groups.every((group) => {
            const by = supports.get(lost.find(({ id }) => id === group.id) ?? group);
            return !by || [...by].some(({ id }) => ids.has(id) || back.has(id));
        });
    };

    const placed: { head: AddedGroup; entries: AddedEntry[] }[] = [];
    const seen = new Set<AddedGroup>();
    const joined = joiner(present, standing);
    function place(first: AddedGroup) {
        if (seen.has(first)) return;
        const members = joined(first);
        for (const group of members) seen.add(group);
        const used = members.filter((group) => group.used.includes(true));
        if (used.length === 0) return;
        const head = members.find(isFile) ?? members[0];
        const { id } = head;
        const undo = members.map((group) => group.id);
        if (!isFile(head)) {
            const paths = pathsOf(used);
            const revised = isRevised(paths[0][0]);
            const entry = {
                key: id,
                inFile: false,
                kind: "moves",
                paths,
                revised,
                undo,
            } as const;
            placed.push({ head, entries: [entry] });
            return;
        }
        const moves = usedMovesOf(head).map((move) => [move]);
        const all = [...moves, ...pathsOf(used.filter((group) => group !== head))];
        const entries = all.map(
            (path, i): AddedEntry => ({
                key: `${id} ${i}`,
                inFile: true,
                kind: "moves",
                paths: [path],
                revised: isRevised(path[0]),
                undo: null,
            }),
        );
        const count = all.reduce((sum, path) => sum + path.length, 0);
        const heading: AddedEntry = { key: id, inFile: true, kind: "file", undo, count };
        placed.push({ head, entries: [heading, ...entries] });
    }
    // 元の手より先に、続きの手から並べない。
    for (const group of present) if (!standing.has(group)) place(group);
    for (const group of present) place(group);
    for (const removal of gone) {
        const [head] = removal.groups;
        if (!canRestore(removal)) continue;
        const entry: AddedEntry = { key: head.id, inFile: isFile(head), kind: "removed", removal };
        placed.push({ head, entries: [entry] });
    }
    return placed
        .sort(
            ({ head: a }, { head: b }) =>
                Number(isFile(a)) - Number(isFile(b)) ||
                rank(a.line) - rank(b.line) ||
                firstUsed(a).ply - firstUsed(b).ply ||
                a.addedAt - b.addedAt,
        )
        .flatMap(({ entries }) => entries);
}

/** Safari は、7 日のあいだ触らないサイトの保存分を消すことがある。その前に声をかける。 */
const BACKUP_AFTER = 3 * 24 * 60 * 60 * 1000;

/** ファイルに保存していない手が、足してから 3 日を過ぎても残っているか。 */
export const needsBackup = (
    { unfiledSince }: Pick<AdditionsState, "unfiledSince">,
    now: number,
): boolean => unfiledSince !== null && now - unfiledSince > BACKUP_AFTER;
