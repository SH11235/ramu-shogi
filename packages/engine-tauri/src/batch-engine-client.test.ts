import type { EngineEvent } from "@shogi/engine-client";
import { expect, it, vi } from "vitest";
import {
    createTauriBatchEngineClient,
    createTauriEngineClient,
    getNativeBatchParallelism,
} from "./index";

const { invoke, listen } = vi.hoisted(() => ({
    invoke: vi.fn(),
    listen: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
    invoke,
    Channel: class {
        constructor(readonly onmessage: (event: EngineEvent) => void) {}
    },
}));
vi.mock("@tauri-apps/api/event", () => ({ listen }));
vi.mock("@tauri-apps/api/webview", () => ({ getCurrentWebview: () => ({ label: "main" }) }));

it("delivers the stopped search's final channel events before cancel resolves", async () => {
    invoke.mockResolvedValue(undefined);
    const client = createTauriBatchEngineClient();
    const listener = vi.fn();
    client.subscribe(listener);
    const handle = await client.search({ limits: { maxDepth: 2 } });
    const events = invoke.mock.lastCall?.[1].events;
    const cancelled = vi.fn();
    const stopping = handle.cancel().then(cancelled);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(cancelled).not.toHaveBeenCalled();
    const info = { type: "info", nodes: 6000 };
    const bestmove = { type: "bestmove", move: "2g2f" };
    events.onmessage(info);
    events.onmessage(bestmove);
    await stopping;
    events.onmessage(info);
    expect(listener.mock.calls).toEqual([[info], [bestmove]]);
});

it("routes each worker and search separately, including a stale cancel", async () => {
    invoke.mockImplementation(async (command) =>
        command === "engine_thread_info"
            ? { activeThreads: 1, maxThreads: 96, hardwareConcurrency: 96, threadedAvailable: true }
            : undefined,
    );
    const first = createTauriBatchEngineClient();
    const second = createTauriBatchEngineClient();
    const firstListener = vi.fn();
    const secondListener = vi.fn();
    first.subscribe(firstListener);
    second.subscribe(secondListener);
    await Promise.all([first.init({ threads: 1 }), second.init({ threads: 1 })]);

    await first.loadPosition("startpos");
    await second.loadPosition("startpos", ["7g7f"], { passRights: { sente: 1, gote: 2 } });
    const positionCalls = invoke.mock.calls.filter(
        ([command]) => command === "engine_batch_position",
    );
    expect(positionCalls).toHaveLength(2);
    const firstId = positionCalls[0][1].workerId;
    const secondId = positionCalls[1][1].workerId;
    expect(firstId).not.toBe(secondId);
    expect(positionCalls[1][1]).toEqual({
        workerId: secondId,
        sfen: "startpos",
        moves: ["7g7f"],
        passRights: { sente: 1, gote: 2 },
    });

    const lastSearch = () => {
        const call = invoke.mock.lastCall;
        if (call?.[0] !== "engine_batch_search") throw new Error("Expected batch search IPC");
        return call[1] as { searchId: string; events: { onmessage: (event: EngineEvent) => void } };
    };
    const params = { limits: { maxDepth: 2 } };
    const old = await first.search(params);
    const { events: previousEvents, searchId: previousId } = lastSearch();
    previousEvents.onmessage({ type: "bestmove", move: "7g7f" });
    firstListener.mockClear();
    await first.search(params);
    const { events: currentEvents, searchId: currentId } = lastSearch();
    await second.search(params);
    const { events: secondEvents } = lastSearch();

    await old.cancel();
    expect(invoke.mock.lastCall).toEqual([
        "engine_batch_stop",
        { workerId: firstId, searchId: previousId },
    ]);
    expect(currentId).not.toBe(previousId);
    previousEvents.onmessage({ type: "info", scoreCp: 123 });
    secondEvents.onmessage({ type: "bestmove", move: "3c3d" });
    currentEvents.onmessage({ type: "bestmove", move: "2g2f" });
    expect(firstListener).toHaveBeenCalledExactlyOnceWith({ type: "bestmove", move: "2g2f" });
    expect(secondListener).toHaveBeenCalledExactlyOnceWith({ type: "bestmove", move: "3c3d" });
    expect(listen).not.toHaveBeenCalled();

    await first.dispose();
    expect(invoke.mock.lastCall).toEqual(["engine_batch_dispose", { workerId: firstId }]);
    expect(await getNativeBatchParallelism()).toBe(96);
});

it("preserves the admitted study search when another search fails admission", async () => {
    let rejectBusy!: (reason: Error) => void;
    const blocked = new Promise<never>((_, reject) => {
        rejectBusy = reject;
    });
    const searches: Array<{ onmessage: (event: EngineEvent) => void }> = [];
    let gameEvents!: (event: { payload: unknown }) => void;
    let gameRequest: string | undefined;
    invoke.mockImplementation(async (command, args) => {
        if (command === "engine_thread_info") {
            return {
                activeThreads: 1,
                maxThreads: 8,
                hardwareConcurrency: 8,
                threadedAvailable: true,
            };
        }
        if (command === "engine_search") {
            gameRequest = args.requestId;
            return { epoch: "1" };
        }
        if (command === "engine_batch_search") {
            searches.push(args.events);
            if (searches.length === 2) return blocked;
        }
    });
    listen.mockImplementation(async (_eventName, callback) => {
        gameEvents = callback;
        return () => {};
    });

    const game = createTauriEngineClient({ useMockOnError: false });
    const study = createTauriBatchEngineClient();
    const gameListener = vi.fn();
    const studyListener = vi.fn();
    game.subscribe(gameListener);
    study.subscribe(studyListener);
    await game.init();
    await game.search({ limits: { maxDepth: 1 } });
    const gameBestmove = { type: "bestmove", move: "7g7f" } as const;
    gameEvents({
        payload: {
            requestId: gameRequest,
            type: "event",
            epoch: "1",
            sequence: 1,
            event: gameBestmove,
        },
    });
    await game.stop();
    await study.init();

    const admitted = await study.search({ limits: { maxDepth: 2 } });
    const busy = study.search({ limits: { maxDepth: 3 } }).catch((reason: unknown) => reason);
    await vi.waitFor(() => expect(searches).toHaveLength(2));

    const studyInfo = { type: "info", nodes: 6000 } as const;
    const studyBestmove = { type: "bestmove", move: "3c3d" } as const;
    searches[0].onmessage(studyInfo);
    rejectBusy(new Error("Batch worker is already searching"));
    expect(await busy).toMatchObject({ message: "Batch worker is already searching" });
    searches[1].onmessage({ type: "info", nodes: 9000 });

    const complete = vi.fn();
    const cancellation = admitted.cancel().then(complete);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const waitedForTerminal = complete.mock.calls.length === 0;
    searches[0].onmessage(studyBestmove);
    await cancellation;

    expect(studyListener.mock.calls).toEqual([[studyInfo], [studyBestmove]]);
    expect(waitedForTerminal).toBe(true);
    expect(gameListener.mock.calls).toEqual([[gameBestmove]]);
    await study.dispose();
    await game.dispose();
});
it("delivers a terminal event before acknowledgment without restoring the finished search", async () => {
    let acknowledge!: () => void;
    const pending = new Promise<void>((resolve) => {
        acknowledge = resolve;
    });
    const searches: Array<{ onmessage: (event: EngineEvent) => void }> = [];
    invoke.mockImplementation(async (command, args) => {
        if (command === "engine_batch_search") {
            searches.push(args.events);
            if (searches.length === 1) return pending;
        }
    });
    const study = createTauriBatchEngineClient();
    const listener = vi.fn();
    study.subscribe(listener);
    const previous = study.search({ limits: { maxDepth: 2 } });
    await vi.waitFor(() => expect(searches).toHaveLength(1));
    const first = { type: "bestmove", move: "7g7f" } as const;
    searches[0].onmessage(first);

    await study.search({ limits: { maxDepth: 3 } });
    acknowledge();
    await previous;
    searches[0].onmessage({ type: "info", nodes: 4000 });
    const next = { type: "bestmove", move: "3c3d" } as const;
    searches[1].onmessage(next);
    expect(listener.mock.calls).toEqual([[first], [next]]);
    await study.dispose();
});

it.each(["stop", "reset", "dispose"] as const)(
    "does not re-admit an older batch search when its pending IPC finishes after %s",
    async (method) => {
        let acknowledge!: () => void;
        const pending = new Promise<void>((resolve) => {
            acknowledge = resolve;
        });
        const searches: Array<{ onmessage: (event: EngineEvent) => void }> = [];
        invoke.mockImplementation(async (command, args) => {
            if (command === "engine_batch_search") {
                searches.push(args.events);
                if (searches.length === 1) return pending;
            }
        });
        const study = createTauriBatchEngineClient();
        const oldListener = vi.fn();
        study.subscribe(oldListener);
        const previous = study.search({ limits: { maxDepth: 2 } });
        await vi.waitFor(() => expect(searches).toHaveLength(1));
        await study[method]?.();
        const currentListener = vi.fn();
        const unsubscribe = study.subscribe(currentListener);

        acknowledge();
        await previous;
        const stale = { type: "bestmove", move: "7g7f" } as const;
        searches[0].onmessage(stale);
        expect(oldListener).not.toHaveBeenCalled();
        expect(currentListener).not.toHaveBeenCalled();

        await study.search({ limits: { maxDepth: 3 } });
        searches[0].onmessage(stale);
        const current = { type: "bestmove", move: "3c3d" } as const;
        searches[1].onmessage(current);
        expect(currentListener).toHaveBeenCalledExactlyOnceWith(current);
        unsubscribe();
        await study.dispose();
    },
);

it.each(["acknowledged", "rejected"] as const)(
    "a newer batch search still delivers events while a stop and an old %s request resolve",
    async (result) => {
        let acknowledgeOld!: () => void;
        let rejectOld!: (reason: Error) => void;
        let acknowledgeStop!: () => void;
        const oldResponse = new Promise<void>((resolve, reject) => {
            acknowledgeOld = resolve;
            rejectOld = reject;
        });
        const stopResponse = new Promise<void>((resolve) => {
            acknowledgeStop = resolve;
        });
        const searches: Array<{
            workerId: string;
            searchId: string;
            events: { onmessage: (event: EngineEvent) => void };
        }> = [];
        invoke.mockImplementation(async (command, args) => {
            if (command === "engine_batch_search") {
                searches.push(args);
                if (searches.length === 1) return oldResponse;
            }
            if (command === "engine_batch_stop" && !args.searchId) return stopResponse;
        });

        const study = createTauriBatchEngineClient();
        const listener = vi.fn();
        study.subscribe(listener);
        const old = study.search({ limits: { maxDepth: 2 } }).then(
            (handle) => ({ ok: true, handle }) as const,
            (reason: unknown) => ({ ok: false, reason }) as const,
        );
        await vi.waitFor(() => expect(searches).toHaveLength(1));

        const { workerId, searchId: oldId } = searches[0];
        const stopping = study.stop();
        await vi.waitFor(() =>
            expect(invoke).toHaveBeenCalledWith("engine_batch_stop", { workerId }),
        );

        // Native has handled the stop; only its acknowledgment is still in flight.
        await study.search({ limits: { maxDepth: 3 } });
        const current = searches[1];
        const beforeStopAck = { type: "info", nodes: 9000 } as const;
        current.events.onmessage(beforeStopAck);
        if (result === "acknowledged") acknowledgeOld();
        else rejectOld(new Error("late failure"));
        const outcome = await old;
        expect(outcome.ok).toBe(result === "acknowledged");

        if (outcome.ok) {
            await outcome.handle.cancel();
            expect(invoke).toHaveBeenLastCalledWith("engine_batch_stop", {
                workerId,
                searchId: oldId,
            });
        }
        searches[0].events.onmessage({ type: "bestmove", move: "7g7f" });
        acknowledgeStop();
        await stopping;

        const bestmove = { type: "bestmove", move: "3c3d" } as const;
        current.events.onmessage(bestmove);
        expect(listener.mock.calls).toEqual([[beforeStopAck], [bestmove]]);
        await study.dispose();
    },
);

it("keeps native analysis events and pause handles scoped to each run", async () => {
    let nextId = 0;
    invoke.mockImplementation(async (command) => {
        if (command === "engine_thread_info") return { activeThreads: 1, hardwareConcurrency: 4 };
        if (command === "engine_batch_analysis_start") return ++nextId;
    });
    const worker = createTauriBatchEngineClient();
    await worker.init();
    const analysis = worker.analysis;
    if (!analysis) throw new Error("Missing native analysis");
    expect(analysis.available()).toBe(true);
    const info = vi.fn();
    const first = await analysis.start("root", { type: "time", milliseconds: 25 }, info);
    const channel = invoke.mock.lastCall?.[1].events;
    channel.onmessage({ type: "info", value: { type: "info", depth: 4, scoreCp: null } });
    expect(info).toHaveBeenCalledExactlyOnceWith({ type: "info", depth: 4 });
    channel.onmessage({
        type: "finished",
        value: { sessionId: "root", runId: 1, totalNodes: 256 },
    });
    const second = await analysis.resume("root", { type: "nodes", nodes: 512 }, info);
    expect(second.runId).toBe(2);
    channel.onmessage({ type: "info", value: { type: "info", depth: 81 } });
    expect(info).toHaveBeenCalledTimes(1);
    expect((await first.pause()).totalNodes).toBe(256);
    expect(invoke.mock.lastCall).toEqual([
        "engine_batch_analysis_pause",
        {
            workerId: expect.any(String),
            sessionId: "root",
            runId: 1,
        },
    ]);
    await analysis.release();
});

it("tells a lost analysis session from its code, whatever the native text says", async () => {
    const lost = { code: "analysisSessionUnavailable", message: "Renamed upstream reason" };
    invoke.mockImplementation(async (command) => {
        if (command === "engine_thread_info") return { activeThreads: 1, hardwareConcurrency: 4 };
        if (command === "engine_batch_analysis_start") throw lost;
    });
    const worker = createTauriBatchEngineClient();
    await worker.init();
    const analysis = worker.analysis;
    if (!analysis) throw new Error("Missing native analysis");
    await expect(
        analysis.resume("root", { type: "nodes", nodes: 512 }, vi.fn()),
    ).rejects.toMatchObject({ name: "InvalidStateError" });
    // 新しく読み始めるときは、再開の失敗ではないので元のエラーを返す。
    await expect(
        analysis.start("root", { type: "nodes", nodes: 512 }, vi.fn()),
    ).rejects.toMatchObject({ name: "EngineCommandError", message: lost.message });
    invoke.mockImplementation(async (command) => {
        if (command === "engine_batch_analysis_start") throw "EvaluationChanged";
    });
    await expect(analysis.resume("root", { type: "nodes", nodes: 512 }, vi.fn())).rejects.toBe(
        "EvaluationChanged",
    );
});

it("turns coded search failures into errors that keep their code and text", async () => {
    invoke.mockImplementation(async (command) => {
        if (command === "engine_batch_search") {
            throw { code: "evaluatorInUse", message: "busy" };
        }
    });
    const client = createTauriBatchEngineClient();
    await expect(client.search({ limits: { maxDepth: 2 } })).rejects.toMatchObject({
        code: "evaluatorInUse",
        message: "busy",
    });
});
