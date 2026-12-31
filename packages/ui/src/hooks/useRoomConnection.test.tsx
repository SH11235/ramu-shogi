import type { RoomSettings, ServerMessage } from "@shogi/match-client";
import { renderHook } from "@testing-library/react";
import { act, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UsageTrackingProvider } from "../providers/UsageContext";
import { useRoomConnection } from "./useRoomConnection";

const mockCreateRoomClient = vi.fn();
const mockGetStoredResumeToken = vi.fn();
const mockGetStoredSeat = vi.fn();
const mockStoreSeat = vi.fn();
const mockRemoveStoredResumeToken = vi.fn();
const mockRemoveStoredSeat = vi.fn();

vi.mock("@shogi/match-client", async () => ({
    ...(await vi.importActual<typeof import("@shogi/match-client")>("@shogi/match-client")),
    createRoomClient: (...args: Parameters<typeof mockCreateRoomClient>) =>
        mockCreateRoomClient(...args),
    getStoredResumeToken: (...args: Parameters<typeof mockGetStoredResumeToken>) =>
        mockGetStoredResumeToken(...args),
    getStoredSeat: (...args: Parameters<typeof mockGetStoredSeat>) => mockGetStoredSeat(...args),
    storeSeat: (...args: Parameters<typeof mockStoreSeat>) => mockStoreSeat(...args),
    removeStoredResumeToken: (...args: Parameters<typeof mockRemoveStoredResumeToken>) =>
        mockRemoveStoredResumeToken(...args),
    removeStoredSeat: (...args: Parameters<typeof mockRemoveStoredSeat>) =>
        mockRemoveStoredSeat(...args),
}));

function createMockClient() {
    let handler: ((message: unknown) => void) | null = null;
    let statusHandler: ((status: string) => void) | null = null;
    let lastPingTs = 0;

    return {
        client: {
            join: vi.fn(),
            leave: vi.fn(),
            resume: vi.fn(),
            move: vi.fn(),
            resign: vi.fn(),
            consumeAnalysis: vi.fn(),
            updateSettings: vi.fn(),
            ack: vi.fn(),
            sync: vi.fn(),
            ping: vi.fn(() => ++lastPingTs),
            wake: vi.fn(),
            disconnect: vi.fn(),
            getStatus: vi.fn().mockReturnValue("connecting"),
            subscribe: vi.fn((nextHandler: (message: unknown) => void) => {
                handler = nextHandler;
                return () => {
                    handler = null;
                };
            }),
            subscribeStatus: vi.fn((nextHandler: (status: string) => void) => {
                statusHandler = nextHandler;
                return () => {
                    statusHandler = null;
                };
            }),
        },
        emit(message: unknown) {
            handler?.(message);
        },
        emitStatus(status: string) {
            statusHandler?.(status);
        },
        /** 最後に送った ping まで、サーバーが処理し終えた */
        emitPong() {
            handler?.({ v: 1, t: "pong", payload: { ts: lastPingTs } });
        },
    };
}

const STARTPOS_SFEN = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
const BISHOP_HANDICAP_SFEN = "lnsgkgsnl/1r7/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1";
const WHITE_TO_MOVE_SFEN = "4k4/9/4p4/9/9/9/4P4/9/4K4 w - 1";

const SETTINGS: RoomSettings = {
    startSfen: "startpos",
    timeControl: { type: "byoyomi", initialMs: 600_000, byoyomiMs: 30_000 },
    passRights: null,
    aiSupport: null,
    takeback: false,
};

/** 1 人目が参加した直後に届く、平手の待機中 snapshot */
function waitingSnapshot(seat: "b" | "w" | "s"): ServerMessage {
    const me = { name: "Alice", online: true };
    return {
        v: 1,
        t: "snapshot",
        payload: {
            eventId: 0,
            status: "waiting",
            sfen: STARTPOS_SFEN,
            moves: [],
            turn: "b",
            clock: {
                b: { remainMs: 600_000 },
                w: { remainMs: 600_000 },
                running: null,
                lastTickTs: 1_000,
            },
            passRights: null,
            players: { b: seat === "b" ? me : null, w: seat === "w" ? me : null },
            spectators: seat === "s" ? 1 : 0,
            settings: SETTINGS,
        },
    };
}

function settingsUpdated(eventId: number, startSfen: string): ServerMessage {
    return {
        v: 1,
        t: "event",
        payload: { kind: "settings_updated", eventId, serverTs: 2_000, settings: { startSfen } },
    };
}

function gameStart(eventId: number, settings: Partial<RoomSettings> = {}): ServerMessage {
    return {
        v: 1,
        t: "event",
        payload: {
            kind: "game_start",
            eventId,
            serverTs: 5_000,
            settings: { ...SETTINGS, ...settings },
            players: { b: { name: "Alice", online: true }, w: { name: "Bob", online: true } },
        },
    };
}

describe("useRoomConnection", () => {
    beforeEach(() => {
        vi.useFakeTimers();
        mockCreateRoomClient.mockReset();
        mockGetStoredResumeToken.mockReset();
        mockGetStoredSeat.mockReset();
        mockStoreSeat.mockReset();
        mockRemoveStoredResumeToken.mockReset();
        mockRemoveStoredSeat.mockReset();
        sessionStorage.clear();
        mockGetStoredResumeToken.mockReturnValue(null);
        mockGetStoredSeat.mockReturnValue(null);
        mockRemoveStoredResumeToken.mockImplementation(() =>
            mockGetStoredResumeToken.mockReturnValue(null),
        );
        mockRemoveStoredSeat.mockImplementation(() => mockGetStoredSeat.mockReturnValue(null));
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("handleJoin は open イベント後に join を送る", () => {
        const connection = createMockClient();
        let onOpen: ((event: { reconnect: boolean }) => void) | undefined;

        mockCreateRoomClient.mockImplementation((options) => {
            onOpen = options.onOpen;
            return connection.client;
        });

        const { result } = renderHook(() =>
            useRoomConnection({
                roomId: "room-1",
                initialName: "Alice",
            }),
        );

        act(() => {
            result.current.handleJoin("b");
        });

        expect(connection.client.join).not.toHaveBeenCalled();

        act(() => {
            onOpen?.({ reconnect: false });
        });

        expect(connection.client.join).toHaveBeenCalledWith({
            seat: "b",
            name: "Alice",
            joinId: expect.stringMatching(/^.{1,128}$/),
        });
    });

    describe("接続の失敗の計測", () => {
        const renderTracked = (roomId: string) => {
            const track = vi.fn();
            const wrapper = ({ children }: { children: ReactNode }) => (
                <UsageTrackingProvider track={track}>{children}</UsageTrackingProvider>
            );
            const rendered = renderHook(() => useRoomConnection({ roomId, initialName: "A" }), {
                wrapper,
            });
            return { ...rendered, track };
        };

        it("5 秒で開かなければ online_connect を送る", () => {
            const connection = createMockClient();
            mockCreateRoomClient.mockReturnValue(connection.client);
            const { result, track } = renderTracked("room-timeout");
            act(() => result.current.handleJoin("b"));
            act(() => vi.advanceTimersByTime(5_000));
            expect(track).toHaveBeenCalledWith("failure", { kind: "online_connect" });
        });

        it("観戦で接続できても局面が来なければ時間切れにして参加し直せる", () => {
            const first = createMockClient();
            const retry = createMockClient();
            let options: { onOpen?: (e: { reconnect: boolean }) => void } = {};
            mockCreateRoomClient
                .mockImplementationOnce((next) => {
                    options = next;
                    return first.client;
                })
                .mockReturnValueOnce(retry.client);
            const { result, track } = renderTracked("room-no-snapshot");

            act(() => result.current.handleJoin("s"));
            act(() => vi.advanceTimersByTime(4_999));
            act(() => options.onOpen?.({ reconnect: false }));
            act(() => vi.advanceTimersByTime(9_999));
            // 途中で WebSocket が開き直っても、上限は最初に開いた時から数える
            act(() => options.onOpen?.({ reconnect: false }));
            expect(result.current.isJoining).toBe(true);
            act(() => vi.advanceTimersByTime(1));

            expect(result.current).toMatchObject({
                isJoining: false,
                client: null,
                joinError: "接続がタイムアウトしました。再度お試しください。",
            });
            expect(first.client.disconnect).toHaveBeenCalledOnce();
            expect(track).toHaveBeenCalledExactlyOnceWith("failure", { kind: "online_connect" });
            act(() => result.current.handleJoin("s"));
            expect(result.current).toMatchObject({
                isJoining: true,
                client: retry.client,
                joinError: null,
            });
        });

        it("初参加の結果が不明なら切らず、遅れて届く元の席の応答を受け取る", () => {
            const connection = createMockClient();
            let options: { onOpen?: (e: { reconnect: boolean }) => void } = {};
            mockCreateRoomClient.mockImplementation((next) => {
                options = next;
                return connection.client;
            });
            const { result, track } = renderTracked("room-late-join");
            act(() => result.current.handleJoin("w"));
            act(() => options.onOpen?.({ reconnect: false }));
            act(() => vi.advanceTimersByTime(10_000));
            expect(result.current).toMatchObject({
                waitingForJoinReply: true,
                isJoining: true,
                joinError: null,
            });
            act(() => result.current.handleJoin("b"));
            expect(connection.client.join).toHaveBeenCalledExactlyOnceWith({
                seat: "w",
                name: "A",
                joinId: expect.any(String),
            });
            expect(connection.client.disconnect).not.toHaveBeenCalled();
            expect(track).not.toHaveBeenCalled();

            mockGetStoredResumeToken.mockReturnValue("token");
            mockGetStoredSeat.mockReturnValue("w");
            act(() =>
                connection.emit({
                    v: 1,
                    t: "joined",
                    payload: {
                        roomId: "room-late-join",
                        seat: "w",
                        youAre: "player",
                        resumeToken: "token",
                    },
                }),
            );
            expect(result.current).toMatchObject({ joined: true, waitingForJoinReply: false });
            act(() => vi.advanceTimersByTime(9_999));
            expect(connection.client.disconnect).not.toHaveBeenCalled();
            act(() => vi.advanceTimersByTime(1));
            expect(result.current).toMatchObject({ joined: false, connectionLost: true });
            expect(connection.client.disconnect).toHaveBeenCalledOnce();
        });

        it("対局者の受理だけで局面が来ない場合は保存済みの席への案内を出す", () => {
            const connection = createMockClient();
            let options: { onOpen?: (e: { reconnect: boolean }) => void } = {};
            mockCreateRoomClient.mockImplementation((next) => {
                options = next;
                return connection.client;
            });
            const { result } = renderTracked("room-no-board");
            act(() => result.current.handleJoin("w"));
            act(() => options.onOpen?.({ reconnect: false }));
            mockGetStoredResumeToken.mockReturnValue("token");
            mockGetStoredSeat.mockReturnValue("w");
            act(() =>
                connection.emit({
                    v: 1,
                    t: "joined",
                    payload: {
                        roomId: "room-no-board",
                        seat: "w",
                        resumeToken: "token",
                        youAre: "player",
                    },
                }),
            );
            expect(result.current.joined).toBe(true);
            act(() => vi.advanceTimersByTime(10_000));

            expect(result.current).toMatchObject({ joined: false, connectionLost: true });
            expect(connection.client.disconnect).toHaveBeenCalledOnce();
            expect(mockRemoveStoredResumeToken).not.toHaveBeenCalled();
            expect(mockRemoveStoredSeat).not.toHaveBeenCalled();
        });

        it("遅れて席だけ受理され、復帰情報が保存できないときは局面まで待機案内を残す", () => {
            const connection = createMockClient();
            let options: { onOpen?: (e: { reconnect: boolean }) => void } = {};
            mockCreateRoomClient.mockImplementation((next) => {
                options = next;
                return connection.client;
            });
            const { result } = renderTracked("room-late-join");
            act(() => result.current.handleJoin("w"));
            act(() => options.onOpen?.({ reconnect: false }));
            act(() => vi.advanceTimersByTime(10_000));
            expect(result.current.waitingForJoinReply).toBe(true);
            act(() =>
                connection.emit({
                    v: 1,
                    t: "joined",
                    payload: {
                        roomId: "room-late-join",
                        seat: "w",
                        youAre: "player",
                        resumeToken: "token",
                    },
                }),
            );
            act(() => vi.advanceTimersByTime(15_000));
            expect(result.current).toMatchObject({
                joined: true,
                snapshot: null,
                waitingForJoinReply: true,
            });
            expect(connection.client.disconnect).not.toHaveBeenCalled();
            act(() => connection.emit(waitingSnapshot("w")));
            expect(result.current.waitingForJoinReply).toBe(false);
        });

        it("受理後に席の保存情報が消えていれば、期限で元の接続を閉じない", () => {
            const connection = createMockClient();
            let options: { onOpen?: (e: { reconnect: boolean }) => void } = {};
            mockCreateRoomClient.mockImplementation((next) => {
                options = next;
                return connection.client;
            });
            const { result } = renderTracked("room-storage-cleared");
            act(() => result.current.handleJoin("w"));
            act(() => options.onOpen?.({ reconnect: false }));
            mockGetStoredResumeToken.mockReturnValue("token");
            mockGetStoredSeat.mockReturnValue("w");
            act(() =>
                connection.emit({
                    v: 1,
                    t: "joined",
                    payload: {
                        roomId: "room-storage-cleared",
                        seat: "w",
                        youAre: "player",
                        resumeToken: "token",
                    },
                }),
            );
            mockGetStoredResumeToken.mockReturnValue(null);
            act(() => vi.advanceTimersByTime(10_000));
            expect(result.current).toMatchObject({
                joined: true,
                waitingForJoinReply: true,
                connectionLost: false,
            });
            expect(connection.client.disconnect).not.toHaveBeenCalled();
            act(() => connection.emit(waitingSnapshot("w")));
            expect(result.current.waitingForJoinReply).toBe(false);
        });

        it("保存済みの席への復帰に応答がなければ別の席ではなく再読み込みを案内する", () => {
            const connection = createMockClient();
            let options: { onOpen?: (e: { reconnect: boolean }) => void } = {};
            mockGetStoredResumeToken.mockReturnValue("token");
            mockGetStoredSeat.mockReturnValue("w");
            mockCreateRoomClient.mockImplementation((next) => {
                options = next;
                return connection.client;
            });
            const { result } = renderTracked("room-resume-timeout");
            act(() => options.onOpen?.({ reconnect: false }));
            act(() => vi.advanceTimersByTime(10_000));

            expect(result.current).toMatchObject({
                isJoining: false,
                joined: false,
                connectionLost: true,
            });
            expect(connection.client.disconnect).toHaveBeenCalledOnce();
            expect(mockRemoveStoredResumeToken).not.toHaveBeenCalled();
        });

        it("席に戻る局面を受信したら時間切れにせず、対局開始を待ち続ける", () => {
            const connection = createMockClient();
            let options: { onOpen?: (e: { reconnect: boolean }) => void } = {};
            mockGetStoredResumeToken.mockReturnValue("token");
            mockGetStoredSeat.mockReturnValue("w");
            mockCreateRoomClient.mockImplementation((next) => {
                options = next;
                return connection.client;
            });
            const { result, track } = renderTracked("room-resume-snapshot");
            act(() => options.onOpen?.({ reconnect: false }));
            act(() => vi.advanceTimersByTime(9_999));
            act(() => connection.emit(waitingSnapshot("w")));
            act(() => vi.advanceTimersByTime(60_000));

            expect(result.current).toMatchObject({
                joined: true,
                isJoining: false,
                joinError: null,
            });
            expect(connection.client.disconnect).not.toHaveBeenCalled();
            expect(track).not.toHaveBeenCalled();
        });

        it("再接続を諦めたら online_connect を送る", () => {
            const connection = createMockClient();
            let options: {
                onOpen?: (e: { reconnect: boolean }) => void;
                onReconnect?: () => void;
            } = {};
            mockCreateRoomClient.mockImplementation((next) => {
                options = next;
                return connection.client;
            });
            const { result, track } = renderTracked("room-gave-up");
            act(() => result.current.handleJoin("b"));
            act(() => options.onOpen?.({ reconnect: false }));
            connection.client.getStatus.mockReturnValue("disconnected");
            act(() => options.onReconnect?.());
            expect(track).toHaveBeenCalledWith("failure", { kind: "online_connect" });
        });

        it("サーバーが参加を断ったときは接続の失敗として数えない", () => {
            const connection = createMockClient();
            let options: { onOpen?: (e: { reconnect: boolean }) => void } = {};
            mockCreateRoomClient.mockImplementation((next) => {
                options = next;
                return connection.client;
            });
            const { result, track } = renderTracked("room-full");
            act(() => result.current.handleJoin("b"));
            act(() => options.onOpen?.({ reconnect: false }));
            act(() =>
                connection.emit({ v: 1, t: "error", payload: { code: "ROOM_FULL", message: "" } }),
            );
            expect(track).not.toHaveBeenCalled();
        });
    });

    it("resume 自動接続は open イベント後に resume を送る", () => {
        const connection = createMockClient();
        let onOpen: ((event: { reconnect: boolean }) => void) | undefined;

        mockGetStoredResumeToken.mockReturnValue("resume-token");
        mockGetStoredSeat.mockReturnValue("w");
        mockCreateRoomClient.mockImplementation((options) => {
            onOpen = options.onOpen;
            return connection.client;
        });

        renderHook(() =>
            useRoomConnection({
                roomId: "room-2",
                initialName: "Bob",
            }),
        );

        expect(connection.client.resume).not.toHaveBeenCalled();

        act(() => {
            onOpen?.({ reconnect: false });
        });

        expect(connection.client.resume).toHaveBeenCalledWith({
            resumeToken: "resume-token",
            lastEventId: 0,
        });
    });

    it("resume で終局済みルームの snapshot を受けると result と gameRecordId を保ったまま対局画面へ進む", () => {
        const connection = createMockClient();
        mockGetStoredResumeToken.mockReturnValue("resume-token");
        mockGetStoredSeat.mockReturnValue("b");
        mockCreateRoomClient.mockReturnValue(connection.client);

        const { result } = renderHook(() => useRoomConnection({ roomId: "room-3" }));

        act(() => {
            connection.emit({
                v: 1,
                t: "snapshot",
                payload: {
                    eventId: 7,
                    status: "finished",
                    result: { winner: "b", reason: "resign" },
                    gameRecordId: "record-1",
                    settings: SETTINGS,
                },
            });
        });

        expect(result.current.gamePhase).toBe("playing");
        expect(result.current.snapshot).toMatchObject({
            eventId: 7,
            result: { winner: "b", reason: "resign" },
            gameRecordId: "record-1",
        });
    });

    it("roomId が変わると前のルームの接続を切り、snapshot と対局フェーズを持ち越さない", () => {
        const roomA = createMockClient();
        const roomB = createMockClient();
        mockGetStoredResumeToken.mockImplementation((roomId: string) =>
            roomId === "room-a" ? "token-a" : null,
        );
        mockGetStoredSeat.mockImplementation((roomId: string) =>
            roomId === "room-a" ? "b" : null,
        );
        mockCreateRoomClient.mockReturnValueOnce(roomA.client).mockReturnValue(roomB.client);

        const { result, rerender } = renderHook(({ roomId }) => useRoomConnection({ roomId }), {
            initialProps: { roomId: "room-a" },
        });
        act(() => {
            roomA.emit({
                v: 1,
                t: "snapshot",
                payload: { eventId: 7, status: "finished", settings: SETTINGS },
            });
        });
        expect(result.current.gamePhase).toBe("playing");

        rerender({ roomId: "room-b" });

        expect(roomA.client.disconnect).toHaveBeenCalled();
        expect(result.current).toMatchObject({
            snapshot: null,
            joined: false,
            gamePhase: "waiting",
            client: null,
            isJoining: false,
            joinError: null,
        });
    });

    describe("待機中の参加者が対局開始を迎える", () => {
        /** 平手のルームに参加し、相手を待っている状態にする */
        function joinAndWait(
            seat: "b" | "w" | "s",
            { resumeToken = "token-1" as string | null } = {},
        ) {
            const connection = createMockClient();
            let onOpen: ((event: { reconnect: boolean }) => void) | undefined;
            let onReconnect: (() => void) | undefined;
            mockCreateRoomClient.mockImplementation((options) => {
                onOpen = options.onOpen;
                onReconnect = options.onReconnect;
                return connection.client;
            });
            mockGetStoredResumeToken.mockReturnValue(null);
            const onSeatsChanged = vi.fn();
            const { result } = renderHook(() =>
                useRoomConnection({ roomId: "room-1", initialName: "Alice", onSeatsChanged }),
            );
            act(() => {
                result.current.handleJoin(seat);
            });
            if (seat !== "s" && resumeToken) {
                // 席は RoomClient と useRoomConnection が joined で保存する
                mockGetStoredResumeToken.mockReturnValue(resumeToken);
                mockGetStoredSeat.mockReturnValue(seat);
            }
            act(() => {
                onOpen?.({ reconnect: false });
                connection.emit({
                    v: 1,
                    t: "joined",
                    payload:
                        seat === "s"
                            ? { roomId: "room-1", seat, youAre: "spectator" }
                            : {
                                  roomId: "room-1",
                                  seat,
                                  youAre: "player",
                                  ...(resumeToken && { resumeToken }),
                              },
                });
                connection.emit(waitingSnapshot(seat));
            });
            expect(result.current.gamePhase).toBe("waiting");
            return {
                connection,
                result,
                onSeatsChanged,
                options: () => mockCreateRoomClient.mock.lastCall?.[0],
                /** RoomClient が接続し直した。resumed は RoomClient が resume を送ったかどうか */
                reopen: (resumed: boolean) => act(() => onOpen?.({ reconnect: resumed })),
                /** RoomClient が再接続を諦めた（状態を disconnected にして onReconnect を呼ぶ） */
                giveUpReconnecting: () =>
                    act(() => {
                        connection.client.getStatus.mockReturnValue("disconnected");
                        onReconnect?.();
                    }),
                /** RoomClient が resume し直せた（onReconnect は接続できたときにも呼ばれる） */
                notifyResumed: () =>
                    act(() => {
                        connection.client.getStatus.mockReturnValue("connected");
                        onReconnect?.();
                    }),
            };
        }

        it("開始局面が変更されなければ、平手の先手番で対局画面を開く", () => {
            const { connection, result } = joinAndWait("b");

            act(() => {
                connection.emit(gameStart(1));
            });

            expect(result.current.gamePhase).toBe("playing");
            expect(result.current.snapshot).toEqual({
                eventId: 1,
                status: "playing",
                sfen: STARTPOS_SFEN,
                moves: [],
                turn: "b",
                clock: {
                    b: { remainMs: 600_000 },
                    w: { remainMs: 600_000 },
                    running: "b",
                    lastTickTs: 5_000,
                },
                passRights: null,
                players: {
                    b: { name: "Alice", online: true },
                    w: { name: "Bob", online: true },
                },
                spectators: 0,
                settings: SETTINGS,
            });
        });

        it("待機中に角落ちへ変更されたら、角落ちの局面・上手の手番・変更後の設定で開く", () => {
            const { connection, result } = joinAndWait("b");

            act(() => {
                connection.emit(settingsUpdated(1, "handicap:bishop"));
                connection.emit(gameStart(2, { startSfen: "handicap:bishop" }));
            });

            expect(result.current.gamePhase).toBe("playing");
            expect(result.current.snapshot).toMatchObject({
                eventId: 2,
                sfen: BISHOP_HANDICAP_SFEN,
                turn: "w",
                clock: { running: "w", lastTickTs: 5_000 },
                settings: { startSfen: "handicap:bishop" },
            });
        });

        it("待機中に後手番の SFEN へ変更されたら、その局面と後手番で開く", () => {
            const { connection, result } = joinAndWait("w");

            act(() => {
                connection.emit(settingsUpdated(1, WHITE_TO_MOVE_SFEN));
                connection.emit(gameStart(2, { startSfen: WHITE_TO_MOVE_SFEN }));
            });

            expect(result.current.snapshot).toMatchObject({
                sfen: WHITE_TO_MOVE_SFEN,
                turn: "w",
                settings: { startSfen: WHITE_TO_MOVE_SFEN },
            });
        });

        it("開始局面が何度も変更されたら、最後の変更で開く", () => {
            const { connection, result } = joinAndWait("b");

            act(() => {
                connection.emit(settingsUpdated(1, "handicap:rook"));
                connection.emit(settingsUpdated(2, WHITE_TO_MOVE_SFEN));
                connection.emit(settingsUpdated(3, "handicap:bishop"));
                connection.emit(gameStart(4, { startSfen: "handicap:bishop" }));
            });

            expect(result.current.localStartSfen).toBe("handicap:bishop");
            expect(result.current.snapshot).toMatchObject({
                eventId: 4,
                sfen: BISHOP_HANDICAP_SFEN,
                turn: "w",
                settings: { startSfen: "handicap:bishop" },
            });
        });

        it("自分で開始局面を変更した直後に対局が始まっても、サーバーが対局に使う局面で開く", () => {
            const { connection, result } = joinAndWait("b");

            act(() => {
                result.current.handleUpdateStartSfen("handicap:rook");
            });
            expect(connection.client.updateSettings).toHaveBeenCalledWith({
                startSfen: "handicap:rook",
            });
            // 変更がサーバーに届く前に相手が参加し、平手のまま対局が始まった
            act(() => {
                connection.emit(gameStart(1));
            });

            expect(result.current.snapshot).toMatchObject({
                sfen: STARTPOS_SFEN,
                turn: "b",
                settings: { startSfen: "startpos" },
            });
        });

        it("持ち時間・パス権・AI サポート・待ったの設定は game_start のものを使う", () => {
            const { connection, result } = joinAndWait("b");
            const settings: RoomSettings = {
                startSfen: "handicap:bishop",
                timeControl: { type: "fischer", initialMs: 300_000, fischerIncrementMs: 5_000 },
                passRights: { initialCount: 2 },
                aiSupport: {
                    b: { mode: "limited", limitCount: 3 },
                    w: { mode: "unlimited", limitCount: null },
                    searchDepth: null,
                    searchTimeMs: 1_000,
                },
                takeback: true,
            };

            act(() => {
                connection.emit(gameStart(1, settings));
            });

            expect(result.current.snapshot).toMatchObject({
                clock: {
                    b: { remainMs: 300_000 },
                    w: { remainMs: 300_000 },
                    running: "w",
                    lastTickTs: 5_000,
                },
                passRights: { b: 2, w: 2 },
                settings,
            });
        });

        it("開始局面を解釈できる対局開始の後に接続し直しても、snapshot は求めない", () => {
            const { connection, reopen } = joinAndWait("b");
            mockGetStoredResumeToken.mockReturnValue("token-1");
            act(() => {
                connection.emit(gameStart(1));
            });

            reopen(true);

            expect(connection.client.resume).not.toHaveBeenCalled();
        });

        it("待機中に再接続を諦められたら、席を持つ対局者は再読み込みで戻れる状態にする", () => {
            const { connection, result, giveUpReconnecting } = joinAndWait("b");
            mockGetStoredResumeToken.mockReturnValue("token-1");
            mockGetStoredSeat.mockReturnValue("b");

            giveUpReconnecting();

            expect(result.current).toMatchObject({
                joined: false,
                connectionLost: true,
                snapshot: null,
                client: null,
            });
            expect(connection.client.disconnect).toHaveBeenCalled();
        });

        it("待機中に再接続を諦められたら、観戦者は参加フォームへ戻す", () => {
            const { result, giveUpReconnecting } = joinAndWait("s");
            mockGetStoredSeat.mockReturnValue("s");

            giveUpReconnecting();

            expect(result.current).toMatchObject({
                joined: false,
                connectionLost: false,
                joinError: "接続がタイムアウトしました。再度お試しください。",
            });
        });

        it("resume し直せた通知では、待機を続ける", () => {
            const { connection, result, notifyResumed } = joinAndWait("b");
            mockGetStoredResumeToken.mockReturnValue("token-1");
            mockGetStoredSeat.mockReturnValue("b");

            notifyResumed();

            expect(result.current).toMatchObject({ joined: true, connectionLost: false });
            expect(connection.client.disconnect).not.toHaveBeenCalled();
        });

        it("対局開始の後に再接続を諦められても、対局画面へ渡した状態を変えない", () => {
            const { connection, result, giveUpReconnecting } = joinAndWait("b");
            mockGetStoredResumeToken.mockReturnValue("token-1");
            mockGetStoredSeat.mockReturnValue("b");
            act(() => {
                connection.emit(gameStart(1));
            });

            giveUpReconnecting();

            expect(result.current).toMatchObject({
                gamePhase: "playing",
                joined: true,
                connectionLost: false,
                snapshot: { eventId: 1 },
                joinError: null,
            });
            expect(connection.client.disconnect).not.toHaveBeenCalled();
        });

        it("席を持つ対局者がエラーを受けたら、参加済みを取り消し、再読み込みで戻れる状態にする", () => {
            const { connection, result } = joinAndWait("b");
            mockGetStoredResumeToken.mockReturnValue("token-1");
            mockGetStoredSeat.mockReturnValue("b");

            act(() => {
                connection.emit({ v: 1, t: "error", payload: { code: "UNKNOWN", message: "" } });
            });

            expect(result.current).toMatchObject({
                joined: false,
                connectionLost: true,
                snapshot: null,
                client: null,
            });
        });

        it("観戦者がエラーを受けたら、参加フォームへ戻す", () => {
            const { connection, result } = joinAndWait("s");
            expect(mockStoreSeat).not.toHaveBeenCalled();
            // 同じブラウザで以前に対局者として得たトークンが残っていても、観戦者の席には戻れない
            mockGetStoredResumeToken.mockReturnValue("token-1");
            mockGetStoredSeat.mockReturnValue("s");

            act(() => {
                connection.emit({ v: 1, t: "error", payload: { code: "UNKNOWN", message: "" } });
            });

            expect(result.current).toMatchObject({
                joined: false,
                connectionLost: false,
                snapshot: null,
                joinError: "エラーが発生しました",
            });
        });

        it("空の開始局面は待機画面の表示にだけ反映し、サーバーへ送らない", () => {
            const { connection, result } = joinAndWait("b");

            act(() => {
                result.current.handleUpdateStartSfen("");
            });

            expect(result.current.localStartSfen).toBe("");
            expect(result.current.appliedStartSfen).toBe("startpos");
            expect(connection.client.updateSettings).not.toHaveBeenCalled();
        });

        it("選んだ開始局面は、サーバーが受理するまで適用済みにしない", () => {
            const { connection, result } = joinAndWait("b");

            act(() => result.current.handleUpdateStartSfen("handicap:bishop"));
            expect(result.current).toMatchObject({
                localStartSfen: "handicap:bishop",
                appliedStartSfen: "startpos",
            });

            act(() => connection.emit(settingsUpdated(1, "handicap:bishop")));
            expect(result.current.appliedStartSfen).toBe("handicap:bishop");
            act(() => connection.emitPong());
            expect(result.current).toMatchObject({
                localStartSfen: "handicap:bishop",
                appliedStartSfen: "handicap:bishop",
                rejectedStartSfen: null,
            });
            expect(connection.client.updateSettings).toHaveBeenCalledOnce();
            expect(connection.client.resume).not.toHaveBeenCalled();
        });

        it("操作権が別のタブにあって変更が捨てられたら、操作権を移して 1 度だけ送り直す", () => {
            const { connection, result } = joinAndWait("b");

            act(() => result.current.handleUpdateStartSfen("handicap:bishop"));
            act(() => connection.emitPong());

            expect(connection.client.resume).toHaveBeenCalledExactlyOnceWith({
                resumeToken: "token-1",
                lastEventId: 0,
            });
            expect(connection.client.updateSettings).toHaveBeenCalledTimes(2);
            expect(connection.client.updateSettings).toHaveBeenLastCalledWith({
                startSfen: "handicap:bishop",
            });
            expect(connection.client.resume.mock.invocationCallOrder[0]).toBeLessThan(
                connection.client.updateSettings.mock.invocationCallOrder[1],
            );

            act(() => {
                connection.emit(waitingSnapshot("b"));
                connection.emit(settingsUpdated(1, "handicap:bishop"));
                connection.emitPong();
            });
            expect(result.current).toMatchObject({
                localStartSfen: "handicap:bishop",
                appliedStartSfen: "handicap:bishop",
                rejectedStartSfen: null,
            });
        });

        it("送り直しても受理されなければ、適用済みにせず、受理されなかった局面として知らせる", () => {
            const { connection, result } = joinAndWait("b");

            act(() => result.current.handleUpdateStartSfen("handicap:bishop"));
            act(() => connection.emitPong());
            act(() => connection.emit(waitingSnapshot("b")));
            act(() => connection.emitPong());

            expect(result.current).toMatchObject({
                localStartSfen: "startpos",
                appliedStartSfen: "startpos",
                rejectedStartSfen: "handicap:bishop",
            });
            expect(connection.client.updateSettings).toHaveBeenCalledTimes(2);

            act(() => result.current.handleUpdateStartSfen("handicap:rook"));
            expect(result.current.rejectedStartSfen).toBeNull();
        });

        it("打ち込んだ SFEN が受理されなかったら、直せるように入力を残す", () => {
            const { connection, result } = joinAndWait("b");
            act(() => result.current.handleUpdateStartSfen(WHITE_TO_MOVE_SFEN));
            act(() => connection.emitPong());
            act(() => connection.emitPong());
            expect(result.current).toMatchObject({
                localStartSfen: WHITE_TO_MOVE_SFEN,
                appliedStartSfen: "startpos",
                rejectedStartSfen: WHITE_TO_MOVE_SFEN,
            });

            act(() => connection.emit(settingsUpdated(1, "handicap:rook")));
            expect(result.current).toMatchObject({
                localStartSfen: "handicap:rook",
                rejectedStartSfen: null,
            });
        });

        it("続けて選んだら、先に選んだ局面の受理が届いても、最後に選んだ局面を保つ", () => {
            const { connection, result } = joinAndWait("b");
            act(() => {
                result.current.handleUpdateStartSfen("handicap:bishop");
                result.current.handleUpdateStartSfen("handicap:rook");
            });

            act(() => connection.emit(settingsUpdated(1, "handicap:bishop")));
            expect(result.current).toMatchObject({
                localStartSfen: "handicap:rook",
                appliedStartSfen: "handicap:bishop",
            });
            act(() => {
                connection.emit(settingsUpdated(2, "handicap:rook"));
                connection.emitPong();
            });
            expect(result.current).toMatchObject({
                localStartSfen: "handicap:rook",
                appliedStartSfen: "handicap:rook",
            });
        });

        it("空の開始局面に切り替えても、サーバーが受理した開始局面は前のまま持つ", () => {
            const { connection, result } = joinAndWait("b");

            act(() => {
                result.current.handleUpdateStartSfen("handicap:bishop");
                connection.emit(settingsUpdated(1, "handicap:bishop"));
                connection.emitPong();
                result.current.handleUpdateStartSfen("");
            });

            expect(result.current).toMatchObject({
                localStartSfen: "",
                appliedStartSfen: "handicap:bishop",
            });
        });

        it("オンライン対局で使えない開始局面は待機画面の表示にだけ反映し、サーバーへ送らない", () => {
            const { connection, result } = joinAndWait("b");

            act(() => {
                result.current.handleUpdateStartSfen("4k4/9/9/9/9/9/9/9/4K4 b - 1");
                result.current.handleUpdateStartSfen("4k4/9/9/9/9/9/9/9/4K4 b 19P 1");
                result.current.handleUpdateStartSfen("9/9/9/9/9/9/9/9/4K4 b G 1");
            });

            expect(result.current).toMatchObject({
                localStartSfen: "9/9/9/9/9/9/9/9/4K4 b G 1",
                appliedStartSfen: "startpos",
            });
            expect(connection.client.updateSettings).toHaveBeenCalledExactlyOnceWith({
                startSfen: "4k4/9/9/9/9/9/9/9/4K4 b - 1",
            });
        });

        function waitingWith(startSfen: string): ServerMessage {
            const waiting = waitingSnapshot("b");
            if (waiting.t !== "snapshot") throw new Error("unreachable");
            return {
                ...waiting,
                payload: {
                    ...waiting.payload,
                    eventId: 2,
                    settings: { ...SETTINGS, startSfen },
                },
            };
        }

        it.each([
            ["受理された局面と同じなら、選択中の局面も合わせる", null, "handicap:rook"],
            ["まだ送っていない入力なら残す", "9/9 b", "9/9 b"],
        ])(
            "待機中の snapshot の開始局面を今の開始局面にし、選択中の局面は、%s",
            (_label, unsent, expected) => {
                const { connection, result } = joinAndWait("b");

                act(() => {
                    result.current.handleUpdateStartSfen("handicap:bishop");
                    connection.emit(settingsUpdated(1, "handicap:bishop"));
                    connection.emitPong();
                    if (unsent !== null) result.current.handleUpdateStartSfen(unsent);
                    connection.emit(waitingWith("handicap:rook"));
                });

                expect(result.current).toMatchObject({
                    localStartSfen: expected,
                    appliedStartSfen: "handicap:rook",
                });
            },
        );

        it("切れている間は再接続中とし、選んだ開始局面を反映しない。今の状態が届いたら操作できる", () => {
            const { connection, result } = joinAndWait("b");

            act(() => connection.emitStatus("reconnecting"));
            expect(result.current).toMatchObject({ joined: true, reconnecting: true });
            act(() => result.current.handleUpdateStartSfen("handicap:rook"));
            expect(result.current).toMatchObject({
                localStartSfen: "startpos",
                appliedStartSfen: "startpos",
            });
            expect(connection.client.updateSettings).not.toHaveBeenCalled();

            act(() => connection.emitStatus("connected"));
            expect(result.current.reconnecting).toBe(true);
            act(() => connection.emit(waitingSnapshot("b")));
            expect(result.current.reconnecting).toBe(false);
        });

        it.each([
            ["届いていなければ送り直す", "startpos", 2, "handicap:bishop"],
            ["届いていれば送り直さない", "handicap:bishop", 1, "handicap:bishop"],
            ["別の変更があれば、そちらに合わせる", "handicap:rook", 1, "handicap:rook"],
        ])(
            "開始局面を送った直後に切れたら、つなぎ直した後の状態を見て、%s",
            (_label, serverSfen, sends, selected) => {
                const { connection, result } = joinAndWait("b");
                act(() => result.current.handleUpdateStartSfen("handicap:bishop"));
                act(() => connection.emitStatus("reconnecting"));
                act(() => connection.emit(waitingWith(serverSfen)));

                expect(connection.client.updateSettings).toHaveBeenCalledTimes(sends);
                expect(result.current).toMatchObject({
                    localStartSfen: selected,
                    appliedStartSfen: serverSfen,
                });
            },
        );

        it("画面を離れた後に呼ばれた参加は、接続を作らない", () => {
            const { result, unmount } = renderHook(() =>
                useRoomConnection({ roomId: "room-1", initialName: "Alice" }),
            );
            const { handleJoin } = result.current;
            unmount();
            act(() => handleJoin("b"));
            expect(mockCreateRoomClient).not.toHaveBeenCalled();
        });

        it("別の部屋へ移った後に呼ばれた前の部屋の参加は、接続を作らない", () => {
            const { result, rerender } = renderHook(
                ({ roomId }) => useRoomConnection({ roomId, initialName: "Alice" }),
                { initialProps: { roomId: "room-1" } },
            );
            const { handleJoin } = result.current;
            rerender({ roomId: "room-2" });
            act(() => handleJoin("b"));
            expect(mockCreateRoomClient).not.toHaveBeenCalled();
        });

        describe("参加の返事が届かなかったとき", () => {
            const ROOM_FULL = { v: 1, t: "error", payload: { code: "ROOM_FULL", message: "" } };
            const TAKEN = { b: { name: "Alice" }, w: null };

            function openRoom(props: Partial<Parameters<typeof useRoomConnection>[0]> = {}) {
                const connection = createMockClient();
                mockCreateRoomClient.mockReturnValue(connection.client);
                const onSeatsChanged = vi.fn();
                const { result, unmount } = renderHook(() =>
                    useRoomConnection({
                        roomId: "room-1",
                        initialName: "Alice",
                        onSeatsChanged,
                        ...props,
                    }),
                );
                const open = () =>
                    act(() => mockCreateRoomClient.mock.lastCall?.[0].onOpen({ reconnect: false }));
                return {
                    connection,
                    result,
                    unmount,
                    open,
                    onSeatsChanged,
                    joinAndOpen: (seat: "b" | "w") => {
                        act(() => result.current.handleJoin(seat));
                        open();
                    },
                    giveUp: () =>
                        act(() => {
                            connection.client.getStatus.mockReturnValue("disconnected");
                            mockCreateRoomClient.mock.lastCall?.[0].onReconnect();
                        }),
                    lastJoin: () => connection.client.join.mock.lastCall?.[0],
                };
            }

            it("つなぎ直しても、つなぎ直しを諦めてから押し直しても、同じ joinId を送る", () => {
                const { connection, result, open, joinAndOpen, giveUp, lastJoin } = openRoom();
                joinAndOpen("b");
                const { joinId } = lastJoin();
                expect(joinId).toEqual(expect.any(String));
                act(() => connection.emitStatus("reconnecting"));
                open();
                expect(connection.client.join).toHaveBeenCalledTimes(2);
                expect(lastJoin().joinId).toBe(joinId);

                giveUp();
                expect(result.current).toMatchObject({
                    isJoining: false,
                    connectionLost: false,
                    unansweredSeats: ["b"],
                });
                joinAndOpen("b");
                expect(connection.client.join).toHaveBeenCalledTimes(3);
                expect(lastJoin().joinId).toBe(joinId);
            });

            it("保存領域に書けなくても、画面を開いている間は同じ joinId で押し直せる", () => {
                const blocked = () => {
                    throw new Error("blocked");
                };
                vi.stubGlobal("sessionStorage", {
                    getItem: blocked,
                    setItem: blocked,
                    removeItem: blocked,
                });
                try {
                    const { connection, joinAndOpen, giveUp, lastJoin } = openRoom({
                        roomId: "room-blocked",
                    });
                    joinAndOpen("b");
                    const { joinId } = lastJoin();
                    giveUp();
                    joinAndOpen("b");
                    expect(connection.client.join).toHaveBeenCalledTimes(2);
                    expect(lastJoin().joinId).toBe(joinId);
                } finally {
                    vi.unstubAllGlobals();
                }
            });

            it("別の席と別の部屋には、別の joinId を送る", () => {
                const first = openRoom();
                first.joinAndOpen("b");
                const { joinId } = first.lastJoin();
                first.giveUp();
                first.joinAndOpen("w");
                expect(first.lastJoin()).toMatchObject({ seat: "w", joinId: expect.any(String) });
                expect(first.lastJoin().joinId).not.toBe(joinId);
                first.unmount();

                const second = openRoom({ roomId: "room-2", roomPlayers: TAKEN });
                expect(second.result.current).toMatchObject({
                    isJoining: false,
                    unansweredSeats: [],
                });
                second.joinAndOpen("b");
                expect(second.lastJoin().joinId).not.toBe(joinId);
            });

            it("再読み込みしたら、確保されていた席へ、同じ joinId と登録済みの名前で戻る", () => {
                const before = openRoom();
                before.joinAndOpen("b");
                const { joinId } = before.lastJoin();
                before.unmount();

                const { connection, result, open, lastJoin } = openRoom({
                    initialName: "",
                    roomPlayers: TAKEN,
                });
                expect(result.current).toMatchObject({ isJoining: true, joinSeat: "b" });
                open();
                expect(lastJoin()).toEqual({
                    seat: "b",
                    name: "Alice",
                    joinId,
                    returnOnly: true,
                });
                act(() => {
                    connection.emit({
                        v: 1,
                        t: "joined",
                        payload: {
                            roomId: "room-1",
                            seat: "b",
                            youAre: "player",
                            resumeToken: "token-1",
                        },
                    });
                    connection.emit(waitingSnapshot("b"));
                });
                expect(result.current).toMatchObject({ joined: true, unansweredSeats: [] });
            });

            it.each([
                ["席が空いたままなら", { roomPlayers: { b: null, w: null } }],
                ["終局していたら", { roomPlayers: TAKEN, roomStatus: "finished" as const }],
            ])("再読み込みしたとき、%s、自動では参加しない", (_label, props) => {
                const before = openRoom();
                before.joinAndOpen("b");
                const { joinId } = before.lastJoin();
                before.unmount();
                mockCreateRoomClient.mockClear();

                const { joinAndOpen, lastJoin } = openRoom(props);
                expect(mockCreateRoomClient).not.toHaveBeenCalled();
                joinAndOpen("b");
                expect(lastJoin().joinId).toBe(joinId);
            });

            it("部屋が待機中なら、確保されていた席へは、画面が見えるまで戻らない", () => {
                const before = openRoom();
                before.joinAndOpen("b");
                before.unmount();
                const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
                const { connection, result, open } = openRoom({ roomPlayers: TAKEN });
                const { isIdle } = mockCreateRoomClient.mock.lastCall?.[0] ?? {};
                expect(isIdle()).toBe(true);
                act(() => vi.advanceTimersByTime(60_000));
                expect(result.current).toMatchObject({ isJoining: true, joinError: null });

                hidden.mockReturnValue(false);
                act(() => void document.dispatchEvent(new Event("visibilitychange")));
                expect(connection.client.wake).toHaveBeenCalledOnce();
                expect(isIdle()).toBe(false);
                open();
                expect(connection.client.join).toHaveBeenCalledOnce();
                hidden.mockRestore();
            });

            it("部屋が対局中なら、画面が見えなくても、確保されていた席へ戻る", () => {
                const before = openRoom();
                before.joinAndOpen("b");
                before.unmount();
                const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
                const { connection, open } = openRoom({
                    roomPlayers: TAKEN,
                    roomStatus: "playing",
                });
                const { isIdle } = mockCreateRoomClient.mock.lastCall?.[0] ?? {};
                expect(isIdle()).toBe(false);
                open();
                expect(connection.client.join).toHaveBeenCalledOnce();
                expect(isIdle()).toBe(false);
                hidden.mockRestore();
            });

            describe("そのまま観戦を押したとき", () => {
                const joinedAs = (seat: "b" | "s") => ({
                    v: 1,
                    t: "joined",
                    payload: {
                        roomId: "room-1",
                        seat,
                        youAre: seat === "s" ? "spectator" : "player",
                        ...(seat === "b" && { resumeToken: "token-1" }),
                    },
                });
                function snapshotOf(
                    status: "waiting" | "playing" | "finished",
                    black: string | null = "Alice",
                ) {
                    const base = waitingSnapshot("b");
                    if (base.t !== "snapshot") throw new Error("unreachable");
                    const player = (name: string) => ({ name, online: true });
                    const b = black === null ? null : player(black);
                    return {
                        ...base,
                        payload: { ...base.payload, status, players: { b, w: player("Bob") } },
                    };
                }

                /** 先手の参加の返事が届かないまま切れた後、「観戦」でつながったところ */
                function watchAfterLostReply() {
                    const room = openRoom();
                    room.joinAndOpen("b");
                    const { joinId } = room.lastJoin();
                    room.giveUp();
                    act(() => room.result.current.setJoinName("Carol"));
                    act(() => room.result.current.handleJoin("s"));
                    room.open();
                    expect(room.lastJoin()).toEqual({ seat: "s", name: "Carol" });
                    act(() => room.connection.emit(joinedAs("s")));
                    expect(room.result.current).toMatchObject({ joined: false, isJoining: true });
                    return { ...room, joinId };
                }

                it("席が確保されて対局が始まっていれば、観戦を始めずに、同じ joinId で席へ戻る", () => {
                    const { connection, result, open, lastJoin, joinId } = watchAfterLostReply();
                    act(() => connection.emit(snapshotOf("playing")));
                    expect(result.current).toMatchObject({
                        snapshot: null,
                        gamePhase: "waiting",
                        isJoining: true,
                        joinSeat: "b",
                    });
                    open();
                    expect(lastJoin()).toEqual({
                        seat: "b",
                        name: "Alice",
                        joinId,
                        returnOnly: true,
                    });
                    act(() => {
                        connection.emit(joinedAs("b"));
                        connection.emit(snapshotOf("playing"));
                    });
                    expect(result.current).toMatchObject({
                        gamePhase: "playing",
                        joinSeat: "b",
                        unansweredSeats: [],
                    });
                });

                it("席へ戻る途中で切れたら、観戦にせずに参加フォームへ戻し、もう一度押しても席を確かめる", () => {
                    const { connection, result, open, giveUp, lastJoin, joinId } =
                        watchAfterLostReply();
                    act(() => connection.emit(snapshotOf("playing")));
                    giveUp();
                    expect(result.current).toMatchObject({
                        snapshot: null,
                        joined: false,
                        gamePhase: "waiting",
                        isJoining: false,
                        unansweredSeats: ["b"],
                    });
                    act(() => result.current.handleJoin("s"));
                    open();
                    act(() => connection.emit(snapshotOf("playing")));
                    expect(result.current.gamePhase).toBe("waiting");
                    open();
                    expect(lastJoin()).toMatchObject({ seat: "b", joinId });
                });

                it("待機中の部屋の席へは、画面が見えるまで戻らない", () => {
                    const { connection } = watchAfterLostReply();
                    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
                    act(() => connection.emit(snapshotOf("waiting")));
                    expect(mockCreateRoomClient.mock.lastCall?.[0].isIdle()).toBe(true);
                    hidden.mockRestore();
                });

                it("ほかの人の席だと分かったら、joinId を捨てて、押したとおり観戦する", () => {
                    const { connection, result, open, lastJoin } = watchAfterLostReply();
                    act(() => connection.emit(snapshotOf("playing", "Dave")));
                    open();
                    act(() => connection.emit(ROOM_FULL));
                    expect(result.current).toMatchObject({
                        isJoining: true,
                        joinSeat: "s",
                        joinError: null,
                        unansweredSeats: [],
                    });
                    open();
                    expect(lastJoin()).toEqual({ seat: "s", name: "Carol" });
                    act(() => connection.emit(snapshotOf("playing", "Dave")));
                    expect(result.current).toMatchObject({ gamePhase: "playing", joinSeat: "s" });
                });

                it.each([
                    ["席が空いていれば", snapshotOf("playing", null)],
                    ["終局していれば", snapshotOf("finished")],
                ])("%s、joinId を捨てて、そのまま観戦する", (_label, message) => {
                    const { connection, result, unmount } = watchAfterLostReply();
                    const connections = mockCreateRoomClient.mock.calls.length;
                    act(() => connection.emit(message));
                    expect(mockCreateRoomClient).toHaveBeenCalledTimes(connections);
                    expect(result.current).toMatchObject({
                        gamePhase: "playing",
                        joinSeat: "s",
                        unansweredSeats: [],
                    });
                    unmount();
                    mockCreateRoomClient.mockClear();
                    openRoom({ roomPlayers: TAKEN });
                    expect(mockCreateRoomClient).not.toHaveBeenCalled();
                });
            });

            it("ほかの人の席だと分かったら joinId を捨て、再読み込みでも参加し直さない", () => {
                const before = openRoom();
                before.joinAndOpen("b");
                const { joinId } = before.lastJoin();
                act(() => before.connection.emit(ROOM_FULL));
                expect(before.result.current.unansweredSeats).toEqual([]);
                expect(before.onSeatsChanged).toHaveBeenCalledOnce();
                before.joinAndOpen("b");
                expect(before.lastJoin().joinId).toEqual(expect.any(String));
                expect(before.lastJoin().joinId).not.toBe(joinId);
                act(() => before.connection.emit(ROOM_FULL));
                before.unmount();
                mockCreateRoomClient.mockClear();

                openRoom({ roomPlayers: TAKEN });
                expect(mockCreateRoomClient).not.toHaveBeenCalled();
            });
        });

        it("joined を受け取った後と観戦では joinId を送らない", () => {
            const { connection, result, reopen } = joinAndWait("b", { resumeToken: null });
            expect(result.current.unansweredSeats).toEqual([]);
            reopen(false);
            expect(connection.client.join.mock.lastCall?.[0]).not.toHaveProperty("joinId");

            const spectator = joinAndWait("s");
            expect(spectator.connection.client.join.mock.lastCall?.[0]).not.toHaveProperty(
                "joinId",
            );
        });

        it("席を離れると、left が届いてから保存した席を消し、参加前の画面へ戻す", () => {
            const { connection, result, onSeatsChanged } = joinAndWait("b");
            act(() => result.current.handleLeave());
            expect(connection.client.leave).toHaveBeenCalledOnce();
            expect(result.current).toMatchObject({ joined: true, leaveState: "leaving" });
            expect(mockRemoveStoredSeat).not.toHaveBeenCalled();

            act(() => connection.emit({ v: 1, t: "left" }));
            expect(result.current).toMatchObject({
                joined: false,
                client: null,
                joinError: null,
                connectionLost: false,
                leaveState: "idle",
            });
            expect(connection.client.disconnect).toHaveBeenCalledOnce();
            expect(mockRemoveStoredResumeToken).toHaveBeenCalledWith("room-1");
            expect(mockRemoveStoredSeat).toHaveBeenCalledWith("room-1");
            expect(onSeatsChanged).toHaveBeenCalledOnce();
        });

        it("席を離れる要求に 5 秒応答が無ければ、席を残したまま失敗にし、押し直せる", () => {
            const { connection, result } = joinAndWait("b");
            act(() => result.current.handleLeave());
            act(() => vi.advanceTimersByTime(5_000));
            expect(result.current).toMatchObject({ joined: true, leaveState: "failed" });
            expect(mockRemoveStoredSeat).not.toHaveBeenCalled();

            act(() => result.current.handleLeave());
            expect(result.current.leaveState).toBe("leaving");
            expect(connection.client.leave).toHaveBeenCalledTimes(2);
        });

        it("席を離れられなかった知らせは 5 秒で消し、待っている案内に戻す", () => {
            const { result } = joinAndWait("b");
            act(() => result.current.handleLeave());
            act(() => vi.advanceTimersByTime(5_000));
            expect(result.current.leaveState).toBe("failed");
            act(() => vi.advanceTimersByTime(5_000));
            expect(result.current).toMatchObject({ joined: true, leaveState: "idle" });
        });

        it("席を離れるのと行き違いに対局が始まったら、対局画面を開き、失敗にしない", () => {
            const { connection, result } = joinAndWait("b");
            act(() => result.current.handleLeave());
            act(() => connection.emit(gameStart(1)));
            act(() => vi.advanceTimersByTime(5_000));
            expect(result.current).toMatchObject({ gamePhase: "playing", leaveState: "idle" });
            expect(mockRemoveStoredSeat).not.toHaveBeenCalled();
        });

        it("left が届く前に切れ、席へ戻るのを拒まれたら、離れたものとして扱う", () => {
            const { connection, result } = joinAndWait("b");
            act(() => result.current.handleLeave());
            act(() =>
                connection.emit({
                    v: 1,
                    t: "error",
                    payload: { code: "INVALID_TOKEN", message: "" },
                }),
            );
            expect(result.current).toMatchObject({
                joined: false,
                joinError: null,
                connectionLost: false,
            });
            expect(mockRemoveStoredSeat).toHaveBeenCalledWith("room-1");
        });

        it("別のタブで離れて着き直した席は、残った接続で奪わず、保存も消さない", () => {
            const { connection, result, options, reopen, onSeatsChanged } = joinAndWait("b");
            mockGetStoredResumeToken.mockReturnValue("token-2");
            mockGetStoredSeat.mockReturnValue("w");
            expect(options().getResumeToken()).toBeNull();

            reopen(false);
            expect(result.current).toMatchObject({
                joined: false,
                connectionLost: false,
                joinError: "別のタブで席を離れたため、参加前の画面に戻りました",
            });
            expect(connection.client.join).toHaveBeenCalledOnce();
            expect(mockRemoveStoredResumeToken).not.toHaveBeenCalled();
            expect(mockRemoveStoredSeat).not.toHaveBeenCalled();
            expect(onSeatsChanged).toHaveBeenCalledOnce();
        });

        it("対局中に別のタブが反対の席に着いても、自分の席のトークンで戻る", () => {
            const { connection, options } = joinAndWait("b");
            act(() => connection.emit(gameStart(1)));
            mockGetStoredResumeToken.mockReturnValue("token-of-white");
            mockGetStoredSeat.mockReturnValue("w");
            expect(options().getResumeToken()).toBe("token-1");
        });

        it("画面を見ていない間は待機中の接続を休ませ、戻ったら起こす。対局が始まったら休ませない", () => {
            const { connection, options } = joinAndWait("b");
            const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
            expect(options().isIdle()).toBe(true);
            document.dispatchEvent(new Event("visibilitychange"));
            expect(connection.client.wake).not.toHaveBeenCalled();

            hidden.mockReturnValue(false);
            document.dispatchEvent(new Event("visibilitychange"));
            expect(connection.client.wake).toHaveBeenCalledOnce();
            expect(options().isIdle()).toBe(false);

            hidden.mockReturnValue(true);
            act(() => connection.emit(gameStart(1)));
            expect(options().isIdle()).toBe(false);
            hidden.mockRestore();
        });

        it("参加を押した直後に画面を隠しても参加は送り、送った後は休ませる", () => {
            const connection = createMockClient();
            mockCreateRoomClient.mockReturnValue(connection.client);
            const { result } = renderHook(() =>
                useRoomConnection({ roomId: "room-1", initialName: "Alice" }),
            );
            act(() => result.current.handleJoin("b"));
            const options = mockCreateRoomClient.mock.lastCall?.[0];
            const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
            expect(options.isIdle()).toBe(false);
            act(() => options.onOpen({ reconnect: false }));
            expect(connection.client.join).toHaveBeenCalledOnce();
            expect(options.isIdle()).toBe(true);
            hidden.mockRestore();
        });

        it("画面を見ているのに自分が離席と届いたら、すぐ在席を知らせる", () => {
            const { connection } = joinAndWait("b");
            const away = waitingSnapshot("b");
            if (away.t !== "snapshot") throw new Error("unreachable");
            act(() =>
                connection.emit({
                    ...away,
                    payload: {
                        ...away.payload,
                        players: { b: { name: "Alice", online: false }, w: null },
                    },
                }),
            );
            expect(connection.client.ping).toHaveBeenCalledOnce();
        });

        it("選んだ席が先に埋まっていたら、参加前の画面で席の情報を取り直させる", () => {
            const { connection, onSeatsChanged } = joinAndWait("s");
            act(() =>
                connection.emit({ v: 1, t: "error", payload: { code: "ROOM_FULL", message: "" } }),
            );
            expect(onSeatsChanged).toHaveBeenCalledOnce();
        });

        it("対局開始の後は購読をやめ、続くメッセージを対局画面に残す", () => {
            const { connection, result } = joinAndWait("b");

            act(() => {
                connection.emit(gameStart(1));
                connection.emit(settingsUpdated(2, "handicap:rook"));
            });

            expect(result.current.localStartSfen).toBe("startpos");
            expect(result.current.snapshot).toMatchObject({ eventId: 1, sfen: STARTPOS_SFEN });
        });

        describe("game_start の開始局面を解釈できないとき", () => {
            const UNKNOWN_PRESET = { startSfen: "handicap:unknown" };
            const playingSnapshot: ServerMessage = {
                v: 1,
                t: "snapshot",
                payload: {
                    eventId: 3,
                    status: "playing",
                    sfen: "4k4/9/9/9/9/9/9/9/4K4 w - 1",
                    moves: [],
                    turn: "w",
                    clock: {
                        b: { remainMs: 600_000 },
                        w: { remainMs: 600_000 },
                        running: "w",
                        lastTickTs: 5_000,
                    },
                    passRights: null,
                    players: {
                        b: { name: "Alice", online: true },
                        w: { name: "Bob", online: true },
                    },
                    spectators: 2,
                    settings: { ...SETTINGS, ...UNKNOWN_PRESET },
                },
            };

            it("対局者は古い局面で開かず、resume で取り直した snapshot から開く", () => {
                const { connection, result } = joinAndWait("b");
                mockGetStoredResumeToken.mockReturnValue("token-1");

                act(() => {
                    connection.emit(settingsUpdated(1, UNKNOWN_PRESET.startSfen));
                    connection.emit(gameStart(2, UNKNOWN_PRESET));
                });

                expect(result.current.gamePhase).toBe("waiting");
                expect(connection.client.resume).toHaveBeenCalledWith({
                    resumeToken: "token-1",
                    lastEventId: 0,
                });

                act(() => {
                    connection.emit(playingSnapshot);
                });

                expect(result.current.gamePhase).toBe("playing");
                expect(result.current.snapshot).toEqual(playingSnapshot.payload);
            });

            it("取り直しの resume が INVALID_TOKEN で拒まれたら、保存済みの席とトークンを捨てる", () => {
                const { connection, result } = joinAndWait("b");
                mockGetStoredResumeToken.mockReturnValue("token-1");

                act(() => {
                    connection.emit(gameStart(2, UNKNOWN_PRESET));
                    connection.emit({
                        v: 1,
                        t: "error",
                        payload: { code: "INVALID_TOKEN", message: "" },
                    });
                });

                expect(mockRemoveStoredResumeToken).toHaveBeenCalledWith("room-1");
                expect(mockRemoveStoredSeat).toHaveBeenCalledWith("room-1");
                expect(result.current).toMatchObject({ joined: false, connectionLost: false });
            });

            it("観戦者は参加し直して取り直した snapshot から開く", () => {
                const { connection, result } = joinAndWait("s");
                connection.client.join.mockClear();

                act(() => {
                    connection.emit(gameStart(2, UNKNOWN_PRESET));
                });

                expect(result.current.gamePhase).toBe("waiting");
                expect(connection.client.join).toHaveBeenCalledWith({ seat: "s", name: "Alice" });
                expect(connection.client.resume).not.toHaveBeenCalled();

                act(() => {
                    connection.emit(playingSnapshot);
                });

                expect(result.current.gamePhase).toBe("playing");
                expect(result.current.snapshot).toEqual(playingSnapshot.payload);
            });

            it("snapshot を待つ間に接続し直したら、対局者は RoomClient の resume が返す snapshot を待ち、重ねて求めない", () => {
                const { connection, result, reopen } = joinAndWait("b");
                mockGetStoredResumeToken.mockReturnValue("token-1");
                act(() => {
                    connection.emit(gameStart(2, UNKNOWN_PRESET));
                });
                expect(connection.client.resume).toHaveBeenCalledTimes(1);

                reopen(true);

                expect(connection.client.resume).toHaveBeenCalledTimes(1);

                // 差分として届く指し手では開かず、snapshot が届いてから開く
                act(() => {
                    connection.emit({
                        v: 1,
                        t: "event",
                        payload: {
                            kind: "move",
                            eventId: 3,
                            serverTs: 6_000,
                            usi: "5a5b",
                            turn: "b",
                            clock: playingSnapshot.payload.clock,
                            passRights: null,
                        },
                    });
                });
                expect(result.current.gamePhase).toBe("waiting");
                act(() => {
                    connection.emit(playingSnapshot);
                });
                expect(result.current.gamePhase).toBe("playing");
                expect(result.current.snapshot).toEqual(playingSnapshot.payload);
            });

            it("snapshot を待つ間に接続し直したら、観戦者は参加し直す", () => {
                const { connection, reopen } = joinAndWait("s");
                connection.client.join.mockClear();
                act(() => {
                    connection.emit(gameStart(2, UNKNOWN_PRESET));
                });
                expect(connection.client.join).toHaveBeenCalledTimes(1);

                // 観戦者は resume できないので、RoomClient は新規の接続として開く
                reopen(false);

                expect(connection.client.join).toHaveBeenCalledTimes(2);
                expect(connection.client.join).toHaveBeenLastCalledWith({
                    seat: "s",
                    name: "Alice",
                });
            });

            it("snapshot から盤面を開いた後の再接続では、snapshot を求め直さない", () => {
                const { connection, reopen } = joinAndWait("b");
                mockGetStoredResumeToken.mockReturnValue("token-1");
                act(() => {
                    connection.emit(gameStart(2, UNKNOWN_PRESET));
                    connection.emit(playingSnapshot);
                });
                expect(connection.client.resume).toHaveBeenCalledTimes(1);

                reopen(true);

                expect(connection.client.resume).toHaveBeenCalledTimes(1);
            });

            it("snapshot が届かないまま時間が過ぎたら、盤面を開かずに再読み込みを案内する", () => {
                const { connection, result, reopen } = joinAndWait("b");
                mockGetStoredResumeToken.mockReturnValue("token-1");
                mockGetStoredSeat.mockReturnValue("b");
                act(() => {
                    connection.emit(gameStart(2, UNKNOWN_PRESET));
                });

                act(() => {
                    vi.advanceTimersByTime(10_000);
                });
                // 接続し直しても、待つ時間は延びない
                reopen(true);
                expect(result.current.joinError).toBeNull();
                act(() => {
                    vi.advanceTimersByTime(5_000);
                });

                expect(result.current.gamePhase).toBe("waiting");
                expect(result.current.joinError).toBe(
                    "同期エラーが発生しました。ページを再読み込みしてください",
                );
                expect(result.current).toMatchObject({
                    joined: false,
                    connectionLost: true,
                    snapshot: null,
                });
                expect(connection.client.disconnect).toHaveBeenCalled();
            });

            it("時間内に snapshot が届けば、その後に時間が過ぎても案内を出さない", () => {
                const { connection, result } = joinAndWait("b");
                mockGetStoredResumeToken.mockReturnValue("token-1");
                act(() => {
                    connection.emit(gameStart(2, UNKNOWN_PRESET));
                    connection.emit(playingSnapshot);
                });

                act(() => {
                    vi.advanceTimersByTime(60_000);
                });

                expect(result.current.gamePhase).toBe("playing");
                expect(result.current.joinError).toBeNull();
                expect(connection.client.disconnect).not.toHaveBeenCalled();
            });

            it("取り直す手段が無ければ、盤面を開かずに再読み込みを案内する", () => {
                const { connection, result } = joinAndWait("b", { resumeToken: null });

                act(() => {
                    connection.emit(gameStart(2, UNKNOWN_PRESET));
                });

                expect(result.current.gamePhase).toBe("waiting");
                expect(result.current.joinError).toBe(
                    "同期エラーが発生しました。ページを再読み込みしてください",
                );
                expect(connection.client.disconnect).toHaveBeenCalled();
            });
        });
    });

    describe("待機中に再読み込みした対局者が対局開始を迎える", () => {
        /** 保存済みの席とトークンで復帰し、待機中の snapshot を受け取った状態にする */
        function resumeAndWait(seat: "b" | "w", startSfen = "startpos") {
            const connection = createMockClient();
            let onOpen: ((event: { reconnect: boolean }) => void) | undefined;
            mockGetStoredResumeToken.mockReturnValue("token-1");
            mockGetStoredSeat.mockReturnValue(seat);
            mockCreateRoomClient.mockImplementation((options) => {
                onOpen = options.onOpen;
                return connection.client;
            });
            const { result } = renderHook(() => useRoomConnection({ roomId: "room-1" }));
            const waiting = waitingSnapshot(seat);
            if (waiting.t !== "snapshot") throw new Error("unreachable");
            act(() => {
                onOpen?.({ reconnect: false });
                connection.emit({
                    ...waiting,
                    payload: {
                        ...waiting.payload,
                        eventId: 1,
                        settings: { ...SETTINGS, startSfen },
                    },
                });
            });
            expect(result.current).toMatchObject({ joined: true, gamePhase: "waiting" });
            return { connection, result };
        }

        it("相手が参加して game_start が届いたら、対局画面を開く", () => {
            const { connection, result } = resumeAndWait("b");

            act(() => {
                connection.emit(gameStart(2));
            });

            expect(result.current.gamePhase).toBe("playing");
            expect(result.current.snapshot).toMatchObject({
                eventId: 2,
                status: "playing",
                sfen: STARTPOS_SFEN,
                turn: "b",
                clock: { running: "b", lastTickTs: 5_000 },
                players: { b: { name: "Alice" }, w: { name: "Bob" } },
            });
        });

        it("再読み込みの前に変更した開始局面で開く", () => {
            const { connection, result } = resumeAndWait("b", "handicap:bishop");

            act(() => {
                connection.emit(gameStart(2, { startSfen: "handicap:bishop" }));
            });

            expect(result.current.snapshot).toMatchObject({
                sfen: BISHOP_HANDICAP_SFEN,
                turn: "w",
                settings: { startSfen: "handicap:bishop" },
            });
        });

        it("再読み込みの後に変更された開始局面を待機画面に反映し、その局面で開く", () => {
            const { connection, result } = resumeAndWait("w");

            act(() => {
                connection.emit(settingsUpdated(2, WHITE_TO_MOVE_SFEN));
            });
            expect(result.current.localStartSfen).toBe(WHITE_TO_MOVE_SFEN);
            act(() => {
                connection.emit(gameStart(3, { startSfen: WHITE_TO_MOVE_SFEN }));
            });

            expect(result.current.gamePhase).toBe("playing");
            expect(result.current.snapshot).toMatchObject({
                eventId: 3,
                sfen: WHITE_TO_MOVE_SFEN,
                turn: "w",
            });
        });

        it("開始局面を解釈できない game_start では、resume で snapshot を取り直す", () => {
            const { connection, result } = resumeAndWait("b");
            connection.client.resume.mockClear();

            act(() => {
                connection.emit(gameStart(2, { startSfen: "handicap:unknown" }));
            });

            expect(result.current.gamePhase).toBe("waiting");
            expect(connection.client.resume).toHaveBeenCalledWith({
                resumeToken: "token-1",
                lastEventId: 0,
            });
        });

        it("待機中にサーバーがエラーを返したら、再読み込みで席へ戻れる状態にする", () => {
            const { connection, result } = resumeAndWait("b");

            act(() => {
                connection.emit({
                    v: 1,
                    t: "error",
                    payload: { code: "UNKNOWN", message: "" },
                });
            });

            expect(result.current.joinError).toBe("セッションが切れました。再度参加してください。");
            expect(result.current).toMatchObject({ joined: false, connectionLost: true });
            expect(mockRemoveStoredResumeToken).not.toHaveBeenCalled();
        });

        it.each(["INVALID_TOKEN", "ROOM_NOT_FOUND", "ROOM_EXPIRED"] as const)(
            "待機中に %s が返ったら、保存済みの席とトークンを捨てて参加フォームへ戻す",
            (code) => {
                const { connection, result } = resumeAndWait("b");

                act(() => {
                    connection.emit({ v: 1, t: "error", payload: { code, message: "" } });
                });

                expect(mockRemoveStoredResumeToken).toHaveBeenCalledWith("room-1");
                expect(mockRemoveStoredSeat).toHaveBeenCalledWith("room-1");
                expect(result.current).toMatchObject({ joined: false, connectionLost: false });
            },
        );

        it("resume がエラーで拒否されたら、参加フォームへ戻す", () => {
            const connection = createMockClient();
            mockGetStoredResumeToken.mockReturnValue("token-1");
            mockGetStoredSeat.mockReturnValue("b");
            mockCreateRoomClient.mockReturnValue(connection.client);
            const { result } = renderHook(() => useRoomConnection({ roomId: "room-1" }));

            act(() => {
                connection.emit({
                    v: 1,
                    t: "error",
                    payload: { code: "INVALID_TOKEN", message: "" },
                });
            });

            expect(result.current).toMatchObject({
                joined: false,
                connectionLost: false,
                isJoining: false,
                joinError: "セッションが切れました。再度参加してください。",
            });
            expect(mockRemoveStoredResumeToken).toHaveBeenCalledWith("room-1");
            expect(mockRemoveStoredSeat).toHaveBeenCalledWith("room-1");
        });

        it.each([
            ["waiting", true],
            ["playing", false],
        ] as const)(
            "画面を見ていないまま席へ戻るとき、部屋が %s なら接続を休ませるか: %s",
            (roomStatus, idle) => {
                mockGetStoredResumeToken.mockReturnValue("token-1");
                mockGetStoredSeat.mockReturnValue("b");
                mockCreateRoomClient.mockReturnValue(createMockClient().client);
                const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
                renderHook(() => useRoomConnection({ roomId: "room-1", roomStatus }));
                expect(mockCreateRoomClient.mock.lastCall?.[0].isIdle()).toBe(idle);
                hidden.mockRestore();
            },
        );

        it("画面を見ていない間は復帰を時間切れにせず、戻ってから待ち始める", () => {
            const connection = createMockClient();
            mockGetStoredResumeToken.mockReturnValue("token-1");
            mockGetStoredSeat.mockReturnValue("b");
            mockCreateRoomClient.mockReturnValue(connection.client);
            const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
            const { result } = renderHook(() => useRoomConnection({ roomId: "room-1" }));

            act(() => vi.advanceTimersByTime(60_000));
            expect(result.current).toMatchObject({ isJoining: true, joinError: null });

            hidden.mockReturnValue(false);
            act(() => void document.dispatchEvent(new Event("visibilitychange")));
            expect(connection.client.wake).toHaveBeenCalledOnce();
            act(() => vi.advanceTimersByTime(4_999));
            expect(result.current.joinError).toBeNull();
            act(() => vi.advanceTimersByTime(1));
            expect(result.current.joinError).not.toBeNull();
            hidden.mockRestore();
        });

        it("resume に応答が無いまま時間切れになっても、保存済みの席とトークンは残す", () => {
            const connection = createMockClient();
            mockGetStoredResumeToken.mockReturnValue("token-1");
            mockGetStoredSeat.mockReturnValue("b");
            mockCreateRoomClient.mockReturnValue(connection.client);
            const { result } = renderHook(() => useRoomConnection({ roomId: "room-1" }));

            act(() => {
                vi.advanceTimersByTime(5_000);
            });

            expect(result.current.joinError).toBe(
                "接続がタイムアウトしました。再度参加してください。",
            );
            expect(mockRemoveStoredResumeToken).not.toHaveBeenCalled();
            expect(mockRemoveStoredSeat).not.toHaveBeenCalled();
        });
    });
});
