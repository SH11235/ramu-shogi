import { applyMoveWithState, parseStudySfen, positionToBookKey } from "@shogi/app-core";
import type {
    AddedGroup,
    AheadMove,
    AheadRequest,
    BookLine,
    BookMove,
    BookPosition,
    BookState,
    OpenBook,
    SeenPlace,
} from "@shogi/book-client";
import type { Reading } from "./analyze/reading";
import { walkLine } from "./positions";

export const HIRATE = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b -";

const EMPTY_STATE: BookState = {
    positions: 4,
    indexing: null,
    propagated: true,
    writable: true,
    additions: {
        groups: [],
        moves: 0,
        values: "same",
        changedPositions: null,
        saved: true,
        unfiledSince: null,
        unkept: false,
    },
    unscored: false,
    failure: null,
};

/** 外から終わらせる Promise。 */
export function deferred<T = void>() {
    let resolve: (value: T) => void = () => undefined;
    let reject: (reason: unknown) => void = () => undefined;
    const promise = new Promise<T>((onResolve, onReject) => {
        resolve = onResolve;
        reject = onReject;
    });
    return { promise, resolve, reject };
}

/** どの手も使われ、ファイルには保存していないまとまり。 */
export const testGroup = (
    part: Partial<AddedGroup> & Pick<AddedGroup, "id" | "steps">,
): AddedGroup => ({
    addedAt: 0,
    order: 0,
    line: null,
    used: part.steps.map(() => true),
    inFile: part.steps.map(() => false),
    filed: false,
    status: null,
    ...part,
});

/** `"2g2f:40 7g7f:30"` を良い順に読んだ結果。`placed` を省くと、どの手も画面に出ている。 */
export function testReading(
    sfen: string,
    depth: number,
    text: string,
    { placed, running = true }: Partial<Pick<Reading, "placed" | "running">> = {},
): Reading {
    const moves = text.split(" ").map((entry) => {
        const [usi, value] = entry.split(":");
        return { usi, depth, pv: [], score: { kind: "cp" as const, value: Number(value) } };
    });
    return { sfen, depth, moves, placed: placed ?? moves, running };
}

function parseMoves(text: string, turn: "sente" | "gote"): BookMove[] {
    const moves = text.split(" ").map((entry) => {
        const [usi, value] = entry.split(":");
        return { usi, value: Number(value) };
    });
    const best = moves[0].value;
    return moves.map(({ usi, value }) => ({
        usi,
        value,
        loss: turn === "sente" ? best - value : value - best,
        depth: 1,
        origin: "book",
    }));
}

/**
 * 平手からの手順ごとに候補手を書いた、小さい定跡。
 * `{ "": "2g2f:44 7g7f:40", "2g2f": "8c8d:38" }`
 */
export function createTestBook(tree: Record<string, string>) {
    const positions = new Map<string, BookPosition>();
    for (const [path, moves] of Object.entries(tree)) {
        const line = { start: HIRATE, startPly: 0, moves: path ? path.split(" ") : [] };
        const { sfen, position } = walkLine(line)[line.moves.length];
        positions.set(sfen, {
            sfen,
            turn: position.turn,
            known: true,
            moves: parseMoves(moves, position.turn),
        });
    }
    const lookUp = (sfen: string): BookPosition =>
        positions.get(sfen) ?? {
            sfen,
            turn: parseStudySfen(sfen).turn,
            known: false,
            moves: [],
        };
    const follow = (sfen: string, usi: string) =>
        positionToBookKey(applyMoveWithState(parseStudySfen(sfen), usi).next);

    /** `line` の後の `usi` から、最善の手をたどる。 */
    const continuation = (line: BookLine, usi: string): AheadMove => {
        const replies: string[] = [];
        let next = lookUp(follow(walkLine(line)[line.moves.length].sfen, usi));
        while (next.moves.length > 0) {
            replies.push(next.moves[0].usi);
            next = lookUp(follow(next.sfen, next.moves[0].usi));
        }
        return { usi, count: replies.length, replies, end: "stop" };
    };

    let state = EMPTY_STATE;
    const listeners = new Set<() => void>();
    const requests: string[] = [];
    const remembered: SeenPlace[] = [];
    const later = async <T>(signal: AbortSignal | undefined, result: () => T): Promise<T> => {
        await Promise.resolve();
        signal?.throwIfAborted();
        return result();
    };

    const book: Partial<OpenBook> = {
        id: "sample",
        name: "sample.ybb.gz",
        format: "ybb",
        bytes: 1,
        reopenable: true,
        getState: () => state,
        subscribe(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        opening: async () => ({ start: HIRATE, startPly: 0, moves: [] }),
        // 書いてある手順のうち、その局面に着くもの。
        route: (sfen, signal) =>
            later(signal, () => {
                const paths = Object.keys(tree).map((path) => (path ? path.split(" ") : []));
                const moves = paths.find(
                    (path) =>
                        walkLine({ start: HIRATE, startPly: 0, moves: path }).at(-1)?.sfen === sfen,
                );
                const line = { start: moves ? HIRATE : sfen, startPly: 0, moves: moves ?? [] };
                return { line, mirrored: false };
            }),
        placed: async () => ({ matched: 0, positions: [] }),
        position(sfen, signal) {
            requests.push("position");
            return later(signal, () => lookUp(sfen));
        },
        line(line, { extend = 0, signal } = {}) {
            requests.push(`line ${line.moves.join(" ")}`);
            return later(signal, () => {
                const moves = [...line.moves];
                const points = walkLine(line);
                let next = lookUp(points[points.length - 1].sfen);
                while (next.moves.length > 0 && moves.length < line.moves.length + extend) {
                    moves.push(next.moves[0].usi);
                    next = lookUp(follow(next.sfen, next.moves[0].usi));
                }
                return {
                    positions: walkLine({ ...line, moves }).map(({ ply, move, sfen }) => ({
                        ...lookUp(sfen),
                        ply,
                        move,
                    })),
                    brokenAt: null,
                    end: next.moves.length > 0 ? ("limit" as const) : ("stop" as const),
                };
            });
        },
        ahead({ line, moves }: AheadRequest, onMove: (move: AheadMove) => void, signal) {
            requests.push(`ahead ${moves.join(" ")}`);
            return later(signal, () => {
                for (const usi of moves) {
                    const move = continuation(line, usi);
                    const replies = move.replies.slice(0, 3);
                    const isCut = replies.length < move.replies.length;
                    onMove({ ...move, replies, end: isCut ? "limit" : move.end });
                }
            });
        },
        continuation({ line, move }, signal) {
            requests.push(`continuation ${move}`);
            return later(signal, () => continuation(line, move));
        },
        remember: (place) => void remembered.push(place),
        setShown: () => undefined,
        close: () => undefined,
    };
    return {
        book: book as OpenBook,
        requests,
        remembered,
        setState(next: Partial<BookState>) {
            state = { ...state, ...next };
            for (const listener of listeners) listener();
        },
    };
}
