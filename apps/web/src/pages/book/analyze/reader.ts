import { createAnalysisController } from "@shogi/app-controller";
import {
    createStudyAnalysisCollector,
    listLegalMoves,
    NnueError,
    parseStudySfen,
    type StudyAnalysisCollector,
} from "@shogi/app-core";
import type { BookLine } from "@shogi/book-client";
import type { EngineClient } from "@shogi/engine-client";
import { withAnalysis } from "./engine";
import { placeMoves, type Reading } from "./reading";

/** 読む手の数。結果を集める部品の上限でもある。 */
export const MULTI_PV = 5;

/** 途中の結果を画面に写す間隔。値が次々に替わると読めないので、間を空ける。 */
const WRITE_INTERVAL = 2000;
/** ごく浅い結果を最初に見せないための間。 */
const FIRST_WRITE = 400;
/**
 * この深さに届いた後、続けて `SETTLED_DEPTHS` の深さで上位にいた手を、画面に出す。出した手は消さないので、
 * 浅い読みで一度だけ上がった手と、その値を残さない。
 */
const SETTLED_FROM = 10;
const SETTLED_DEPTHS = 3;

export interface ReaderState {
    /** 局面ごとの結果。鍵は手数を含まない SFEN。 */
    readings: ReadonlyMap<string, Reading>;
    /** エンジンと評価関数の準備ができた。 */
    ready: boolean;
    trouble: "noEvaluator" | "failed" | null;
}

export const NOTHING_READ: ReaderState = { readings: new Map(), ready: false, trouble: null };

export interface ReadTarget {
    line: BookLine;
    ply: number;
    /** 手数を含まない SFEN。 */
    sfen: string;
}

type Found = Omit<Reading, "placed">;

interface Session {
    id: string;
    sfen: string;
    collector: StudyAnalysisCollector;
    /** いまの局面で読める手の数。 */
    lines: number;
    /** 全部の手が同じ深さまで届いたときの結果。 */
    whole: Found | null;
    /** 手ごとの、続けて上位にいた深さの数。 */
    streaks: ReadonlyMap<string, number>;
    timer: ReturnType<typeof setTimeout> | undefined;
    /** 最後に、出す手のある結果を写した時刻。まだなら null。 */
    shownAt: number | null;
}

interface ReaderParts {
    createClient: () => EngineClient;
    prepare: (client: EngineClient) => Promise<void>;
    onState: (state: ReaderState) => void;
}

export type BookReader = ReturnType<typeof createBookReader>;

/** 局面を次々に読む。`read` のたびに、前の局面の読みを止めて新しい局面へ移る。 */
export function createBookReader({ createClient, prepare, onState }: ReaderParts) {
    let state = NOTHING_READ;
    let session: Session | null = null;
    let cause: unknown;

    function set(patch: Partial<ReaderState>) {
        state = { ...state, ...patch };
        onState(state);
    }

    function readingOf({ collector, sfen }: Session): Found | null {
        const result = collector.finish("aborted");
        if (!result) return null;
        const moves = result.candidates.flatMap(({ score, depth, pv: [usi, ...pv] }) =>
            score && usi ? { usi, score, depth, pv } : [],
        );
        return { sfen, depth: result.depth, moves, running: true };
    }

    function show(from: Session, running: boolean) {
        // 1 つの深さもそろわないうちに止めたら、届いた分だけを出す。
        const found = from.whole ?? (running ? null : readingOf(from));
        if (!found) return;
        const before = state.readings.get(found.sfen);
        // 前に深く読んだ局面へ戻ったときは、同じ深さに届くまで前の結果を出しておく。
        if (from.shownAt === null && before && before.depth > found.depth) return;
        const isSettled = (usi: string) =>
            !running ||
            (found.depth >= SETTLED_FROM && (from.streaks.get(usi) ?? 0) >= SETTLED_DEPTHS);
        const placed = placeMoves(before?.placed ?? [], found.moves, isSettled);
        // 出す手がまだ無い間は、次を早く写す。
        if (placed.length > 0) from.shownAt = Date.now();
        set({ readings: new Map(state.readings).set(found.sfen, { ...found, placed, running }) });
    }

    function showSoon(from: Session) {
        if (from.timer !== undefined) return;
        const wait =
            from.shownAt === null ? FIRST_WRITE : from.shownAt + WRITE_INTERVAL - Date.now();
        from.timer = setTimeout(
            () => {
                from.timer = undefined;
                show(from, true);
            },
            Math.max(0, wait),
        );
    }

    function sessionOf(id: string, sfen: string): Session {
        if (session?.id === id) return session;
        clearTimeout(session?.timer);
        session = {
            id,
            sfen,
            lines: Math.min(MULTI_PV, listLegalMoves(parseStudySfen(sfen)).length),
            whole: null,
            streaks: new Map(),
            collector: createStudyAnalysisCollector({
                runId: id,
                sideToMove: sfen.split(" ")[1] === "b" ? "sente" : "gote",
            }),
            timer: undefined,
            shownAt: null,
        };
        return session;
    }

    const controller = createAnalysisController({
        createClient: () => withAnalysis(createClient()),
        async prepare(client) {
            try {
                await prepare(client);
            } catch (error) {
                cause = error;
                throw error;
            }
        },
        onState({ phase }) {
            if (phase === "preparing") {
                if (state.trouble) set({ trouble: null });
            } else if (phase === "running") {
                if (!state.ready) set({ ready: true });
            } else if (phase === "error" && !state.trouble) {
                // 失敗した後も、並んでいた操作のたびに同じ失敗が届く。
                clearTimeout(session?.timer);
                session = null;
                const trouble = cause instanceof NnueError ? "noEvaluator" : "failed";
                cause = undefined;
                set({ ready: false, trouble });
            }
        },
        onInfo({ nodeId }, id, info) {
            const from = sessionOf(id, nodeId);
            from.collector.push(info);
            const reading = readingOf(from);
            // 手は 1 つずつ次の深さに届く。そろう前に見せると、深さの違う値が混ざって並ぶ。
            if (reading?.moves.length !== from.lines) return;
            if (reading.moves.some(({ depth }) => depth !== reading.depth)) return;
            if (reading.depth !== from.whole?.depth) {
                from.streaks = new Map(
                    reading.moves.map(({ usi }) => [usi, (from.streaks.get(usi) ?? 0) + 1]),
                );
            }
            from.whole = reading;
            showSoon(from);
        },
        onFinished(_target, { sessionId }) {
            if (session?.id !== sessionId) return;
            clearTimeout(session.timer);
            show(session, false);
        },
    });

    return {
        read({ line, ply, sfen }: ReadTarget) {
            void controller.select({
                nodeId: sfen,
                sfen: `${line.start} ${line.startPly + 1}`,
                moves: line.moves.slice(0, ply - line.startPly),
            });
            void controller.start();
        },
        pause: () => void controller.pause(),
        dispose: () => controller.dispose(),
    };
}
