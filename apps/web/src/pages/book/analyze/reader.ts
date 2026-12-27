import { createAnalysisController, setEngineMultiPv } from "@shogi/app-controller";
import {
    createStudyAnalysisCollector,
    listLegalMoves,
    NnueError,
    parseStudySfen,
    type StudyAnalysisCollector,
} from "@shogi/app-core";
import type { BookLine } from "@shogi/book-client";
import type { EngineClient, EngineInfoEvent } from "@shogi/engine-client";
import { sfenAfter } from "../positions";
import { withAnalysis } from "./engine";
import { placeMoves, type Reading, type ReadMove, rankMoves } from "./reading";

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
/**
 * 上位に入らない手は、この深さに届いたときと、その後 `LOOK_EVERY` 深くなるたびに、1 手ずつ別に読む。
 * 深さが 4 増えると読む時間は数倍になるので、別に読む時間が、上位を読む時間を超えない。
 */
const LOOK_FROM = SETTLED_FROM + SETTLED_DEPTHS - 1;
const LOOK_EVERY = 4;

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
    /** 上位に入らなくても、値を出す手。先のものから読む。 */
    wants: readonly string[];
}

type Found = Omit<Reading, "placed">;

/** 上位に入らない 1 手を、その手を指した局面から読む。 */
interface Lookup {
    usi: string;
    /** エンジンに渡す局面の印。同じ局面へ手を進めたときに、1 手だけの読みを引き継がないよう、別の印にする。 */
    nodeId: string;
    /** 指した局面で、ここまで読めば上位の手と深さがそろう。 */
    depth: number;
}

/** 1 つの局面を続けて見ている間。別の手を読みに行って戻っても、前の深さと並びを引き継ぐ。 */
interface Watch {
    target: ReadTarget;
    /** いまの局面で読める手の数。 */
    lines: number;
    /** 全部の手が同じ深さまで届いたときの結果。 */
    whole: Found | null;
    /** 手ごとの、続けて上位にいた深さの数。 */
    streaks: ReadonlyMap<string, number>;
    /** 別に読んだ手。 */
    extras: ReadonlyMap<string, ReadMove>;
    lookup: Lookup | null;
    /** これから別に読む手。 */
    waiting: string[];
    /** この深さに届いたら、次に別の手を読む。 */
    looksAt: number;
    /** エンジンに渡している 1 回分の読み。 */
    run: { id: string; collector: StudyAnalysisCollector } | null;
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

const sideOf = (sfen: string) => (sfen.split(" ")[1] === "b" ? "sente" : "gote");

function resultOf(collector: StudyAnalysisCollector) {
    const result = collector.finish("aborted");
    if (!result) return null;
    const moves = result.candidates.flatMap(({ score, depth, pv: [usi, ...pv] }) =>
        score && usi ? [{ usi, score, depth, pv }] : [],
    );
    return { depth: result.depth, moves };
}

/** `usi` を指した局面の読みを、`usi` の読みにする。詰みの手数と深さは、指す 1 手の分だけ増える。 */
function readAfter(usi: string, { usi: reply, score, depth, pv }: ReadMove): ReadMove {
    const isMate = score.kind === "mate" && score.plies !== null;
    return {
        usi,
        score: isMate ? { ...score, plies: (score.plies ?? 0) + 1 } : score,
        depth: depth + 1,
        pv: [reply, ...pv],
    };
}

/** 局面を次々に読む。`read` のたびに、前の局面の読みを止めて新しい局面へ移る。 */
export function createBookReader({ createClient, prepare, onState }: ReaderParts) {
    let state = NOTHING_READ;
    /** いま読ませている局面。止めている間は null。 */
    let watch: Watch | null = null;
    let cause: unknown;

    function set(patch: Partial<ReaderState>) {
        state = { ...state, ...patch };
        onState(state);
    }

    function show(from: Watch, running: boolean) {
        const { sfen } = from.target;
        const partial = running || !from.run || from.lookup ? null : resultOf(from.run.collector);
        // 1 つの深さもそろわないうちに止めたら、届いた分だけを出す。
        const found = from.whole ?? (partial && { ...partial, sfen, running });
        if (!found) return;
        const before = state.readings.get(sfen);
        // 前に深く読んだ局面へ戻ったときは、同じ深さに届くまで前の結果を出しておく。
        if (from.shownAt === null && before && before.depth > found.depth) return;
        const isSettled = (usi: string) =>
            !running ||
            from.extras.has(usi) ||
            (found.depth >= SETTLED_FROM && (from.streaks.get(usi) ?? 0) >= SETTLED_DEPTHS);
        const inside = new Set(found.moves.map(({ usi }) => usi));
        // 別に読んだ後に上位へ入り、また外れた手は、上位にいたときの値の方が深い。
        const depths = new Map(before?.placed.map(({ usi, depth }) => [usi, depth]));
        const extras = [...from.extras.values()].filter(
            ({ usi, depth }) => !inside.has(usi) && depth >= (depths.get(usi) ?? 0),
        );
        const latest = [...found.moves, ...extras];
        const placed = placeMoves(before?.placed ?? [], latest, isSettled);
        // 出す手がまだ無い間は、次を早く写す。
        if (placed.length > 0) from.shownAt = Date.now();
        set({ readings: new Map(state.readings).set(sfen, { ...found, placed, running }) });
    }

    function showSoon(from: Watch) {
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

    /** `watch` の局面か、別に読む手を指した局面を、エンジンに読ませる。 */
    function follow({ target, lookup }: Watch) {
        const { line, ply, sfen } = target;
        const moves = line.moves.slice(0, ply - line.startPly);
        void controller.select({
            nodeId: lookup?.nodeId ?? sfen,
            sfen: `${line.start} ${line.startPly + 1}`,
            moves: lookup ? [...moves, lookup.usi] : moves,
        });
        void controller.start();
    }

    function lookNext(from: Watch) {
        const usi = from.waiting.shift();
        const depth = (from.whole?.depth ?? 0) - 1;
        from.lookup = usi
            ? { usi, nodeId: `${sfenAfter(parseStudySfen(from.target.sfen), usi)} only`, depth }
            : null;
        follow(from);
    }

    /** 上位に入らない手のうち、値を出しておくもの。 */
    function missingFrom({ target, whole }: Watch): string[] {
        const inside = new Set(whole?.moves.map(({ usi }) => usi));
        const placed = state.readings.get(target.sfen)?.placed ?? [];
        const wants = new Set([...target.wants, ...placed.map(({ usi }) => usi)]);
        return [...wants].filter((usi) => !inside.has(usi));
    }

    /** 上位から外れたまま、浅い読みの値で最善に見えている手。 */
    function outdatedBest({ target, extras }: Watch, found: Found): string[] {
        const reading = state.readings.get(target.sfen);
        const best = reading && rankMoves(reading).at(0);
        if (!best || found.moves.some(({ usi }) => usi === best)) return [];
        const shown = reading.placed.find(({ usi }) => usi === best)?.depth ?? 0;
        const depth = Math.max(shown, extras.get(best)?.depth ?? 0);
        return depth < found.depth - 1 ? [best] : [];
    }

    function onWhole(from: Watch, found: Found) {
        if (found.moves.length !== from.lines) return;
        // 手は 1 つずつ次の深さに届く。そろう前に見せると、深さの違う値が混ざって並ぶ。
        if (found.moves.some(({ depth }) => depth !== found.depth)) return;
        const before = from.whole?.depth ?? 0;
        // 別の手を読んで戻った後は、浅い深さから届き直す。
        if (found.depth < before) return;
        if (found.depth > before) {
            from.streaks = new Map(
                found.moves.map(({ usi }) => [usi, (from.streaks.get(usi) ?? 0) + 1]),
            );
        }
        from.whole = found;
        showSoon(from);
        const isDue = found.depth >= from.looksAt;
        from.waiting = isDue ? missingFrom(from) : outdatedBest(from, found);
        if (from.waiting.length === 0) return;
        if (isDue) from.looksAt = found.depth + LOOK_EVERY;
        lookNext(from);
    }

    function onLookup(from: Watch, lookup: Lookup, found: ReadMove | undefined) {
        if (!found || found.depth < lookup.depth) return;
        from.extras = new Map(from.extras).set(lookup.usi, readAfter(lookup.usi, found));
        showSoon(from);
        lookNext(from);
    }

    function runOf(from: Watch, id: string, nodeId: string) {
        if (from.run?.id !== id) {
            const collector = createStudyAnalysisCollector({
                runId: id,
                sideToMove: sideOf(nodeId),
            });
            from.run = { id, collector };
        }
        return from.run;
    }

    function onInfo(nodeId: string, id: string, info: EngineInfoEvent) {
        const from = watch;
        if (!from || nodeId !== (from.lookup?.nodeId ?? from.target.sfen)) return;
        const { collector } = runOf(from, id, nodeId);
        collector.push(info);
        const result = resultOf(collector);
        if (!result) return;
        if (from.lookup) onLookup(from, from.lookup, result.moves.at(0));
        else onWhole(from, { ...result, sfen: from.target.sfen, running: true });
    }

    /** `watch` を手放して、出している結果を止まったものにする。 */
    function leave() {
        const from = watch;
        watch = null;
        if (!from) return;
        clearTimeout(from.timer);
        show(from, false);
    }

    const controller = createAnalysisController({
        createClient() {
            const client = withAnalysis(createClient());
            let lines = MULTI_PV;
            return {
                ...client,
                async loadPosition(...position) {
                    const next = watch?.lookup ? 1 : MULTI_PV;
                    if (next !== lines) await setEngineMultiPv(client, next);
                    lines = next;
                    return client.loadPosition(...position);
                },
            };
        },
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
                clearTimeout(watch?.timer);
                watch = null;
                const trouble = cause instanceof NnueError ? "noEvaluator" : "failed";
                cause = undefined;
                set({ ready: false, trouble });
            }
        },
        onInfo: ({ nodeId }, id, info) => onInfo(nodeId, id, info),
        onFinished({ nodeId }) {
            // 別の手や局面へ移るために止めたのなら、もう `nodeId` を読ませていない。
            if (!watch || nodeId !== (watch.lookup?.nodeId ?? watch.target.sfen)) return;
            // 読み切って終わったとき。別に読む手なら、そろわなくても次へ進む。
            if (watch.lookup) lookNext(watch);
            else leave();
        },
    });

    return {
        read(target: ReadTarget) {
            if (watch?.target.sfen === target.sfen) {
                watch.target = target;
                return;
            }
            leave();
            watch = {
                target,
                lines: Math.min(MULTI_PV, listLegalMoves(parseStudySfen(target.sfen)).length),
                whole: null,
                streaks: new Map(),
                extras: new Map(),
                lookup: null,
                waiting: [],
                looksAt: LOOK_FROM,
                run: null,
                timer: undefined,
                shownAt: null,
            };
            follow(watch);
        },
        pause() {
            leave();
            void controller.pause();
        },
        dispose() {
            leave();
            return controller.dispose();
        },
    };
}
