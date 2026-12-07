import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createUsiEngineClient } from "./usi-engine-client";

const { invokeMock, listenMock } = vi.hoisted(() => ({
    invokeMock: vi.fn(),
    listenMock: vi.fn(),
}));

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("@tauri-apps/api/event", () => ({ listen: listenMock }));

describe("createUsiEngineClient", () => {
    let unlistenMock: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        unlistenMock = vi.fn();
        listenMock.mockResolvedValue(unlistenMock);
        let session = 0;
        invokeMock.mockImplementation(async (command: string) => {
            if (command === "usi_engine_start") {
                session += 1;
                return `session-${session}`;
            }
            return undefined;
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.clearAllMocks();
    });

    it("玉の無い側がある局面では go を送らずに断り、玉のある局面に戻せば探索できる", async () => {
        const client = createUsiEngineClient({ registrationId: "reg-1" });
        await client.init();
        await client.loadPosition("4k4/9/4P4/9/9/9/9/9/9 b G 1", []);
        await expect(client.search({})).rejects.toThrow("without both kings");
        expect(invokeMock).not.toHaveBeenCalledWith("usi_engine_go", expect.anything());

        await client.loadPosition("4k4/9/4P4/9/9/9/9/9/4K4 b G 1", []);
        await client.search({});
        expect(invokeMock).toHaveBeenCalledWith("usi_engine_go", expect.anything());
    });

    it("初回 init では quit を呼ばない", async () => {
        const client = createUsiEngineClient({ registrationId: "reg-1" });
        await client.init();

        expect(invokeMock).toHaveBeenCalledWith("usi_engine_start", {
            registrationId: "reg-1",
        });
        expect(invokeMock).not.toHaveBeenCalledWith("usi_engine_quit", expect.anything());
    });

    it("外部 USI の探索中の指し手と通し番号を購読者へ渡す", async () => {
        const client = createUsiEngineClient({ registrationId: "reg-1" });
        await client.init();
        await client.search({});
        const listener = vi.fn();
        client.subscribe(listener);

        expect(listenMock).toHaveBeenCalledWith("engine://usi/session-1", expect.any(Function));
        const receive = listenMock.mock.calls[0]?.[1];
        receive({ payload: { type: "info", depth: null, currMove: "7g7f", currMoveNumber: 3 } });

        expect(listener).toHaveBeenCalledExactlyOnceWith({
            type: "info",
            currMove: "7g7f",
            currMoveNumber: 3,
        });
        await client.dispose();
    });

    it("通常の自動スレッド値は保存設定を上書きせず、一括解析の指定だけ起動時に渡す", async () => {
        const client = createUsiEngineClient({ registrationId: "reg-1" });
        await client.init({ threads: 4 });
        expect(invokeMock).toHaveBeenLastCalledWith("usi_engine_start", {
            registrationId: "reg-1",
        });
        await client.init({ threads: 1, usiThreads: 1 });
        expect(invokeMock).toHaveBeenLastCalledWith("usi_engine_start", {
            registrationId: "reg-1",
            threads: 1,
        });
        expect(invokeMock.mock.calls.some(([command]) => command === "usi_engine_setoption")).toBe(
            false,
        );
        await client.dispose();
    });

    it("再 init は旧セッションを quit してから新セッションを張る", async () => {
        const client = createUsiEngineClient({ registrationId: "reg-1" });
        await client.init();
        await client.init();

        expect(invokeMock).toHaveBeenCalledWith("usi_engine_quit", {
            sessionId: "session-1",
        });
        expect(unlistenMock).toHaveBeenCalledTimes(1);

        // quit → 2 回目の start の順で実行される
        const quitOrder = invokeMock.mock.invocationCallOrder[
            invokeMock.mock.calls.findIndex(([cmd]) => cmd === "usi_engine_quit")
        ] as number;
        const secondStartIndex = invokeMock.mock.calls.findIndex(
            ([cmd], index) => cmd === "usi_engine_start" && index > 0,
        );
        expect(quitOrder).toBeLessThan(
            invokeMock.mock.invocationCallOrder[secondStartIndex] as number,
        );

        // 新セッションで動作する
        await client.stop();
        expect(invokeMock).toHaveBeenCalledWith("usi_engine_stop", {
            sessionId: "session-2",
        });
    });

    it("再 init で旧セッションの quit が失敗したら新 start を中止し、後で回収できる", async () => {
        const client = createUsiEngineClient({ registrationId: "reg-1" });
        await client.init();

        invokeMock.mockImplementationOnce(async (command: string) => {
            if (command === "usi_engine_quit") throw new Error("ipc down");
            return undefined;
        });
        await expect(client.init()).rejects.toThrow("ipc down");
        // 新セッションを張っていない (start は初回の 1 回のみ)
        expect(invokeMock.mock.calls.filter(([cmd]) => cmd === "usi_engine_start")).toHaveLength(1);

        // 失敗した quit は 1 回記録済み。dispose が改めて quit することを回数で検証する
        expect(invokeMock.mock.calls.filter(([cmd]) => cmd === "usi_engine_quit")).toHaveLength(1);
        await client.dispose();
        const quitCalls = invokeMock.mock.calls.filter(([cmd]) => cmd === "usi_engine_quit");
        expect(quitCalls).toHaveLength(2);
        expect(quitCalls[1]?.[1]).toEqual({ sessionId: "session-1" });
    });

    it("並行 init は直列化され、片方のセッションがリークしない", async () => {
        const client = createUsiEngineClient({ registrationId: "reg-1" });
        await Promise.all([client.init(), client.init()]);

        // 2 回 start され、先行分 (session-1) は quit 済み
        expect(invokeMock.mock.calls.filter(([cmd]) => cmd === "usi_engine_start")).toHaveLength(2);
        expect(invokeMock).toHaveBeenCalledWith("usi_engine_quit", {
            sessionId: "session-1",
        });

        // quit は 2 回目の start より先に実行される (直列化の検証)
        const quitIndex = invokeMock.mock.calls.findIndex(([cmd]) => cmd === "usi_engine_quit");
        const secondStartIndex = invokeMock.mock.calls.findIndex(
            ([cmd], index) => cmd === "usi_engine_start" && index > 0,
        );
        expect(invokeMock.mock.invocationCallOrder[quitIndex] as number).toBeLessThan(
            invokeMock.mock.invocationCallOrder[secondStartIndex] as number,
        );

        await client.stop();
        expect(invokeMock).toHaveBeenCalledWith("usi_engine_stop", {
            sessionId: "session-2",
        });
    });

    it("購読登録に失敗したら起動済みセッションを quit してから失敗する", async () => {
        listenMock.mockRejectedValueOnce(new Error("listen failed"));
        const client = createUsiEngineClient({ registrationId: "reg-1" });

        await expect(client.init()).rejects.toThrow("listen failed");
        expect(invokeMock).toHaveBeenCalledWith("usi_engine_quit", {
            sessionId: "session-1",
        });
    });

    it("購読失敗後の quit も失敗したら識別子を保持し dispose で回収できる", async () => {
        listenMock.mockRejectedValueOnce(new Error("listen failed"));
        const client = createUsiEngineClient({ registrationId: "reg-1" });
        // listen 失敗に加えて quit も失敗させる (init 実行前なので beforeEach の実装を上書きしてよい)
        invokeMock.mockImplementation(async (command: string) => {
            if (command === "usi_engine_start") return "session-1";
            if (command === "usi_engine_quit") throw new Error("ipc down");
            return undefined;
        });

        await expect(client.init()).rejects.toThrow("listen failed");

        // quit の失敗を解消した後、dispose で回収できる
        invokeMock.mockImplementation(async () => undefined);
        await client.dispose();
        const quitCalls = invokeMock.mock.calls.filter(([cmd]) => cmd === "usi_engine_quit");
        expect(quitCalls[quitCalls.length - 1]?.[1]).toEqual({ sessionId: "session-1" });
        expect(quitCalls).toHaveLength(2);
    });

    it("dispose はセッションを quit し購読を解除する", async () => {
        const client = createUsiEngineClient({ registrationId: "reg-1" });
        await client.init();
        await client.dispose();

        expect(invokeMock).toHaveBeenCalledWith("usi_engine_quit", {
            sessionId: "session-1",
        });
        expect(unlistenMock).toHaveBeenCalledTimes(1);
    });

    it("探索時間を USI go 用パラメーターに変換する", async () => {
        const client = createUsiEngineClient({ registrationId: "reg-1" });
        await client.init();
        await client.search({
            limits: { btimeMs: 12_000, wtimeMs: 6_500, byoyomiMs: 1_000, bincMs: 2_000 },
        });

        expect(invokeMock).toHaveBeenCalledWith("usi_engine_go", {
            sessionId: "session-1",
            params: {
                maxDepth: undefined,
                nodes: undefined,
                btimeMs: 12_000,
                wtimeMs: 6_500,
                byoyomiMs: 1_000,
                bincMs: 2_000,
                wincMs: undefined,
                movetimeMs: undefined,
                infinite: false,
            },
        });
    });

    it("探索を止めると、止めた探索の bestmove が届くまで待ってから戻る", async () => {
        let deliver: (payload: unknown) => void = () => {};
        listenMock.mockImplementation(async (_channel, handler) => {
            deliver = (payload) => handler({ payload });
            return unlistenMock;
        });
        const client = createUsiEngineClient({ registrationId: "reg-1" });
        await client.init();
        const handle = await client.search({ limits: { movetimeMs: 86_400_000 } });
        let stopped = false;
        vi.useFakeTimers();
        const stopping = handle.cancel().then(() => {
            stopped = true;
        });
        setTimeout(() => {
            expect(invokeMock).toHaveBeenCalledWith("usi_engine_stop", { sessionId: "session-1" });
            expect(stopped).toBe(false);
            deliver({ type: "bestmove", move: "7g7f" });
        }, 1);
        await vi.advanceTimersByTimeAsync(1);
        await stopping;
        expect(stopped).toBe(true);
    });

    it("bestmove を返さないエンジンでも、止める操作は待ち続けない", async () => {
        vi.useFakeTimers();
        try {
            const client = createUsiEngineClient({ registrationId: "reg-1" });
            await client.init();
            const handle = await client.search({ limits: { movetimeMs: 86_400_000 } });
            let stopped = false;
            const stopping = handle.cancel().then(() => {
                stopped = true;
            });
            await vi.advanceTimersByTimeAsync(2_900);
            expect(stopped).toBe(false);
            await vi.advanceTimersByTimeAsync(200);
            await stopping;
            expect(stopped).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it("止めた探索の bestmove が待つ間に届かなければ、次の探索の後に届いた分を渡さない", async () => {
        let deliver: (payload: unknown) => void = () => {};
        listenMock.mockImplementation(async (_channel, handler) => {
            deliver = (payload) => handler({ payload });
            return unlistenMock;
        });
        vi.useFakeTimers();
        try {
            const client = createUsiEngineClient({ registrationId: "reg-1" });
            await client.init();
            const events: string[] = [];
            client.subscribe((event) => {
                events.push(event.type === "info" ? `info:${event.depth}` : event.type);
            });
            const first = await client.search({ limits: { movetimeMs: 86_400_000 } });
            const stopping = first.cancel();
            await vi.advanceTimersByTimeAsync(3_100);
            await stopping;
            await client.search({ limits: { movetimeMs: 86_400_000 } });
            // 前の探索の残り（info と bestmove）は捨て、そのあとの次の探索の info から渡す。
            deliver({ type: "info", depth: 30 });
            deliver({ type: "bestmove", move: "7g7f" });
            deliver({ type: "info", depth: 1 });
            expect(events).toEqual(["info:1"]);
        } finally {
            vi.useRealTimers();
        }
    });

    it("読み終えた探索の handle で止めても、後から始めた探索に stop を送らない", async () => {
        let deliver: (payload: unknown) => void = () => {};
        listenMock.mockImplementation(async (_channel, handler) => {
            deliver = (payload) => handler({ payload });
            return unlistenMock;
        });
        const client = createUsiEngineClient({ registrationId: "reg-1" });
        await client.init();
        const first = await client.search({ limits: { movetimeMs: 1_000 } });
        deliver({ type: "bestmove", move: "7g7f" });
        await client.search({ limits: { movetimeMs: 1_000 } });
        await first.cancel();
        expect(invokeMock).not.toHaveBeenCalledWith("usi_engine_stop", expect.anything());
    });

    it("読み終えた探索を止めても待たない", async () => {
        let deliver: (payload: unknown) => void = () => {};
        listenMock.mockImplementation(async (_channel, handler) => {
            deliver = (payload) => handler({ payload });
            return unlistenMock;
        });
        const client = createUsiEngineClient({ registrationId: "reg-1" });
        await client.init();
        const handle = await client.search({ limits: { movetimeMs: 1_000 } });
        deliver({ type: "bestmove", move: "7g7f" });
        vi.useFakeTimers();
        try {
            let stopped = false;
            const stopping = handle.cancel().then(() => {
                stopped = true;
            });
            await vi.advanceTimersByTimeAsync(0);
            await stopping;
            expect(stopped).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });
});
