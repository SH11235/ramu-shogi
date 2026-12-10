import type { EngineEvent } from "@shogi/engine-client";
import { expect, it, vi } from "vitest";
import { createTauriBatchEngineClient, getNativeBatchParallelism } from "./index";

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
