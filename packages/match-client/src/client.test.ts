import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createRoomClient } from "./client";
import type { ServerMessage } from "./types";

// ─── Mock WebSocket ───────────────────────────────────────────────────────────

class MockWebSocket {
    static OPEN = 1;
    static CLOSED = 3;

    readyState: number = MockWebSocket.OPEN;
    url: string;
    sentMessages: string[] = [];

    private listeners: Record<string, ((...args: unknown[]) => void)[]> = {};

    constructor(url: string) {
        this.url = url;
    }

    addEventListener(event: string, handler: (...args: unknown[]) => void): void {
        if (!this.listeners[event]) this.listeners[event] = [];
        this.listeners[event].push(handler);
    }

    removeEventListener(event: string, handler: (...args: unknown[]) => void): void {
        if (this.listeners[event]) {
            this.listeners[event] = this.listeners[event].filter((h) => h !== handler);
        }
    }

    send(data: string): void {
        this.sentMessages.push(data);
    }

    close(): void {
        this.readyState = MockWebSocket.CLOSED;
        this.emit("close");
    }

    emit(event: string, ...args: unknown[]): void {
        for (const handler of this.listeners[event] ?? []) {
            handler(...args);
        }
    }

    emitOpen(): void {
        this.readyState = MockWebSocket.OPEN;
        this.emit("open");
    }

    emitMessage(data: unknown): void {
        this.emit("message", { data: JSON.stringify(data) });
    }
}

// ─── テストヘルパー ────────────────────────────────────────────────────────────

function createMockWsFactory(): {
    factory: (url: string) => MockWebSocket;
    instances: MockWebSocket[];
} {
    const instances: MockWebSocket[] = [];
    const factory = (url: string): MockWebSocket => {
        const ws = new MockWebSocket(url);
        instances.push(ws);
        return ws;
    };
    return { factory, instances };
}

// ─── テスト ───────────────────────────────────────────────────────────────────

describe("createRoomClient", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        // sessionStorage をリセット
        try {
            sessionStorage.clear();
        } catch {
            // node 環境では sessionStorage が存在しない
        }
    });

    afterEach(() => {
        vi.restoreAllMocks();
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it("初期状態は 'connecting'", () => {
        const { factory, instances } = createMockWsFactory();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws" },
            factory as unknown as (url: string) => WebSocket,
        );
        expect(client.getStatus()).toBe("connecting");
        expect(instances).toHaveLength(1);
        client.disconnect();
    });

    it("open イベントで 'connected' になる", () => {
        const { factory, instances } = createMockWsFactory();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws" },
            factory as unknown as (url: string) => WebSocket,
        );
        instances[0].emitOpen();
        expect(client.getStatus()).toBe("connected");
        client.disconnect();
    });

    it("初回 open 時に onOpen を呼ぶ", () => {
        const { factory, instances } = createMockWsFactory();
        const onOpen = vi.fn();
        const client = createRoomClient(
            {
                wsUrl: "ws://localhost/api/rooms/room1/ws",
                onOpen,
            },
            factory as unknown as (url: string) => WebSocket,
        );

        instances[0].emitOpen();

        expect(onOpen).toHaveBeenCalledWith({ reconnect: false });
        client.disconnect();
    });

    it("再接続でも resumeToken が無ければ onOpen を reconnect=false (新規接続扱い) で呼ぶ", () => {
        // onOpen の `reconnect` は「resume に成功したか」を表す。resumeToken を保存して
        // いない (joined 未受信) 再接続は新規接続として扱われ reconnect=false になる。
        const { factory, instances } = createMockWsFactory();
        const onOpen = vi.fn();
        const client = createRoomClient(
            {
                wsUrl: "ws://localhost/api/rooms/room1/ws",
                autoReconnect: true,
                onOpen,
            },
            factory as unknown as (url: string) => WebSocket,
        );

        instances[0].emitOpen();
        instances[0].close();
        vi.advanceTimersByTime(1000);
        instances[1].emitOpen();

        expect(onOpen).toHaveBeenNthCalledWith(1, { reconnect: false });
        expect(onOpen).toHaveBeenNthCalledWith(2, { reconnect: false });
        client.disconnect();
    });

    it("send は clientMsgId を自動インクリメントして送信する", () => {
        const { factory, instances } = createMockWsFactory();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws" },
            factory as unknown as (url: string) => WebSocket,
        );
        instances[0].emitOpen();

        client.join({ seat: "b", name: "Alice" });
        client.join({ seat: "w", name: "Bob" });

        const msg1 = JSON.parse(instances[0].sentMessages[0]);
        const msg2 = JSON.parse(instances[0].sentMessages[1]);
        expect(msg1.clientMsgId).toBe(1);
        expect(msg2.clientMsgId).toBe(2);
        client.disconnect();
    });

    it("subscribe でメッセージを受信し、unsubscribe で解除できる", () => {
        const { factory, instances } = createMockWsFactory();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws" },
            factory as unknown as (url: string) => WebSocket,
        );
        instances[0].emitOpen();

        const received: ServerMessage[] = [];
        const unsubscribe = client.subscribe((msg) => received.push(msg));

        const testMsg: ServerMessage = {
            v: 1,
            t: "pong",
            payload: { ts: 1000, serverTs: 1001 },
        };
        instances[0].emitMessage(testMsg);
        expect(received).toHaveLength(1);
        expect(received[0]).toEqual(testMsg);

        unsubscribe();
        instances[0].emitMessage(testMsg);
        expect(received).toHaveLength(1); // 解除後は届かない

        client.disconnect();
    });

    it("未知のエラーコードを UNKNOWN にして購読者へ通知する", () => {
        const { factory, instances } = createMockWsFactory();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws" },
            factory as unknown as (url: string) => WebSocket,
        );
        const handler = vi.fn();
        client.subscribe(handler);

        instances[0].emitMessage({
            v: 1,
            t: "error",
            payload: {
                code: "FUTURE_CODE",
                message: "参加できません",
                clientMsgId: 3,
                extra: true,
            },
        });

        expect(handler).toHaveBeenCalledExactlyOnceWith({
            v: 1,
            t: "error",
            payload: { code: "UNKNOWN", message: "参加できません", clientMsgId: 3, extra: true },
        });
        client.disconnect();
    });

    it("不正なメッセージを破棄し、同じクライアントでは一度だけ警告する", () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const { factory, instances } = createMockWsFactory();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws" },
            factory as unknown as (url: string) => WebSocket,
        );
        const socket = instances[0];
        socket.emitOpen();
        socket.emitMessage({ v: 1, t: "snapshot", payload: { eventId: 1 } });

        const handler = vi.fn();
        client.subscribe(handler);
        socket.emitMessage({
            v: 1,
            t: "event",
            payload: { kind: "settings_updated", eventId: 2, serverTs: 100 },
        });
        socket.emit("message", { data: "{" });
        expect(handler).not.toHaveBeenCalled();
        expect(warn).toHaveBeenCalledTimes(1);

        const pong = { v: 1, t: "pong", payload: { ts: 100, serverTs: 120 } };
        socket.emitMessage(pong);
        expect(handler).toHaveBeenCalledExactlyOnceWith(pong);
        client.disconnect();
    });

    it("close 後に自動再接続をスケジュールする", () => {
        const { factory, instances } = createMockWsFactory();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws", autoReconnect: true },
            factory as unknown as (url: string) => WebSocket,
        );
        instances[0].emitOpen();
        instances[0].close();

        expect(client.getStatus()).toBe("reconnecting");
        expect(instances).toHaveLength(1); // まだ再接続していない

        vi.advanceTimersByTime(1000); // 最初のバックオフ 1s
        expect(instances).toHaveLength(2); // 再接続した

        client.disconnect();
    });

    it("接続状態が変わるたびに subscribeStatus の購読者へ通知し、再接続を諦めると disconnected を通知する", () => {
        const { factory, instances } = createMockWsFactory();
        const statuses: string[] = [];
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws" },
            factory as unknown as (url: string) => WebSocket,
        );
        client.subscribeStatus((status) => statuses.push(status));
        instances[0].emitOpen();
        instances[0].close();
        vi.advanceTimersByTime(1000);
        instances[1].emitOpen();
        expect(statuses).toEqual(["connected", "reconnecting", "connected"]);

        statuses.length = 0;
        instances[1].close();
        for (const delayMs of [1000, 2000, 4000, 8000, 16000]) {
            vi.advanceTimersByTime(delayMs);
            instances.at(-1)?.close();
        }
        expect(statuses).toEqual(["reconnecting", "disconnected"]);
        expect(client.getStatus()).toBe("disconnected");
        expect(instances).toHaveLength(7);
    });

    it("再接続して resume するとき、connected の通知は resume を送った後に届く", () => {
        const stored = new Map([["ramu_resume_token_room1", "token-1"]]);
        vi.stubGlobal("localStorage", { getItem: (key: string) => stored.get(key) ?? null });
        const { factory, instances } = createMockWsFactory();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws" },
            factory as unknown as (url: string) => WebSocket,
        );
        instances[0].emitOpen();
        instances[0].close();
        vi.advanceTimersByTime(1000);
        const sentWhenConnected: string[] = [];
        client.subscribeStatus((status) => {
            if (status === "connected") {
                sentWhenConnected.push(...instances[1].sentMessages.map((m) => JSON.parse(m).t));
            }
        });
        instances[1].emitOpen();

        expect(sentWhenConnected).toEqual(["resume"]);
        client.disconnect();
    });

    it("再接続の resume は、受け取ったイベントの番号によらず snapshot が返る lastEventId 0 で送る", () => {
        const stored = new Map([["ramu_resume_token_room1", "token-1"]]);
        vi.stubGlobal("localStorage", { getItem: (key: string) => stored.get(key) ?? null });
        const { factory, instances } = createMockWsFactory();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws" },
            factory as unknown as (url: string) => WebSocket,
        );
        instances[0].emitOpen();
        instances[0].emitMessage({
            v: 1,
            t: "event",
            payload: { kind: "player_online", eventId: 7, seat: "w", serverTs: 0 },
        });
        instances[0].close();
        vi.advanceTimersByTime(1000);
        instances[1].emitOpen();

        expect(instances[1].sentMessages.map((m) => JSON.parse(m))).toEqual([
            {
                v: 1,
                t: "resume",
                clientMsgId: expect.any(Number),
                payload: { resumeToken: "token-1", lastEventId: 0 },
            },
        ]);
        client.disconnect();
    });

    it("getResumeToken が null を返したら、保存済みのトークンがあっても resume せず新しい接続として知らせる", () => {
        const stored = new Map([["ramu_resume_token_room1", "token-1"]]);
        vi.stubGlobal("localStorage", { getItem: (key: string) => stored.get(key) ?? null });
        const { factory, instances } = createMockWsFactory();
        const onOpen = vi.fn();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws", onOpen, getResumeToken: () => null },
            factory as unknown as (url: string) => WebSocket,
        );
        instances[0].emitOpen();
        instances[0].close();
        vi.advanceTimersByTime(1000);
        instances[1].emitOpen();

        expect(instances[1].sentMessages).toEqual([]);
        expect(onOpen).toHaveBeenLastCalledWith({ reconnect: false });
        client.disconnect();
    });

    it("isIdle の間は定期の ping を送らず、wake で送る", () => {
        const { factory, instances } = createMockWsFactory();
        let idle = false;
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws", isIdle: () => idle },
            factory as unknown as (url: string) => WebSocket,
        );
        instances[0].emitOpen();
        idle = true;
        vi.advanceTimersByTime(90_000);
        expect(instances[0].sentMessages).toEqual([]);

        idle = false;
        client.wake();
        expect(instances[0].sentMessages.map((m) => JSON.parse(m).t)).toEqual(["ping"]);
        vi.advanceTimersByTime(30_000);
        expect(instances[0].sentMessages).toHaveLength(2);
        client.disconnect();
    });

    it("isIdle の間に切れたらつなぎ直さず、wake で 1 度だけつなぎ直す", () => {
        const { factory, instances } = createMockWsFactory();
        let idle = false;
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws", isIdle: () => idle },
            factory as unknown as (url: string) => WebSocket,
        );
        instances[0].emitOpen();
        idle = true;
        instances[0].close();
        vi.advanceTimersByTime(60_000);
        expect(instances).toHaveLength(1);

        idle = false;
        client.wake();
        client.wake();
        expect(instances).toHaveLength(2);
        client.disconnect();
    });

    it("isIdle の間は初めの接続を作らず、wake でつなぐ", () => {
        const { factory, instances } = createMockWsFactory();
        let idle = true;
        const onOpen = vi.fn();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws", isIdle: () => idle, onOpen },
            factory as unknown as (url: string) => WebSocket,
        );
        vi.advanceTimersByTime(60_000);
        expect(instances).toHaveLength(0);

        idle = false;
        client.wake();
        instances[0].emitOpen();
        expect(instances).toHaveLength(1);
        expect(onOpen).toHaveBeenCalledExactlyOnceWith({ reconnect: false });
        client.disconnect();
    });

    it("つなぐ途中で isIdle になったら、開いても何も送らずに閉じ、wake でつなぎ直す", () => {
        const { factory, instances } = createMockWsFactory();
        let idle = false;
        const onOpen = vi.fn(({ reconnect }: { reconnect: boolean }) => {
            if (!reconnect) client.resume({ resumeToken: "token-1", lastEventId: 0 });
        });
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws", isIdle: () => idle, onOpen },
            factory as unknown as (url: string) => WebSocket,
        );
        idle = true;
        instances[0].emitOpen();
        vi.advanceTimersByTime(60_000);
        expect(instances).toHaveLength(1);
        expect(instances[0].readyState).toBe(MockWebSocket.CLOSED);
        expect(instances[0].sentMessages).toEqual([]);
        expect(onOpen).not.toHaveBeenCalled();

        idle = false;
        client.wake();
        instances[1].emitOpen();
        expect(instances[1].sentMessages.map((m) => JSON.parse(m).t)).toEqual(["resume"]);
        client.disconnect();
    });

    it("再接続の途中で isIdle になったら席へ戻らず、wake の後に戻る", () => {
        vi.stubGlobal("localStorage", {
            getItem: (key: string) => (key === "ramu_resume_token_room1" ? "token-1" : null),
        });
        const { factory, instances } = createMockWsFactory();
        let idle = false;
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws", isIdle: () => idle },
            factory as unknown as (url: string) => WebSocket,
        );
        instances[0].emitOpen();
        instances[0].close();
        vi.advanceTimersByTime(1_000);
        idle = true;
        instances[1].emitOpen();
        vi.advanceTimersByTime(60_000);
        expect(instances).toHaveLength(2);
        expect(instances[1].sentMessages).toEqual([]);

        idle = false;
        client.wake();
        instances[2].emitOpen();
        expect(instances[2].sentMessages.map((m) => JSON.parse(m).t)).toEqual(["resume"]);
        client.disconnect();
    });

    it("同じ時刻に続けて送った ping も、返した時刻で見分けられる", () => {
        const { factory, instances } = createMockWsFactory();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws" },
            factory as unknown as (url: string) => WebSocket,
        );
        instances[0].emitOpen();
        const returned = [client.ping(), client.ping()];
        expect(new Set(returned).size).toBe(2);
        expect(instances[0].sentMessages.map((m) => JSON.parse(m).payload.ts)).toEqual(returned);
        client.disconnect();
        expect(client.ping()).toBeNull();
    });

    it("解析の使用は、拒まれたときの error と照合できる番号を返す", () => {
        const { factory, instances } = createMockWsFactory();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws" },
            factory as unknown as (url: string) => WebSocket,
        );
        instances[0].emitOpen();
        client.ping();
        const id = client.consumeAnalysis({ eventId: 3, ply: 2 });
        expect(id).toBe(JSON.parse(instances[0].sentMessages[1]).clientMsgId);
        client.disconnect();
        expect(client.consumeAnalysis({ eventId: 3, ply: 2 })).toBeNull();
    });

    it("disconnect() による切断は購読者へ通知しない", () => {
        const { factory, instances } = createMockWsFactory();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws" },
            factory as unknown as (url: string) => WebSocket,
        );
        instances[0].emitOpen();
        const statuses: string[] = [];
        client.subscribeStatus((status) => statuses.push(status));

        client.disconnect();

        expect(statuses).toEqual([]);
    });

    it("autoReconnect: false のとき再接続しない", () => {
        const { factory, instances } = createMockWsFactory();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws", autoReconnect: false },
            factory as unknown as (url: string) => WebSocket,
        );
        instances[0].emitOpen();
        instances[0].close();

        expect(client.getStatus()).toBe("disconnected");
        vi.advanceTimersByTime(5000);
        expect(instances).toHaveLength(1); // 再接続しない

        client.disconnect();
    });

    it("disconnect() で即座に切断し再接続しない", () => {
        const { factory, instances } = createMockWsFactory();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws" },
            factory as unknown as (url: string) => WebSocket,
        );
        instances[0].emitOpen();
        client.disconnect();

        expect(client.getStatus()).toBe("disconnected");
        vi.advanceTimersByTime(10000);
        expect(instances).toHaveLength(1);
    });

    it("ping は ts を含む payload を送信する", () => {
        const { factory, instances } = createMockWsFactory();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws" },
            factory as unknown as (url: string) => WebSocket,
        );
        instances[0].emitOpen();

        const now = Date.now();
        client.ping();

        const msg = JSON.parse(instances[0].sentMessages[0]);
        expect(msg.t).toBe("ping");
        expect(msg.payload.ts).toBeGreaterThanOrEqual(now);
        client.disconnect();
    });

    it("joined メッセージの resumeToken を受け取ってハンドラに伝える", () => {
        const { factory, instances } = createMockWsFactory();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws" },
            factory as unknown as (url: string) => WebSocket,
        );
        instances[0].emitOpen();

        const received: ServerMessage[] = [];
        client.subscribe((msg) => received.push(msg));

        const joinedMsg: ServerMessage = {
            v: 1,
            t: "joined",
            payload: {
                roomId: "room1",
                seat: "b",
                resumeToken: "test-token-123",
                youAre: "player",
            },
        };
        instances[0].emitMessage(joinedMsg);
        expect(received[0]).toEqual(joinedMsg);
        client.disconnect();
    });

    it("move メッセージを正しいペイロードで送信する", () => {
        const { factory, instances } = createMockWsFactory();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws" },
            factory as unknown as (url: string) => WebSocket,
        );
        instances[0].emitOpen();

        client.move({
            eventId: 5,
            usi: "7g7f",
            sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b - 2",
        });

        const msg = JSON.parse(instances[0].sentMessages[0]);
        expect(msg.t).toBe("move");
        expect(msg.payload.usi).toBe("7g7f");
        expect(msg.payload.sfen).toBeDefined();
        client.disconnect();
    });

    it("WebSocket が OPEN でないとき send は何もしない", () => {
        const { factory, instances } = createMockWsFactory();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws" },
            factory as unknown as (url: string) => WebSocket,
        );
        // open を発火せず readyState = OPEN のまま試みる（初期は OPEN だが、ここでは接続前）
        // 実際の WebSocket は接続前は readyState !== OPEN なので MockWS を閉じてテスト
        instances[0].readyState = 0; // CONNECTING
        client.join({ seat: "b", name: "Test" });
        expect(instances[0].sentMessages).toHaveLength(0);
        client.disconnect();
    });

    it("不正な JSON を受信しても例外をスローしない", () => {
        const { factory, instances } = createMockWsFactory();
        const client = createRoomClient(
            { wsUrl: "ws://localhost/api/rooms/room1/ws" },
            factory as unknown as (url: string) => WebSocket,
        );
        instances[0].emitOpen();

        expect(() => {
            instances[0].emit("message", { data: "invalid json{{" });
        }).not.toThrow();

        client.disconnect();
    });

    describe("購読者がいない間のメッセージ", () => {
        const onlineEvent = (eventId: number): ServerMessage => ({
            v: 1,
            t: "event",
            payload: {
                kind: "player_online",
                eventId,
                serverTs: 0,
                seat: "b",
            },
        });

        it("購読者の入れ替わりの間に届いた event を次の購読者へ届いた順に 1 度だけ渡す", () => {
            const { factory, instances } = createMockWsFactory();
            const client = createRoomClient(
                { wsUrl: "ws://localhost/api/rooms/room1/ws" },
                factory as unknown as (url: string) => WebSocket,
            );
            instances[0].emitOpen();

            const first: ServerMessage[] = [];
            const unsubscribe = client.subscribe((msg) => first.push(msg));
            instances[0].emitMessage(onlineEvent(1));
            unsubscribe();

            instances[0].emitMessage(onlineEvent(2));
            instances[0].emitMessage(onlineEvent(3));

            const second: ServerMessage[] = [];
            client.subscribe((msg) => second.push(msg));
            const third: ServerMessage[] = [];
            client.subscribe((msg) => third.push(msg));
            instances[0].emitMessage(onlineEvent(4));

            expect(first).toEqual([onlineEvent(1)]);
            expect(second).toEqual([onlineEvent(2), onlineEvent(3), onlineEvent(4)]);
            expect(third).toEqual([onlineEvent(4)]);
            client.disconnect();
        });

        it("購読者がいない間に届いた snapshot と観戦者の人数も保持し、pong と error は保持しない", () => {
            const { factory, instances } = createMockWsFactory();
            const client = createRoomClient(
                { wsUrl: "ws://localhost/api/rooms/room1/ws" },
                factory as unknown as (url: string) => WebSocket,
            );
            instances[0].emitOpen();

            const snapshot: ServerMessage = {
                v: 1,
                t: "snapshot",
                payload: {
                    eventId: 5,
                    status: "waiting",
                    sfen: "startpos",
                    moves: [],
                    turn: "b",
                    clock: {
                        b: { remainMs: 60000 },
                        w: { remainMs: 60000 },
                        running: null,
                        lastTickTs: 0,
                    },
                    passRights: null,
                    players: { b: null, w: null },
                    spectators: 0,
                    settings: {
                        startSfen: "startpos",
                        timeControl: { type: "byoyomi", initialMs: 60000 },
                        passRights: null,
                        aiSupport: null,
                        takeback: false,
                    },
                },
            };
            instances[0].emitMessage(snapshot);
            const spectators: ServerMessage = { v: 1, t: "spectators", payload: { count: 2 } };
            instances[0].emitMessage(spectators);
            instances[0].emitMessage({ v: 1, t: "pong", payload: { ts: 1, serverTs: 2 } });
            instances[0].emitMessage({
                v: 1,
                t: "error",
                payload: { code: "DESYNC", message: "" },
            });

            const received: ServerMessage[] = [];
            client.subscribe((msg) => received.push(msg));

            expect(received).toEqual([snapshot, spectators]);
            client.disconnect();
        });

        it("disconnect すると保持していたメッセージを捨てる", () => {
            const { factory, instances } = createMockWsFactory();
            const client = createRoomClient(
                { wsUrl: "ws://localhost/api/rooms/room1/ws" },
                factory as unknown as (url: string) => WebSocket,
            );
            instances[0].emitOpen();
            instances[0].emitMessage(onlineEvent(1));
            client.disconnect();

            const received: ServerMessage[] = [];
            client.subscribe((msg) => received.push(msg));

            expect(received).toEqual([]);
        });

        it("購読者がいない間に対局が終わるほど多く届いても、指し手から終局まで欠けずに渡す", () => {
            const { factory, instances } = createMockWsFactory();
            const client = createRoomClient(
                { wsUrl: "ws://localhost/api/rooms/room1/ws" },
                factory as unknown as (url: string) => WebSocket,
            );
            instances[0].emitOpen();

            const sent: ServerMessage[] = [];
            for (let eventId = 1; eventId <= 400; eventId++) {
                sent.push(onlineEvent(eventId));
            }
            sent.push({
                v: 1,
                t: "event",
                payload: {
                    kind: "game_end",
                    eventId: 401,
                    serverTs: 0,
                    result: { winner: "b", reason: "resign" },
                    kifu: "",
                    gameRecordId: "record-1",
                },
            });
            for (const message of sent) instances[0].emitMessage(message);

            const received: ServerMessage[] = [];
            client.subscribe((msg) => received.push(msg));

            expect(received).toEqual(sent);
            expect(instances[0].sentMessages).toEqual([]);
            client.disconnect();
        });
    });
});
