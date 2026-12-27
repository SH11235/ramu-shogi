import { NnueError } from "@shogi/app-core";
import type {
    AnalysisFinished,
    EngineClient,
    EngineEvent,
    EngineInfoEvent,
} from "@shogi/engine-client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { HIRATE } from "../book-test-support";
import { walkLine } from "../positions";
import { type BookReader, createBookReader, type ReaderState } from "./reader";

const LINE = { start: HIRATE, startPly: 0, moves: ["2g2f", "8c8d", "2f2e"] };
const SFENS = walkLine(LINE).map(({ sfen }) => sfen);
const target = (ply: number, wants: string[] = []) => ({
    line: LINE,
    ply,
    sfen: SFENS[ply],
    wants,
});

const info = (depth: number, scoreCp: number, pv: string[], multipv = 1): EngineInfoEvent => ({
    type: "info",
    depth,
    scoreCp,
    pv,
    multipv,
});
const OTHERS = {
    sente: ["1g1f", "9g9f", "3g3f", "4g4f"],
    gote: ["1c1d", "9c9d", "5c5d", "6c6d"],
};
/** 1 つの深さで読んだ 5 手。1 位だけを決め、ほかは値を下げて並べる。 */
const whole = (depth: number, scoreCp: number, pv: string[], turn: keyof typeof OTHERS = "sente") =>
    [pv, ...OTHERS[turn].map((usi) => [usi])].map((line, i) =>
        info(depth, scoreCp - i, line, i + 1),
    );

/** 読んでいる局面と、手放したかだけを覚えるエンジン。 */
function createFakeEngine({ resumable = true, pauseMs = 0 } = {}) {
    const started: string[][] = [];
    const lines: string[] = [];
    const listeners = new Set<(event: EngineEvent) => void>();
    let moves: string[] = [];
    let running = 0;
    let send: (event: EngineInfoEvent) => void = () => undefined;
    let endNow = () => {};
    const client = {
        init: async () => undefined,
        loadPosition: async (_sfen: string, next: string[] = []) => {
            moves = next;
        },
        setOption: async (_name: string, value: string) => {
            lines.push(value);
        },
        subscribe(listener: (event: EngineEvent) => void) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        async search() {
            started.push(moves);
            running += 1;
            send = (event) => {
                for (const listener of listeners) listener(event);
            };
            return {
                async cancel() {
                    running -= 1;
                },
            };
        },
        dispose: vi.fn(async () => undefined),
        ...(resumable && {
            analysis: {
                available: () => true,
                async start(sessionId: string, _: unknown, onInfo: typeof send) {
                    started.push(moves);
                    running += 1;
                    send = onInfo;
                    let end = (_result: AnalysisFinished) => {};
                    const finished = new Promise<AnalysisFinished>((resolve) => {
                        end = resolve;
                    });
                    endNow = () => {
                        running -= 1;
                        end({ sessionId, resumable: false } as AnalysisFinished);
                    };
                    return {
                        sessionId,
                        runId: 1,
                        finished,
                        async pause() {
                            if (pauseMs > 0)
                                await new Promise((resolve) => setTimeout(resolve, pauseMs));
                            running -= 1;
                            end({ sessionId, resumable: false } as AnalysisFinished);
                            return finished;
                        },
                    };
                },
                release: async () => undefined,
            },
        }),
    };
    return {
        client: client as unknown as EngineClient,
        started,
        /** 局面を渡す前に替えた、読む手の数。 */
        lines,
        running: () => running,
        /** いまの探索の途中の結果を届ける。返り値は、後から遅れて届けるため。 */
        send: (events: EngineInfoEvent[]) => {
            for (const event of events) send(event);
        },
        sender: () => send,
        /** 読み切って、自分から終わる。 */
        finish: () => endNow(),
        disposed: () => client.dispose.mock.calls.length > 0,
    };
}

const settle = () => vi.advanceTimersByTimeAsync(2000);

describe("createBookReader", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        return () => vi.useRealTimers();
    });

    function setUp(engine = createFakeEngine(), prepare = async () => undefined) {
        let state: ReaderState | undefined;
        const createClient = vi.fn(() => engine.client);
        const reader = createBookReader({
            createClient,
            prepare,
            onState: (next) => {
                state = next;
            },
        });
        const valueAt = (ply: number) => {
            const best = state?.readings.get(SFENS[ply])?.moves[0];
            return best ? [best.usi, best.score.kind === "cp" && best.score.value] : null;
        };
        return { engine, reader, createClient, valueAt, state: () => state };
    }

    it.each([
        ["続きから読める解析", true],
        ["普通の探索", false],
    ])("%s で読み、止めるとエンジンも止まる", async (_, resumable) => {
        const { engine, reader, valueAt } = setUp(createFakeEngine({ resumable }));
        reader.read(target(1));
        await settle();
        engine.send(whole(8, 50, ["8c8d", "2f2e"], "gote"));
        await settle();
        // 後手番の +50 は、先手の -50。
        expect(valueAt(1)).toEqual(["8c8d", -50]);
        reader.pause();
        await settle();
        expect(engine.running()).toBe(0);
        expect(valueAt(1)).toEqual(["8c8d", -50]);
    });

    it("手を速く送ると、着いた局面だけを読む", async () => {
        const { engine, reader } = setUp();
        for (const ply of [0, 1, 2]) reader.read(target(ply));
        await settle();
        expect(engine.started).toEqual([["2g2f", "8c8d"]]);
        expect(engine.running()).toBe(1);
    });

    it("前の局面の結果が遅れて届いても、いまの局面の結果にしない", async () => {
        const { engine, reader, valueAt } = setUp();
        reader.read(target(1));
        await settle();
        const late = engine.sender();
        reader.read(target(2));
        await settle();
        late(info(20, 999, ["9i9h"]));
        await settle();
        expect(valueAt(2)).toBeNull();
        engine.send(whole(5, 30, ["2f2e"]));
        await settle();
        expect(valueAt(2)).toEqual(["2f2e", 30]);
    });

    it.each([
        ["次の局面へ進んで", (reader: BookReader) => reader.read(target(1))],
        ["止めて", (reader: BookReader) => reader.pause()],
    ])("%s、止まり切る前に戻っても、続きの結果を出す", async (_, move) => {
        const { engine, reader, state } = setUp(createFakeEngine({ pauseMs: 20 }));
        const reading = () => state()?.readings.get(SFENS[0]);
        reader.read(target(0));
        await settle();
        engine.send(whole(12, 40, ["2g2f"]));
        await settle();
        move(reader);
        await vi.advanceTimersByTimeAsync(5);
        reader.read(target(0));
        // 止まる間際の結果は、もう新しい読みのものとして届く。
        engine.send(whole(13, 50, ["2g2f"]));
        await settle();
        engine.send(whole(16, 60, ["2g2f"]));
        await settle();
        expect(engine.running()).toBe(1);
        expect(reading()).toMatchObject({ depth: 16, running: true });
        engine.finish();
        await settle();
        expect(reading()).toMatchObject({ depth: 16, running: false });
    });

    it("前に深く読んだ局面へ戻ったら、同じ深さに届くまで前の結果を残す", async () => {
        const { engine, reader, valueAt } = setUp();
        reader.read(target(0));
        await settle();
        engine.send(whole(20, 44, ["2g2f"]));
        await settle();
        reader.read(target(1));
        await settle();
        reader.read(target(0));
        await settle();
        engine.send(whole(6, 10, ["7g7f"]));
        await settle();
        expect(valueAt(0)).toEqual(["2g2f", 44]);
        engine.send(whole(20, 48, ["7g7f"]));
        await settle();
        expect(valueAt(0)).toEqual(["7g7f", 48]);
    });

    it("全部の手が同じ深さにそろうまで、前の深さの値と並びのまま", async () => {
        const { engine, reader, state } = setUp();
        reader.read(target(0));
        await settle();
        engine.send(whole(10, 44, ["2g2f"]));
        await settle();
        const before = state()?.readings.get(SFENS[0]);
        expect(before?.moves.map(({ usi }) => usi)).toEqual(["2g2f", ...OTHERS.sente]);
        const next = whole(11, 50, ["7g7f"]);
        engine.send(next.slice(0, 4));
        await settle();
        expect(state()?.readings.get(SFENS[0])).toBe(before);
        engine.send(next.slice(4));
        await settle();
        const after = state()?.readings.get(SFENS[0]);
        expect(after?.moves.map(({ depth }) => depth)).toEqual([11, 11, 11, 11, 11]);
        expect(after?.moves[0].usi).toBe("7g7f");
    });

    it("続けて上位にいた手だけを行にし、止めたら届いた手の全部を行にする", async () => {
        const { engine, reader, state } = setUp();
        const placed = () =>
            state()
                ?.readings.get(SFENS[0])
                ?.placed.map(({ usi }) => usi);
        reader.read(target(0));
        await settle();
        for (const depth of [6, 7, 8]) engine.send(whole(depth, 40, ["2g2f"]));
        await settle();
        // 浅いうちは、続けて上位にいても出さない。
        expect(placed()).toEqual([]);
        engine.send(whole(9, 50, ["7g7f"]));
        // 同じ深さが 2 度届いても、続けて上位にいた数には入れない。
        for (const _ of [1, 2]) engine.send(whole(10, 50, ["7g7f"]));
        await settle();
        expect(placed()).toEqual(OTHERS.sente);
        for (const depth of [11, 12]) engine.send(whole(depth, 50, ["7g7f"]));
        await settle();
        expect(placed()).toEqual([...OTHERS.sente, "7g7f"]);
        engine.send(whole(13, 60, ["2g2f"]));
        await settle();
        expect(placed()).toEqual([...OTHERS.sente, "7g7f"]);
        reader.pause();
        await settle();
        expect(placed()).toEqual([...OTHERS.sente, "7g7f", "2g2f"]);
    });

    it("上位に入らない手は、その手を指した局面を 1 手だけ読んで、先手から見た値と深さをそろえる", async () => {
        const { engine, reader, state } = setUp();
        const placed = (usi: string) =>
            state()
                ?.readings.get(SFENS[2])
                ?.placed.find((move) => move.usi === usi);
        reader.read(target(2, ["9i9h", "2f2e"]));
        await settle();
        engine.send(whole(11, 40, ["2f2e"]));
        await settle();
        expect(engine.started).toHaveLength(1);
        engine.send(whole(12, 40, ["2f2e"]));
        await settle();
        expect(engine.started.at(-1)).toEqual(["2g2f", "8c8d", "9i9h"]);
        expect(engine.lines).toEqual(["1"]);
        engine.send([info(10, 80, ["8d8e"])]);
        await settle();
        expect(placed("9i9h")).toBeUndefined();
        engine.send([info(11, 90, ["8d8e", "2f2e"])]);
        await settle();
        expect(placed("9i9h")).toEqual({
            usi: "9i9h",
            score: { kind: "cp", value: -90 },
            depth: 12,
            pv: ["8d8e", "2f2e"],
        });
        expect(state()?.readings.get(SFENS[2])).toMatchObject({ depth: 12, running: true });

        // 元の局面へ戻り、浅い深さから届き直しても、前の結果を替えない。
        expect(engine.started.at(-1)).toEqual(["2g2f", "8c8d"]);
        expect(engine.lines).toEqual(["1", "5"]);
        engine.send(whole(3, 999, ["7g7f"]));
        await settle();
        expect(state()?.readings.get(SFENS[2])?.moves[0].usi).toBe("2f2e");
        expect(engine.started).toHaveLength(3);
        // 上位の手だけが深くなった後は、別の手も読み直す。
        for (const depth of [13, 16]) engine.send(whole(depth, 40, ["2f2e"]));
        await settle();
        expect(engine.started.at(-1)).toEqual(["2g2f", "8c8d", "9i9h"]);
        reader.pause();
        await settle();
        expect(engine.running()).toBe(0);
        expect(state()?.readings.get(SFENS[2])).toMatchObject({ depth: 16, running: false });
        expect(placed("9i9h")?.depth).toBe(12);
    });

    it("別に読んでいる手へ進んだら、その局面を 5 手で読み直す", async () => {
        const { engine, reader, valueAt } = setUp();
        reader.read(target(0, ["2g2f"]));
        await settle();
        engine.send(whole(12, 40, ["7g7f"]));
        await settle();
        expect(engine.started).toEqual([[], ["2g2f"]]);
        reader.read(target(1));
        await settle();
        expect(engine.started).toEqual([[], ["2g2f"], ["2g2f"]]);
        expect(engine.lines).toEqual(["1", "5"]);
        engine.send(whole(10, 50, ["8c8d"], "gote"));
        await settle();
        expect(valueAt(1)).toEqual(["8c8d", -50]);
    });

    it("上位から外れた手が古い値のまま最善に見えたら、その手だけを先に読み直す", async () => {
        const { engine, reader, state } = setUp();
        const value = (usi: string) => {
            const placed = state()?.readings.get(SFENS[0])?.placed;
            const score = placed?.find((move) => move.usi === usi)?.score;
            return score?.kind === "cp" && score.value;
        };
        reader.read(target(0, ["9i9h"]));
        await settle();
        for (const depth of [10, 11, 12]) engine.send(whole(depth, 90, ["7g7f"]));
        await settle();
        engine.send([info(11, 0, ["8c8d"])]);
        await settle();
        const before = engine.started.length;
        engine.send(whole(13, 40, ["2g2f"]));
        await settle();
        expect(value("7g7f")).toBe(90);
        expect(engine.started).toHaveLength(before);
        engine.send(whole(14, 40, ["2g2f"]));
        await settle();
        expect(engine.started.slice(before)).toEqual([["7g7f"]]);
        engine.send([info(13, -20, ["8c8d"])]);
        await settle();
        expect(value("7g7f")).toBe(20);
        expect(engine.started.at(-1)).toEqual([]);

        // また上位に入って外れたら、別に読んだときの値へは戻さない。
        engine.send(whole(15, 70, ["7g7f"]));
        await settle();
        engine.send(whole(16, 40, ["2g2f"]));
        await settle();
        expect(value("7g7f")).toBe(70);
    });

    it("離れたら、読んでいる途中でもエンジンを手放す", async () => {
        const { engine, reader } = setUp();
        reader.read(target(0));
        await settle();
        await reader.dispose();
        expect(engine.running()).toBe(0);
        expect(engine.disposed()).toBe(true);
    });

    it("評価関数が無いのと、ほかの失敗を見分け、もう一度始められる", async () => {
        const prepare = vi
            .fn<() => Promise<undefined>>()
            .mockRejectedValueOnce(new NnueError("NNUE_NOT_DOWNLOADED", ""))
            .mockRejectedValueOnce(new Error("起動に失敗"))
            .mockResolvedValue(undefined);
        const { reader, state } = setUp(createFakeEngine(), prepare);
        for (const trouble of ["noEvaluator", "failed", null]) {
            reader.read(target(0));
            await settle();
            expect(state()).toMatchObject({ trouble, ready: trouble === null });
        }
    });
});
