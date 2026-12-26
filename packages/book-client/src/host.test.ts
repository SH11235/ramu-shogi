import { describe, expect, it } from "vitest";
import { createHost, type HostOptions, type WorkerLike } from "./host";
import type { Message, Reply } from "./protocol";
import type { AheadMove } from "./types";

type Body = Reply extends infer R ? (R extends Reply ? Omit<R, "id"> : never) : never;

function setup(options: Omit<HostOptions, "createWorker"> = {}) {
    const workers: {
        worker: WorkerLike;
        messages: Message[];
        terminated: boolean;
        reply(id: number, body: Body): void;
        die(): void;
    }[] = [];
    const host = createHost({
        ...options,
        createWorker() {
            const messages: Message[] = [];
            const worker: WorkerLike = {
                onmessage: null,
                onerror: null,
                onmessageerror: null,
                postMessage: (message: Message) => void messages.push(message),
                terminate: () => {
                    entry.terminated = true;
                },
            };
            const entry = {
                worker,
                messages,
                terminated: false,
                reply(id: number, body: Body) {
                    const data = { id, ...body };
                    worker.onmessage?.call(worker as Worker, { data } as MessageEvent);
                },
                die: () => worker.onerror?.call(worker as Worker, {} as ErrorEvent),
            };
            workers.push(entry);
            return worker;
        },
    });
    const at = (i: number) => {
        const found = workers[i];
        if (!found) throw new Error(`No worker ${i}`);
        return found;
    };
    const idOf = (i: number, kind: string) => {
        const found = [...at(i).messages].reverse().find((message) => message.kind === kind);
        if (!found) throw new Error(`No ${kind}`);
        return found.id;
    };
    return { host, workers, at, idOf };
}

const crashed: Body = { type: "error", failure: { code: "crashed" } };
const position = (sfen: string) => ["position", { sfen }] as const;
const move = (usi: string): AheadMove => ({ usi, count: 0, replies: [], end: "stop" });
const aheadRequest = {
    sfen: "s",
    moves: ["7g7f", "2g2f"],
    line: { start: "s", startPly: 0, moves: [] },
    ply: 0,
};

describe("Worker の起動と要求", () => {
    it("要求が来るまで起こさず、setup を先に送る", async () => {
        const { host, workers, at, idOf } = setup({
            setup: () => [["values", { values: "v" }]],
        });
        expect(workers).toHaveLength(0);
        const result = host.request("propagated", null);
        expect(at(0).messages.map(({ kind }) => kind)).toEqual(["values", "propagated"]);
        at(0).reply(idOf(0, "propagated"), { type: "done", output: { propagated: true } });
        await expect(result).resolves.toEqual({ propagated: true });
    });

    it("中止済みの要求は送らず、途中の中止は Worker に伝える", async () => {
        const { host, workers, at } = setup();
        await expect(
            host.request(...position("a"), { signal: AbortSignal.abort() }),
        ).rejects.toMatchObject({ name: "AbortError" });
        expect(workers).toHaveLength(0);

        const controller = new AbortController();
        const result = host.request(...position("a"), { signal: controller.signal });
        controller.abort();
        await expect(result).rejects.toMatchObject({ name: "AbortError" });
        expect(at(0).messages.map(({ kind }) => kind)).toEqual(["position", "cancel"]);
        expect(at(0).terminated).toBe(false);
    });

    it("落ちたら 1 度だけ起こし直し、渡し終えた分は渡し直さない", async () => {
        const { host, at, idOf } = setup();
        const moves: string[] = [];
        const result = host.request("ahead", aheadRequest, {
            onItem: ({ usi }) => moves.push(usi),
        });
        const first = idOf(0, "ahead");
        at(0).reply(first, { type: "item", item: move("7g7f") });
        at(0).die();
        expect(at(0).terminated).toBe(true);
        const second = idOf(1, "ahead");
        at(1).reply(second, { type: "item", item: move("7g7f") });
        at(1).reply(second, { type: "item", item: move("2g2f") });
        at(1).reply(second, { type: "done", output: null });
        await result;
        expect(moves).toEqual(["7g7f", "2g2f"]);

        const again = host.request(...position("a"));
        at(1).die();
        at(2).die();
        await expect(again).rejects.toMatchObject({ code: "crashed" });
    });

    it("落とした要求だけをあきらめ、一緒に送っていたほかの要求は続ける", async () => {
        const { host, at, idOf } = setup();
        const poison = host.request("parents", { sfen: "poison" });
        const other = host.request(...position("other"));
        at(0).reply(idOf(0, "parents"), crashed);
        at(1).reply(idOf(1, "parents"), crashed);
        await expect(poison).rejects.toMatchObject({ code: "crashed" });
        at(2).reply(idOf(2, "position"), { type: "done", output: "found" });
        await expect(other).resolves.toBe("found");
        expect(at(2).messages.map(({ kind }) => kind)).toEqual(["position"]);
    });

    it("起こしたときに開けなければ、待っている要求が同じ理由で失敗する", async () => {
        const { host, at, idOf } = setup({
            setup: () => [["open", { file: new File([], "a.db"), index: null, cacheBytes: 0 }]],
        });
        const result = host.request("info", null);
        at(0).reply(idOf(0, "open"), { type: "error", failure: { code: "gone" } });
        await expect(result).rejects.toMatchObject({ code: "gone" });
        expect(at(0).terminated).toBe(true);
    });

    it("serial では 1 つずつ送り、中止すると Worker を替えて次へ進む", async () => {
        const { host, at, idOf } = setup({ serial: true });
        const controller = new AbortController();
        const first = host.request("estimate", null, { signal: controller.signal });
        const second = host.request("propagated", null);
        expect(at(0).messages).toHaveLength(1);
        controller.abort();
        await expect(first).rejects.toMatchObject({ name: "AbortError" });
        expect(at(0).terminated).toBe(true);
        at(1).reply(idOf(1, "propagated"), { type: "done", output: { propagated: false } });
        await expect(second).resolves.toEqual({ propagated: false });
    });

    it("要求を待っている間は休まず、休んだ後の要求で起き直す", async () => {
        const { host, workers, at, idOf } = setup();
        const first = host.request("propagated", null);
        host.rest();
        expect(at(0).terminated).toBe(false);
        at(0).reply(idOf(0, "propagated"), { type: "done", output: { propagated: true } });
        await first;
        host.rest();
        expect(at(0).terminated).toBe(true);
        host.update("values", { values: "v" });
        expect(workers).toHaveLength(1);
        void host.request("propagated", null).catch(() => undefined);
        expect(workers).toHaveLength(2);
        host.close();
    });

    it("要求が全部片付くのを待てる", async () => {
        const { host, at, idOf } = setup();
        await host.idle();
        const controller = new AbortController();
        const first = host.request(...position("a"), { signal: controller.signal });
        const second = host.request("propagated", null);
        let idle = false;
        const waiting = host.idle().then(() => {
            idle = true;
        });
        controller.abort();
        await expect(first).rejects.toMatchObject({ name: "AbortError" });
        expect(idle).toBe(false);
        at(0).reply(idOf(0, "propagated"), { type: "done", output: { propagated: true } });
        await second;
        await waiting;
        expect(idle).toBe(true);
    });
});
