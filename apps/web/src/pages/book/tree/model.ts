import { applyMoveWithState, type PositionState, positionToBookKey } from "@shogi/app-core";
import type { BookMove, BookPosition } from "@shogi/book-client";
import type { BookTreeNode } from "@shogi/ui/components/book/BookMoveTree";
import { shortlist } from "../moves/shortlist";
import type { ViewerPosition } from "../viewer/context";

/** 手で開け閉めした所。何もしていない所は、初めに見せる形になる。 */
export interface TreeFolds {
    opened: ReadonlySet<string>;
    closed: ReadonlySet<string>;
    /** 「ほか n」を押して、候補手を全部出した所。 */
    full: ReadonlySet<string>;
}

export const NO_FOLDS: TreeFolds = { opened: new Set(), closed: new Set(), full: new Set() };

export interface TreeNode extends BookTreeNode {
    ply: number;
    parent: number;
    /** この手を指す前の局面。根は、その局面。 */
    before: PositionState;
    /** 根と、手でない箱では null。 */
    usi: string | null;
    /** 候補手に載っている値。載っていない手は null。 */
    move: BookMove | null;
    /** この手を指した局面。まだ読んでいなければ、先の手は分からない。 */
    unread: string | null;
    /** `more` の箱に隠れている手の数。 */
    hidden: number;
    /** `note` の箱: 千日手になる。来た道の、同じ局面の手数。null なら、定跡の終わり。 */
    back: number | null;
}

interface Place {
    position: PositionState;
    sfen: string;
}

const CACHE_LIMIT = 5000;
/** いまの局面と、その 1 つ前のほかの、開いた所に、まず出す手の数。 */
const OTHERS = 4;

/** 1 手指した局面。同じ木を何度も組み立てるので、覚えておく。 */
export function createFollow() {
    const cache = new Map<string, Place>();
    return ({ position, sfen }: Place, usi: string): Place => {
        const key = `${sfen} ${usi}`;
        const known = cache.get(key);
        if (known) return known;
        if (cache.size >= CACHE_LIMIT) cache.clear();
        const { next } = applyMoveWithState(position, usi);
        const place = { position: next, sfen: positionToBookKey(next) };
        cache.set(key, place);
        return place;
    };
}

interface TreeOptions {
    line: readonly ViewerPosition[];
    /** いまの局面の手数。 */
    ply: number;
    /** 手順の外の局面。 */
    reads: ReadonlyMap<string, BookPosition>;
    folds: TreeFolds;
    /** いまの局面と、その 1 つ前に、まず出す手の数。ほかの局面には `OTHERS` 手まで。 */
    limit: number;
    /** 手数ごとの、上位でなくても出しておく候補手。 */
    keep?: (ply: number) => string | null;
    /** 検討で見つけた手。読んでいる間に箱がずれないように、初めの手の下に、この順で続ける。 */
    found?: readonly string[];
    follow: ReturnType<typeof createFollow>;
}

/** 組み立てている途中の手。 */
interface Open {
    id: number;
    place: Place;
    moves: readonly BookMove[];
    /** 手順の上なら、その添字。 */
    index: number | null;
    /** 初めの形。`all` は分かれた手を並べ、`one` は 1 手だけ続け、`none` は先を出さない。 */
    rest: "all" | "one" | "none";
    /** 来た道の、手順を離れる所の手数と、離れてからの局面。 */
    left: number;
    trail: { sfen: string; ply: number; before: Open["trail"] } | null;
}

/**
 * いまの手順を幹にした木。いまの局面までは分かれた手も並べ、その先と候補手は 1 本ずつ続ける。
 * 手順の外の局面は `reads` にある分だけ続くので、読むほど伸びる。
 */
export function buildTree({
    line,
    ply,
    reads,
    folds,
    limit,
    keep,
    found = [],
    follow,
}: TreeOptions) {
    const nodes: TreeNode[] = [];
    const start = line[0].ply;
    const now = ply - start;
    const pliesInLine = new Map<string, number>();
    for (const at of line) if (!pliesInLine.has(at.sfen)) pliesInLine.set(at.sfen, at.ply);

    const add = (parent: number, node: Partial<TreeNode> & Pick<TreeNode, "key" | "before">) => {
        const id = nodes.length;
        nodes.push({
            children: [],
            onPath: false,
            kind: "move",
            fan: null,
            ply: id === 0 ? start : nodes[parent].ply + 1,
            parent,
            usi: null,
            move: null,
            unread: null,
            hidden: 0,
            back: null,
            ...node,
        });
        return id;
    };
    const movesAt = (index: number) => {
        const at = line[index];
        return at.known === null ? (reads.get(at.sfen)?.moves ?? at.moves) : at.moves;
    };
    const restAt = (index: number) => (index <= now ? "all" : "one");
    /** 来た道に同じ局面があれば、その手数。手順の先にある同じ局面へは、別の枝として続ける。 */
    const backTo = (sfen: string, left: number, trail: Open["trail"]) => {
        const inLine = pliesInLine.get(sfen);
        if (inLine !== undefined && inLine <= left) return inLine;
        for (let step = trail; step; step = step.before) {
            if (step.sfen === sfen) return step.ply;
        }
        return null;
    };

    const root = add(0, { key: "/", before: line[0].position, onPath: true });
    const stack: Open[] = [
        {
            id: root,
            place: line[0],
            moves: movesAt(0),
            index: 0,
            rest: restAt(0),
            left: start,
            trail: null,
        },
    ];
    let current = root;
    for (let open = stack.pop(); open; open = stack.pop()) {
        const { id, place, moves, index, rest, left, trail } = open;
        const { key } = nodes[id];
        const next = index === null ? null : (line[index + 1]?.move ?? null);
        const passed = next === null ? undefined : moves.find(({ usi }) => usi === next);
        const count = moves.length + (next !== null && !passed ? 1 : 0);
        const fanned = folds.opened.has(key) || (rest === "all" && !folds.closed.has(key));

        let shown: (BookMove | null)[];
        let isFull = false;
        if (fanned) {
            const kept = index === null ? null : (keep?.(nodes[id].ply) ?? null);
            // いまの手と並ぶ手は、その手を選ぶ前に見比べていた手なので、減らさない。
            const first = index === now || index === now - 1 ? limit : Math.min(OTHERS, limit);
            const brief = shortlist(moves, first, [next, kept]);
            isFull = folds.full.has(key) && brief.length < moves.length;
            shown = folds.full.has(key) ? [...moves] : [...brief];
            if (next !== null && !passed) shown.push(null);
        } else if (next !== null) shown = [passed ?? null];
        else shown = rest === "none" ? [] : moves.slice(0, 1);

        const children: number[] = [];
        const { back } = nodes[id];
        const opens = back !== null ? rest === "none" : rest === "none" ? count > 0 : count > 1;
        nodes[id].fan = opens ? fanned : null;
        nodes[id].children = children;
        if (back !== null) {
            if (rest === "none" && !fanned) continue;
            children.push(add(id, { key: `${key}=`, kind: "note", before: place.position, back }));
            continue;
        }

        // 通り過ぎた所の、選ばなかった手は続けない。
        const keepsShort = index !== null && index < now;
        const branches: Open[] = [];
        const branchTo = (usi: string, move: BookMove | null) => {
            const childKey = `${key}${usi}/`;
            const onPath = index !== null && usi === next;
            const child = add(id, { key: childKey, before: place.position, usi, move, onPath });
            children.push(child);
            if (onPath) {
                const at = index + 1;
                if (at === now) current = child;
                branches.push({
                    id: child,
                    place: line[at],
                    moves: movesAt(at),
                    index: at,
                    rest: restAt(at),
                    left: line[at].ply,
                    trail: null,
                });
                return;
            }
            const after = follow(place, usi);
            const read = reads.get(after.sfen);
            const returns = backTo(after.sfen, left, trail);
            nodes[child].back = returns;
            nodes[child].unread = read || returns !== null ? null : after.sfen;
            branches.push({
                id: child,
                place: after,
                moves: read?.moves ?? [],
                index: null,
                rest: keepsShort ? "none" : "one",
                left,
                trail: { sfen: after.sfen, ply: nodes[child].ply, before: trail },
            });
        };
        for (const move of shown) {
            const usi = move?.usi ?? next;
            if (usi !== null) branchTo(usi, move);
        }
        if (index === now) {
            const drawn = new Set(shown.map((move) => move?.usi ?? next));
            for (const usi of found) {
                if (!drawn.has(usi)) branchTo(usi, moves.find((move) => move.usi === usi) ?? null);
            }
        }
        if (index === now && children.length === 0 && line[now].known !== null) {
            children.push(add(id, { key: `${key}.`, kind: "note", before: place.position }));
        }
        const hidden =
            moves.length - nodes[id].children.filter((child) => nodes[child].move).length;
        if (fanned && (hidden > 0 || isFull)) {
            const kind = isFull ? "fold" : "more";
            children.push(add(id, { key: `${key}+`, kind, before: place.position, hidden }));
        }
        stack.push(...branches.reverse());
    }
    return { nodes, current };
}

const withKey = (keys: ReadonlySet<string>, key: string, on: boolean) => {
    const next = new Set(keys);
    if (on) next.add(key);
    else next.delete(key);
    return next;
};

/** 分かれた手を出しているか (`fan`) を、逆にする。たたむと、次に開くときはまた上位の手だけにする。 */
export const toggleFold = ({ opened, closed, full }: TreeFolds, key: string, fan: boolean) => ({
    opened: withKey(opened, key, !fan),
    closed: withKey(closed, key, fan),
    full: fan ? withKey(full, key, false) : full,
});

/** 候補手を全部出すか、また「ほか n」にまとめる。 */
export const showAll = (folds: TreeFolds, key: string, all: boolean): TreeFolds => ({
    ...folds,
    full: withKey(folds.full, key, all),
});

/** 手順のどこから、どの手を続けて指すと `id` に着くか。 */
export function routeTo(nodes: readonly TreeNode[], id: number) {
    const moves: string[] = [];
    let at = id;
    while (!nodes[at].onPath) {
        moves.unshift(nodes[at].usi as string);
        at = nodes[at].parent;
    }
    return { ply: nodes[at].ply, moves };
}
