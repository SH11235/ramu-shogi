import { describe, expect, it, vi } from "vitest";
import fixture from "../fixtures/ipc-events.json";
import { createForegroundBroker } from "./foreground-search";
import { createTauriEngineClient, type TauriIpc } from "./index";

function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((ok, fail) => {
        resolve = ok;
        reject = fail;
    });
    return { promise, resolve, reject };
}

function setup(label = "main") {
    type Receipt = { epoch: string };
    const replies: Array<ReturnType<typeof deferred<Receipt>> & { requestId: string }> = [];
    const listen = vi.fn<TauriIpc["listen"]>();
    const unlisten = vi.fn();
    listen.mockResolvedValue(unlisten);
    const invoke = vi.fn(async (cmd: string, args?: { requestId: string }) => {
        if (cmd !== "engine_search" || !args) return undefined;
        const pending = { ...deferred<Receipt>(), requestId: args.requestId };
        replies.push(pending);
        return pending.promise;
    });
    const ipc = {
        listen: listen as TauriIpc["listen"],
        invoke: invoke as TauriIpc["invoke"],
        webviewLabel: () => label,
    };
    const create = () => createTauriEngineClient({ ipc });
    const dispatch = (
        index: number,
        epoch: string,
        sequence: number,
        event?: unknown,
        type = "event",
    ) => {
        const callback = listen.mock.calls[0]?.[1];
        if (!callback) throw new Error("No foreground broker");
        callback({
            event: fixture.foreground.name,
            id: 1,
            payload: {
                ...fixture.foreground.control,
                requestId: replies[index]?.requestId,
                epoch,
                sequence,
                ...(event ? { type, event } : {}),
            },
        });
    };
    const started = (count: number) => vi.waitFor(() => expect(replies).toHaveLength(count));
    return { create, invoke, listen, unlisten, dispatch, replies, started };
}

const params = { limits: { maxDepth: 1 } };
const bestmove = { type: "bestmove", move: "7g7f" };
const info = { type: "info", depth: 2 };

describe("foreground search ownership", () => {
    it("shares a targeted broker but delivers each client's result only to its owner", async () => {
        const ipc = setup("editor");
        const match = ipc.create();
        const study = ipc.create();
        const matchEvents = vi.fn();
        const studyEvents = vi.fn();
        match.subscribe(matchEvents);
        study.subscribe(studyEvents);
        const first = match.search(params);
        await ipc.started(1);
        const second = study.search(params);
        await ipc.started(2);
        ipc.dispatch(0, "6", 0);
        ipc.dispatch(1, "7", 0);
        ipc.dispatch(0, "6", 1, bestmove);
        ipc.dispatch(1, "7", 1, info);
        ipc.replies[1]?.resolve({ epoch: "7" });
        ipc.replies[0]?.resolve({ epoch: "6" });
        await Promise.all([first, second]);

        expect(matchEvents).toHaveBeenCalledExactlyOnceWith(bestmove);
        expect(studyEvents).toHaveBeenCalledExactlyOnceWith(info);
        expect(ipc.listen).toHaveBeenCalledExactlyOnceWith(
            fixture.foreground.name,
            expect.any(Function),
            {
                target: { kind: "Webview", label: "editor" },
            },
        );
        await match.dispose();
        expect(ipc.unlisten).not.toHaveBeenCalled();
    });

    it("buffers the old terminal and restores it only for a known pre-admission rejection", async () => {
        const ipc = setup();
        const client = ipc.create();
        const events = vi.fn();
        client.subscribe(events);
        const first = client.search(params);
        await ipc.started(1);
        ipc.replies[0]?.resolve({ epoch: "6" });
        await first;
        const denied = client.search(params);
        const result = expect(denied).rejects.toMatchObject({ code: "csaGameRunning" });
        await ipc.started(2);
        ipc.dispatch(0, "6", 1, bestmove);
        expect(events).not.toHaveBeenCalled();
        ipc.replies[1]?.reject({
            phase: "preAdmission",
            error: { code: "csaGameRunning", message: "CSA owns engine" },
        });
        await result;
        expect(events).toHaveBeenCalledExactlyOnceWith(bestmove);
        expect(ipc.invoke).not.toHaveBeenCalledWith("engine_stop");
    });

    it("does not replay a predecessor terminal to the new subscriber after a denial", async () => {
        const ipc = setup();
        const client = ipc.create();
        const oldListener = vi.fn();
        const newer = vi.fn();
        const remove = client.subscribe(oldListener);
        const first = client.search(params);
        await ipc.started(1);
        ipc.replies[0]?.resolve({ epoch: "6" });
        await first;
        remove();
        client.subscribe(newer);
        const second = client.search(params);
        const failure = expect(second).rejects.toBe("denied");
        await ipc.started(2);
        ipc.dispatch(0, "6", 1, bestmove);
        ipc.replies[1]?.reject({ phase: "preAdmission", error: "denied" });
        await failure;
        expect(oldListener).not.toHaveBeenCalled();
        expect(newer).not.toHaveBeenCalled();
    });

    it("uses distinct typed targets and rejects an unrelated WebView request nonce", async () => {
        const main = setup("main");
        const popout = setup("popout");
        const a = main.create();
        const b = popout.create();
        const popoutEvents = vi.fn();
        b.subscribe(popoutEvents);
        const first = a.search(params);
        const second = b.search(params);
        await Promise.all([main.started(1), popout.started(1)]);
        expect(main.listen.mock.calls[0]?.[2]?.target).toEqual({ kind: "Webview", label: "main" });
        expect(popout.listen.mock.calls[0]?.[2]?.target).toEqual({
            kind: "Webview",
            label: "popout",
        });
        popout.listen.mock.calls[0]?.[1]({
            event: fixture.foreground.name,
            id: 1,
            payload: { ...fixture.foreground.control, requestId: main.replies[0]?.requestId },
        });
        main.replies[0]?.resolve({ epoch: "7" });
        popout.replies[0]?.resolve({ epoch: "8" });
        await Promise.all([first, second]);
        popout.dispatch(0, "8", 1, bestmove);
        expect(popoutEvents).toHaveBeenCalledExactlyOnceWith(bestmove);
    });

    it.each(["eval", "position", "spawn"])(
        "drops buffered old terminal after a %s failure post-admission",
        async (reason) => {
            const ipc = setup();
            const client = ipc.create();
            const events = vi.fn();
            client.subscribe(events);
            const first = client.search(params);
            await ipc.started(1);
            ipc.replies[0]?.resolve({ epoch: "6" });
            await first;
            const denied = client.search(params);
            const result = expect(denied).rejects.toBe(reason);
            await ipc.started(2);
            ipc.dispatch(0, "6", 1, bestmove);
            ipc.replies[1]?.reject({ ...fixture.foreground.rejection, error: reason });
            await result;
            ipc.dispatch(1, "7", 0);
            ipc.dispatch(1, "7", 1, info);
            expect(events).not.toHaveBeenCalled();
        },
    );

    it("orders early data, drops duplicate/wrong epoch, and never revives a terminal before response", async () => {
        const ipc = setup();
        const client = ipc.create();
        const events = vi.fn();
        client.subscribe(events);
        const search = client.search(params);
        await ipc.started(1);
        ipc.dispatch(0, "7", 2, bestmove);
        ipc.dispatch(0, "9", 1, info);
        ipc.dispatch(0, "7", 1, info);
        ipc.dispatch(0, "7", 0);
        expect(events.mock.calls).toEqual([[info], [bestmove]]);
        ipc.replies[0]?.resolve({ epoch: "7" });
        await search;
        ipc.dispatch(0, "7", 3, { type: "error", message: "late" });
        expect(events.mock.calls).toEqual([[info], [bestmove]]);
    });

    it.each(["control", "receipt"] as const)(
        "delivers one terminal after %s even if optional frames never arrived",
        async (source) => {
            const ipc = setup();
            const client = ipc.create();
            const events = vi.fn();
            client.subscribe(events);
            const search = client.search(params);
            await ipc.started(1);
            ipc.dispatch(0, "9", 2, { type: "bestmove", move: "3c3d" });
            ipc.dispatch(0, "7", 3, bestmove);
            expect(events).not.toHaveBeenCalled();
            if (source === "control") {
                ipc.dispatch(0, "7", 0);
                expect(events).toHaveBeenCalledExactlyOnceWith(bestmove);
            }
            ipc.replies[0]?.resolve({ epoch: "7" });
            await search;
            ipc.dispatch(0, "7", 1, info);
            ipc.dispatch(0, "7", 3, bestmove);
            expect(events).toHaveBeenCalledExactlyOnceWith(bestmove);
        },
    );

    it("an older transport rejection cannot erase a newer admitted search's terminal", async () => {
        const ipc = setup();
        const client = ipc.create();
        const events = vi.fn();
        client.subscribe(events);
        const old = client.search(params);
        const rejection = expect(old).rejects.toThrow("late response loss");
        await ipc.started(1);
        ipc.dispatch(0, "6", 0);
        const latest = client.search(params);
        await ipc.started(2);
        ipc.dispatch(1, "7", 0);
        ipc.replies[0]?.reject(new Error("late response loss"));
        await rejection;
        ipc.dispatch(1, "7", 2, bestmove);
        ipc.replies[1]?.resolve({ epoch: "7" });
        await latest;
        expect(events).toHaveBeenCalledExactlyOnceWith(bestmove);
        expect(ipc.invoke).not.toHaveBeenCalledWith("engine_stop");
    });

    it("coalesces distinct MultiPV rows and latest counters for original observers only", async () => {
        const ipc = setup();
        const client = ipc.create();
        const original = vi.fn();
        const newListener = vi.fn();
        client.subscribe(original);
        const first = client.search(params);
        await ipc.started(1);
        ipc.replies[0]?.resolve({ epoch: "6" });
        await first;
        client.subscribe(newListener);
        const second = client.search(params);
        const failure = expect(second).rejects.toBe("denied");
        await ipc.started(2);
        const cp = { type: "info", multipv: 1, scoreCp: 45, pv: ["7g7f"] };
        const secondRow = { type: "info", multipv: 2, scoreCp: 12, pv: ["2g2f"] };
        const mate = { type: "info", multipv: 1, scoreMate: 2, pv: ["7g7f"] };
        ipc.dispatch(0, "6", 1, cp);
        ipc.dispatch(0, "6", 2, secondRow);
        ipc.dispatch(0, "6", 3, { type: "info", nodes: 100 });
        ipc.dispatch(0, "6", 4, mate);
        ipc.dispatch(0, "6", 5, { type: "info", nodes: 500, nps: 250 });
        ipc.dispatch(0, "6", 6, bestmove);
        expect(original).not.toHaveBeenCalled();
        ipc.replies[1]?.reject({ phase: "preAdmission", error: "denied" });
        await failure;
        expect(original.mock.calls).toEqual([
            [secondRow],
            [mate],
            [{ type: "info", nodes: 500, nps: 250 }],
            [bestmove],
        ]);
        expect(newListener).not.toHaveBeenCalled();
    });

    it("streams live PVs and counters before terminal when startup never arrived", async () => {
        const ipc = setup();
        const client = ipc.create();
        const events = vi.fn();
        client.subscribe(events);
        const search = client.search(params);
        await ipc.started(1);
        ipc.replies[0]?.resolve({ epoch: "7" });
        await search;
        const firstRow = { type: "info", multipv: 1, scoreCp: 30, pv: ["7g7f"], nodes: 300 };
        const secondRow = { type: "info", multipv: 2, scoreCp: 12, pv: ["2g2f"] };
        const counters = { type: "info", nodes: 500, nps: 250 };
        ipc.dispatch(0, "7", 5, firstRow);
        ipc.dispatch(0, "7", 6, counters);
        ipc.dispatch(0, "7", 4, { ...firstRow, scoreCp: 2, nodes: 200 });
        ipc.dispatch(0, "7", 3, { ...secondRow, nodes: 100, nps: 10 });
        ipc.dispatch(0, "7", 2, { type: "info", nodes: 50, nps: 5 });
        ipc.dispatch(
            0,
            "7",
            1,
            { type: "info", depth: 0, nodes: 0 },
            fixture.foreground.startupTag,
        );
        expect(events.mock.calls).toEqual([[firstRow], [counters], [secondRow]]);
        ipc.dispatch(0, "7", 8, bestmove);
        expect(events.mock.calls).toEqual([[firstRow], [counters], [secondRow], [bestmove]]);
    });

    it("does not duplicate startup and does not regress one row with older packets", async () => {
        const ipc = setup();
        const client = ipc.create();
        const events = vi.fn();
        client.subscribe(events);
        const search = client.search(params);
        await ipc.started(1);
        const startup = { type: "info", depth: 0, nodes: 0 };
        const first = { type: "info", multipv: 1, scoreCp: 30, pv: ["7g7f"] };
        const second = { type: "info", multipv: 2, scoreCp: 12, pv: ["2g2f"] };
        ipc.dispatch(0, "7", 1, startup, fixture.foreground.startupTag);
        ipc.dispatch(0, "7", 0);
        ipc.dispatch(0, "7", 1, startup, fixture.foreground.startupTag);
        ipc.dispatch(0, "7", 5, second);
        ipc.dispatch(0, "7", 3, first);
        ipc.dispatch(0, "7", 2, { ...first, scoreCp: 0 });
        ipc.dispatch(0, "7", 4, { ...second, scoreCp: -90 });
        expect(events.mock.calls).toEqual([[startup], [second], [first]]);
        ipc.replies[0]?.resolve({ epoch: "7" });
        await search;
    });

    it("keeps newer same-client result and ignores older frames even when RPCs settle in reverse order", async () => {
        const ipc = setup();
        const client = ipc.create();
        const events = vi.fn();
        client.subscribe(events);
        const old = client.search(params);
        await ipc.started(1);
        const next = client.search(params);
        await ipc.started(2);
        ipc.dispatch(1, "8", 1, info);
        ipc.replies[1]?.resolve({ epoch: "8" });
        await next;
        ipc.dispatch(0, "7", 0);
        ipc.dispatch(0, "7", 1, bestmove);
        ipc.replies[0]?.resolve({ epoch: "7" });
        await old;
        expect(events).toHaveBeenCalledExactlyOnceWith(info);
    });

    it.each(["reset", "dispose"] as const)(
        "drops late frames and old responses after %s, without releasing the renderer broker",
        async (mode) => {
            const ipc = setup();
            const client = ipc.create();
            const events = vi.fn();
            client.subscribe(events);
            const search = client.search(params);
            const result = expect(search).rejects.toMatchObject({ name: "AbortError" });
            await ipc.started(1);
            await client[mode]?.();
            ipc.dispatch(0, "7", 0);
            ipc.dispatch(0, "7", 1, bestmove);
            ipc.replies[0]?.resolve({ epoch: "7" });
            await result;
            expect(events).not.toHaveBeenCalled();
            expect(ipc.unlisten).not.toHaveBeenCalled();
        },
    );

    it("invalidates this client's ambiguous IPC instead of stopping the engine or substituting a mock", async () => {
        const ipc = setup();
        const client = ipc.create();
        const events = vi.fn();
        client.subscribe(events);
        const first = client.search(params);
        const result = expect(first).rejects.toThrow("broken transport");
        await ipc.started(1);
        ipc.replies[0]?.reject(new Error("broken transport"));
        await result;
        ipc.dispatch(0, "7", 0);
        ipc.dispatch(0, "7", 1, bestmove);
        expect(events).not.toHaveBeenCalled();
        expect(ipc.invoke).not.toHaveBeenCalledWith("engine_stop");
        const next = client.search(params);
        await ipc.started(2);
        ipc.replies[1]?.resolve({ epoch: "8" });
        await next;
    });

    it("caches a failed registration once for both clients and never invokes search", async () => {
        const ipc = setup();
        ipc.listen.mockRejectedValue(new Error("listen failed"));
        for (const client of [ipc.create(), ipc.create(), ipc.create()]) {
            await expect(client.search(params)).rejects.toThrow("listen failed");
        }
        expect(ipc.listen).toHaveBeenCalledTimes(1);
        expect(ipc.invoke).not.toHaveBeenCalled();
    });

    it("releases late broker acquisition once at renderer teardown", async () => {
        const ipc = setup("popout");
        const late = deferred<() => void>();
        ipc.listen.mockReturnValue(late.promise);
        const broker = createForegroundBroker(ipc.listen as TauriIpc["listen"], () => "popout");
        const ready = broker.ready();
        await vi.waitFor(() => expect(ipc.listen).toHaveBeenCalledTimes(1));
        broker.dispose();
        broker.dispose();
        late.resolve(ipc.unlisten);
        await ready;
        await vi.waitFor(() => expect(ipc.unlisten).toHaveBeenCalledTimes(1));
        await expect(broker.ready()).rejects.toThrow("disposed");
    });
});
