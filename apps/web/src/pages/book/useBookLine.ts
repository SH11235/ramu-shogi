import type {
    AdditionsState,
    BookErrorCode,
    BookLine,
    BookMove,
    BookPosition,
    LineResult,
    OpenBook,
} from "@shogi/book-client";
import { isBookError } from "@shogi/book-client";
import { useEffect, useState } from "react";
import { type LinePoint, walkLine } from "./positions";
import { type BookView, originOf } from "./view";
import type { ViewerPosition } from "./viewer/context";

/** 1 位の手で先へ延ばす手数。 */
export const EXTEND = 60;

const NO_MOVES: BookMove[] = [];

interface Fetched {
    request: BookLine;
    /** 延ばした先も含む手。 */
    moves: string[];
    end: LineResult["end"];
    additions: AdditionsState;
}

/** `request` から引いた `moves` を、`line` の手順と、その先の続きにも使える。 */
export const covers = ({ request, moves }: Pick<Fetched, "request" | "moves">, line: BookLine) =>
    request.start === line.start &&
    request.startPly === line.startPly &&
    // 通った手が減ったら、残りはもう捨てた手で、1 位の手とは限らない。
    request.moves.length <= line.moves.length &&
    line.moves.length <= moves.length &&
    line.moves.every((move, i) => move === moves[i]);

const withFound = (found: readonly BookPosition[]) => (old: ReadonlyMap<string, BookPosition>) =>
    new Map([...old, ...found.map((at) => [at.sfen, at] as const)]);

export interface ShownLine {
    line: ViewerPosition[];
    origin: ViewerPosition[];
    /** 延ばした先も含む手。 */
    moves: string[];
    brokenAt: number | null;
    current: ViewerPosition;
    loading: boolean;
    /** 手順の全部と、延ばした先まで届いた。 */
    settled: boolean;
    failure: BookErrorCode | null;
}

/**
 * 手順の各局面を定跡から引く。盤と手数は定跡を待たずに決まり、一度引いた候補手はすぐに出す。
 */
export function useBookLine(
    book: OpenBook,
    view: Pick<BookView, "line" | "from" | "ply" | "before">,
    additions: AdditionsState,
): ShownLine {
    const { line, ply } = view;
    const originView = originOf(view);
    const [positions, setPositions] = useState<ReadonlyMap<string, BookPosition>>(new Map());
    const [fetched, setFetched] = useState<Fetched | null>(null);
    const [failure, setFailure] = useState<BookErrorCode | null>(null);

    const covering = fetched && covers(fetched, line) ? fetched : null;
    const points = walkLine(covering ? { ...line, moves: covering.moves } : line);
    const last = line.startPly + points.length - 1;
    const point = points[Math.min(ply, last) - line.startPly];

    const settled =
        covering !== null &&
        covering.additions === additions &&
        // 延ばした先の終わりまで進んだら、そこからまた延ばす。
        !(
            covering.end === "limit" &&
            ply === last &&
            covering.request.moves.length < line.moves.length
        );
    const wanted = settled ? null : line;
    const [originRead, setOriginRead] = useState<{
        view: BookView;
        additions: AdditionsState;
    } | null>(null);
    const originWanted =
        settled && (originRead?.view !== originView || originRead?.additions !== additions)
            ? originView
            : null;
    const missing = positions.has(point.sfen) ? null : point.sfen;

    useEffect(() => {
        if (missing === null) return;
        const controller = new AbortController();
        const { signal } = controller;
        book.position(missing, signal).then(
            (found) => {
                if (!signal.aborted) setPositions(withFound([found]));
            },
            // 同じ理由で `line` も失敗するので、知らせるのはそちらだけにする。
            () => undefined,
        );
        return () => controller.abort();
    }, [book, missing]);

    useEffect(() => {
        if (!wanted) return;
        const controller = new AbortController();
        const { signal } = controller;
        book.line(wanted, { extend: EXTEND, signal }).then(
            (result) => {
                if (signal.aborted) return;
                setPositions(withFound(result.positions));
                const moves = result.positions.flatMap(({ move }) => move ?? []);
                setFetched({
                    request: wanted,
                    moves: result.brokenAt === null ? moves : wanted.moves,
                    end: result.end,
                    additions,
                });
                setFailure(null);
            },
            (error: unknown) => {
                if (!signal.aborted) setFailure(isBookError(error) ? error.code : "crashed");
            },
        );
        return () => controller.abort();
    }, [book, additions, wanted]);

    // 読み込み直した後は、元の手順の候補手がまだ無い。
    useEffect(() => {
        if (!originWanted) return;
        const controller = new AbortController();
        const { signal } = controller;
        book.line(originWanted.line, { signal }).then(
            (result) => {
                if (signal.aborted) return;
                setPositions(withFound(result.positions));
                setOriginRead({ view: originWanted, additions });
            },
            // 読めなくなったことは、いまの手順の側が知らせる。
            () => undefined,
        );
        return () => controller.abort();
    }, [book, additions, originWanted]);

    const show = (at: LinePoint, passed: boolean): ViewerPosition => {
        const found = positions.get(at.sfen);
        return { ...at, known: found?.known ?? null, moves: found?.moves ?? NO_MOVES, passed };
    };
    const shown = points.map((at) => show(at, at.ply <= line.startPly + line.moves.length));
    const origin = originView
        ? walkLine(originView.line)
              .slice(0, originView.ply - originView.line.startPly + 1)
              .map((at) => show(at, true))
        : [];
    const current = shown[point.ply - line.startPly];
    const broken = points.length <= line.moves.length;
    return {
        line: shown,
        origin,
        moves: points.flatMap(({ move }) => move ?? []),
        brokenAt: broken ? line.startPly + points.length : null,
        current,
        loading: current.known === null && failure === null,
        settled,
        failure,
    };
}
