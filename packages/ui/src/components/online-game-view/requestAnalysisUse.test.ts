import type {
    RoomClient,
    RoomClientStatus,
    ServerMessage,
    SnapshotPayload,
} from "@shogi/match-client";
import { describe, expect, it, vi } from "vitest";
import { requestAnalysisUse } from "./requestAnalysisUse";

const MSG_ID = 7;
const PING_TS = 500;

function setup() {
    const handlers = new Set<(message: ServerMessage) => void>();
    const statusHandlers = new Set<(status: RoomClientStatus) => void>();
    const client = {
        consumeAnalysis: vi.fn(() => MSG_ID),
        ping: vi.fn(() => PING_TS),
        subscribe: (handler: (message: ServerMessage) => void) => {
            handlers.add(handler);
            return () => handlers.delete(handler);
        },
        subscribeStatus: (handler: (status: RoomClientStatus) => void) => {
            statusHandlers.add(handler);
            return () => statusHandlers.delete(handler);
        },
    };
    const onSettled = vi.fn();
    const stop = requestAnalysisUse(
        { client: client as unknown as RoomClient, seat: "b", eventId: 3, ply: 2, remaining: 2 },
        onSettled,
    );
    return {
        client,
        onSettled,
        stop,
        emit: (message: ServerMessage) => {
            for (const handler of [...handlers]) handler(message);
        },
        emitStatus: (status: RoomClientStatus) => {
            for (const handler of [...statusHandlers]) handler(status);
        },
        subscriptions: () => handlers.size + statusHandlers.size,
    };
}

const pong = (ts: number): ServerMessage => ({ v: 1, t: "pong", payload: { ts, serverTs: 0 } });
const rejected = (clientMsgId: number): ServerMessage => ({
    v: 1,
    t: "error",
    payload: { code: "SPECTATOR_FORBIDDEN", message: "", clientMsgId },
});
const used: ServerMessage = {
    v: 1,
    t: "event",
    payload: {
        kind: "analysis_used",
        eventId: 4,
        serverTs: 0,
        seat: "b",
        analysisRemaining: 1,
    },
};
const snapshot = (left: number): ServerMessage => ({
    v: 1,
    t: "snapshot",
    payload: { analysisRemaining: { b: left, w: 0 } } as SnapshotPayload,
});

describe("requestAnalysisUse", () => {
    it("拒否が無いまま後に送った ping の応答が届いたら、数えられたとする", () => {
        const { client, emit, onSettled, subscriptions } = setup();
        expect(client.consumeAnalysis).toHaveBeenCalledExactlyOnceWith({ eventId: 3, ply: 2 });
        emit(used);
        emit(pong(PING_TS - 1));
        expect(onSettled).not.toHaveBeenCalled();
        emit(pong(PING_TS));
        expect(onSettled).toHaveBeenCalledExactlyOnceWith("counted");
        expect(subscriptions()).toBe(0);
    });

    it("別のタブの使用が先に届いても、自分の届け出が拒まれたら拒まれたとする", () => {
        const { emit, onSettled } = setup();
        emit(used);
        emit(rejected(MSG_ID - 1));
        emit(rejected(MSG_ID));
        emit(pong(PING_TS));
        expect(onSettled).toHaveBeenCalledExactlyOnceWith("rejected");
    });

    it.each([
        [1, "counted"],
        [2, "lost"],
    ])("答えの前に切れたら、つながり直した後の残り %d 回から %s とする", (left, answer) => {
        const { emit, emitStatus, onSettled } = setup();
        emitStatus("reconnecting");
        emitStatus("connected");
        emit(pong(PING_TS));
        expect(onSettled).not.toHaveBeenCalled();
        emit(snapshot(left));
        expect(onSettled).toHaveBeenCalledExactlyOnceWith(answer);
    });

    it("つながり直すのを諦めたら、数えられずに終わったとする", () => {
        const { emitStatus, onSettled } = setup();
        emitStatus("reconnecting");
        emitStatus("disconnected");
        expect(onSettled).toHaveBeenCalledExactlyOnceWith("lost");
    });

    it("待つのをやめたら、答えを渡さない", () => {
        const { emit, onSettled, stop, subscriptions } = setup();
        stop();
        emit(pong(PING_TS));
        expect(onSettled).not.toHaveBeenCalled();
        expect(subscriptions()).toBe(0);
    });
});
