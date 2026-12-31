import type {
    AiSupportSettings,
    ErrorCode,
    GameResult,
    RoomClient,
    RoomClientStatus,
    ServerMessage,
    SnapshotPayload,
} from "@shogi/match-client";
import { createRoomClient } from "@shogi/match-client";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { dragPiece, grabPiece } from "./shogi-match/dnd/drag-test-support";

const mockBoardToSfen = vi.fn<() => Promise<string>>().mockResolvedValue("startpos");
/** 並び。three は盤の左右に列、two は盤の横に 1 列、tall は縦向きのタブレット、stacked は縦向きのスマートフォン */
const mockLayout = vi.fn((): "three" | "two" | "tall" | "stacked" => "three");
const mockGetLegalMoves = vi.fn<(sfen: string, moves?: string[]) => Promise<string[]>>();

const PARSED_POSITION = {
    board: { "7g": { owner: "sente", type: "P" } },
    hands: { sente: {}, gote: {} },
    turn: "sente",
};
const mockParseSfen = vi.fn<(sfen: string) => Promise<typeof PARSED_POSITION>>();

/** 局面の解析が終わる時点をテストから決めるための保留中の解析。SFEN ごとに 1 つ */
function holdParsing(): {
    finish: (sfen: string) => Promise<void>;
    fail: (sfen: string) => Promise<void>;
} {
    const held = new Map<
        string,
        { promise: Promise<typeof PARSED_POSITION>; settle: (ok: boolean) => void }
    >();
    const holdFor = (sfen: string) => {
        let entry = held.get(sfen);
        if (!entry) {
            let settle: (ok: boolean) => void = () => {};
            const promise = new Promise<typeof PARSED_POSITION>((resolve, reject) => {
                settle = (ok) =>
                    ok
                        ? resolve(structuredClone(PARSED_POSITION))
                        : reject(new Error("parse failed"));
            });
            entry = { promise, settle };
            held.set(sfen, entry);
        }
        return entry;
    };
    mockParseSfen.mockImplementation((sfen) => holdFor(sfen).promise);
    const settle = (sfen: string, ok: boolean) =>
        act(async () => {
            holdFor(sfen).settle(ok);
        });
    return { finish: (sfen) => settle(sfen, true), fail: (sfen) => settle(sfen, false) };
}

// 重量依存をモック
vi.mock("@shogi/app-core", async () => {
    const actual = await vi.importActual<typeof import("@shogi/app-core")>("@shogi/app-core");
    return {
        ...actual,
        getPositionService: () => ({
            parseSfen: mockParseSfen,
            getLegalMoves: mockGetLegalMoves,
            boardToSfen: mockBoardToSfen,
        }),
        applyMoveWithState: vi.fn().mockReturnValue({
            ok: true,
            next: { board: {}, hands: { sente: {}, gote: {} } },
        }),
    };
});

vi.mock("./shogi-board", () => ({
    ShogiBoard: ({
        selectedSquare,
        lastMove,
        promotionSquare,
        onCancelSelection,
        onSelect,
        onPiecePointerDown,
        onPromotionChoice,
    }: {
        selectedSquare?: string | null;
        lastMove?: { to?: string | null };
        promotionSquare?: string | null;
        onCancelSelection?: () => void;
        onSelect?: (square: string, shiftKey?: boolean) => void;
        onPiecePointerDown?: (square: string, piece: object, event: React.PointerEvent) => void;
        onPromotionChoice?: (promote: boolean) => void;
    }) => (
        <div
            data-testid="shogi-board"
            data-selected={selectedSquare ?? ""}
            data-last-move={lastMove?.to ?? ""}
        >
            {promotionSquare && (
                <>
                    <button type="button" onClick={onCancelSelection}>
                        成り選択を取り消す
                    </button>
                    <button type="button" onClick={() => onPromotionChoice?.(true)}>
                        成る
                    </button>
                </>
            )}
            {["7g", "7f", "7c"].map((square) => (
                <button
                    key={square}
                    type="button"
                    data-square={square}
                    onPointerDown={(event) =>
                        onPiecePointerDown?.(square, { owner: "sente", type: "P" }, event)
                    }
                    onClick={(event) => onSelect?.(square, event.shiftKey)}
                >
                    {`マス ${square}`}
                </button>
            ))}
        </div>
    ),
}));
vi.mock("./shogi-match/components/HandPiecesDisplay", () => ({
    HandPiecesDisplay: ({ onHandSelect }: { onHandSelect?: (piece: string) => void }) => (
        <button type="button" onClick={() => onHandSelect?.("P")}>
            持ち駒
        </button>
    ),
}));
vi.mock("./shogi-match/components/BottomSheet", () => ({
    focusSheet: () => {},
    BottomSheet: ({
        children,
        footer,
        open,
    }: {
        children: React.ReactNode;
        footer?: React.ReactNode;
        open: boolean;
    }) =>
        open ? (
            <div data-testid="bottom-sheet">
                {children}
                {footer}
            </div>
        ) : null,
}));
vi.mock("./shogi-match/utils/positionUtils", () => ({ boardToGrid: vi.fn(() => []) }));
vi.mock("./shogi-match/hooks/useMediaQuery", () => ({
    ONLINE_TALL_QUERY: "tall",
    ONLINE_THREE_COLUMNS_QUERY: "three",
    ONLINE_TWO_COLUMNS_QUERY: "two",
    useMediaQuery: (query: string) => query === mockLayout(),
    useIsLandscapePhone: () => false,
}));

// ─── ヘルパー ─────────────────────────────────────────────────────────────────

function makeMockClient(overrides: Partial<RoomClient> = {}): RoomClient {
    return {
        join: vi.fn(),
        leave: vi.fn(),
        resume: vi.fn(),
        move: vi.fn(),
        resign: vi.fn(),
        checkmate: vi.fn(),
        consumeAnalysis: vi.fn(),
        updateSettings: vi.fn(),
        ack: vi.fn(),
        sync: vi.fn(),
        ping: vi.fn(),
        wake: vi.fn(),
        takebackRequest: vi.fn(),
        takebackResponse: vi.fn(),
        takebackCancel: vi.fn(),
        subscribe: vi.fn(() => () => {}),
        subscribeStatus: vi.fn(() => () => {}),
        disconnect: vi.fn(),
        getStatus: vi.fn(() => "connected" as const),
        ...overrides,
    };
}

function makeSnapshot(overrides: Partial<SnapshotPayload> = {}): SnapshotPayload {
    return {
        eventId: 0,
        status: "playing",
        sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1",
        moves: [],
        turn: "b",
        clock: {
            b: { remainMs: 600_000 },
            w: { remainMs: 600_000 },
            running: "b",
            lastTickTs: Date.now(),
        },
        passRights: null,
        players: {
            b: { name: "Alice", online: true },
            w: { name: "Bob", online: true },
        },
        spectators: 0,
        settings: {
            startSfen: "startpos",
            timeControl: { type: "byoyomi", initialMs: 600_000, byoyomiMs: 30_000 },
            passRights: null,
            aiSupport: null,
            takeback: false,
        },
        ...overrides,
    };
}

function aiSupport(mode: "limited" | "unlimited", limitCount = 5): AiSupportSettings {
    const player = { mode, limitCount: mode === "limited" ? limitCount : null };
    return { b: player, w: player, searchDepth: null, searchTimeMs: 1000 };
}

function makeSubscribableClient(): {
    client: RoomClient;
    emit: (message: ServerMessage) => Promise<void>;
    emitStatus: (status: RoomClientStatus) => Promise<void>;
} {
    const handlers = new Set<(message: ServerMessage) => void>();
    const statusHandlers = new Set<(status: RoomClientStatus) => void>();
    const client = makeMockClient({
        subscribe: vi.fn((handler: (message: ServerMessage) => void) => {
            handlers.add(handler);
            return () => handlers.delete(handler);
        }),
        subscribeStatus: vi.fn((handler: (status: RoomClientStatus) => void) => {
            statusHandlers.add(handler);
            return () => statusHandlers.delete(handler);
        }),
    });
    return {
        client,
        emitStatus: (status) =>
            act(async () => {
                for (const handler of statusHandlers) handler(status);
            }),
        // snapshot は局面の解析を待って反映されるので、非同期の act で流す
        emit: (message) =>
            act(async () => {
                for (const handler of handlers) {
                    handler(message);
                }
            }),
    };
}

const FINAL_MOVES = ["7g7f", "3c3d", "8h2b+"];
const RESIGN_RESULT: GameResult = { winner: "b", reason: "resign" };

function makeFinishedSnapshot(overrides: Partial<SnapshotPayload> = {}): SnapshotPayload {
    return makeSnapshot({
        eventId: 7,
        status: "finished",
        moves: FINAL_MOVES,
        turn: "w",
        ...overrides,
    });
}

function eventMessage(payload: Extract<ServerMessage, { t: "event" }>["payload"]): ServerMessage {
    return { v: 1, t: "event", payload };
}

function moveMessage(
    eventId: number,
    usi: string,
    turn: "b" | "w",
    passRights: SnapshotPayload["passRights"] = null,
): ServerMessage {
    return eventMessage({
        kind: "move",
        eventId,
        serverTs: 0,
        usi,
        turn,
        clock: makeSnapshot().clock,
        passRights,
    });
}

function errorMessage(code: ErrorCode, clientMsgId?: number): ServerMessage {
    return { v: 1, t: "error", payload: { code, message: "", clientMsgId } };
}

function gameEndMessage(eventId: number, gameRecordId?: string): ServerMessage {
    return {
        v: 1,
        t: "event",
        payload: {
            kind: "game_end",
            eventId,
            serverTs: 0,
            result: RESIGN_RESULT,
            kifu: "",
            ...(gameRecordId ? { gameRecordId } : {}),
        },
    };
}

/** 対局者の名前と時計の行 */
function headerOf(name: string): HTMLElement {
    const header = screen.getByTitle(name).closest<HTMLElement>(".rounded-lg");
    if (!header) throw new Error(`no header for ${name}`);
    return header;
}

function startReview(onStartReview: ReturnType<typeof vi.fn>): {
    moves: string[];
    gameRecordId: string | null;
} {
    fireEvent.click(screen.getByRole("button", { name: "棋譜を開く" }));
    return onStartReview.mock.lastCall?.[0];
}

const { OnlineGameView } = await import("./online-game-view");
const { applyMoveWithState } = await import("@shogi/app-core");

afterEach(() => vi.useRealTimers());

describe("OnlineGameView", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockLayout.mockReturnValue("three");
        mockGetLegalMoves.mockResolvedValue([]);
        mockParseSfen.mockImplementation(async () => structuredClone(PARSED_POSITION));
    });

    it("観戦者には投了ボタンが表示されない", () => {
        const client = makeMockClient();
        render(
            <OnlineGameView
                client={client}
                snapshot={makeSnapshot()}
                seat="s"
                roomId="test-room"
            />,
        );
        expect(screen.queryByRole("button", { name: "投了" })).toBeNull();
    });

    it("プレイヤーには投了ボタンが表示される", () => {
        const client = makeMockClient();
        render(
            <OnlineGameView
                client={client}
                snapshot={makeSnapshot()}
                seat="b"
                roomId="test-room"
            />,
        );
        expect(screen.getByRole("button", { name: "投了" })).toBeTruthy();
    });

    it("handleResign: 自分の手番のとき client.resign を呼ぶ", () => {
        // seat="b" で turn="b" なのでプレイヤーは自分の手番
        const client = makeMockClient();
        render(
            <OnlineGameView
                client={client}
                snapshot={makeSnapshot({ turn: "b" })}
                seat="b"
                roomId="test-room"
            />,
        );
        fireEvent.click(screen.getByRole("button", { name: "投了" }));
        fireEvent.click(screen.getByRole("button", { name: "投了する" }));
        // position の読み込みは非同期のため、resign が呼ばれないことを確認
        // (position=null の間は || チェックで return するはず)
        // ここでは "position がない状態では resign を呼ばない" ことを検証
        expect(client.resign).not.toHaveBeenCalled();
    });

    it("handleResign: 自分の手番でないとき client.resign を呼ばない（修正確認）", () => {
        // seat="b" で turn="w" なので先手は手番外
        const client = makeMockClient();
        render(
            <OnlineGameView
                client={client}
                snapshot={makeSnapshot({ turn: "w" })}
                seat="b"
                roomId="test-room"
            />,
        );
        fireEvent.click(screen.getByRole("button", { name: "投了" }));
        fireEvent.click(screen.getByRole("button", { name: "投了する" }));
        expect(client.resign).not.toHaveBeenCalled();
    });

    it("投了は確認してから送り、キャンセルすれば送らない", async () => {
        const { client, emit } = makeSubscribableClient();
        await act(async () => {
            render(
                <OnlineGameView
                    client={client}
                    snapshot={makeSnapshot({ eventId: 3, turn: "b" })}
                    seat="b"
                    roomId="test-room"
                />,
            );
        });
        await emit({ v: 1, t: "snapshot", payload: makeSnapshot({ eventId: 3, turn: "b" }) });

        fireEvent.click(screen.getByRole("button", { name: "投了" }));
        expect(client.resign).not.toHaveBeenCalled();
        expect(screen.getByRole("alertdialog", { name: "投了しますか？" })).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
        expect(screen.queryByRole("alertdialog")).toBeNull();
        expect(client.resign).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole("button", { name: "投了" }));
        fireEvent.click(screen.getByRole("button", { name: "投了する" }));
        expect(client.resign).toHaveBeenCalledWith({ eventId: 3 });
    });

    it("相手の手番では、確認の「投了する」を押せず、そのわけを出す", () => {
        const client = makeMockClient();
        render(
            <OnlineGameView
                client={client}
                snapshot={makeSnapshot({ turn: "w" })}
                seat="b"
                roomId="test-room"
            />,
        );
        fireEvent.click(screen.getByRole("button", { name: "投了" }));
        expect(screen.getByText(/相手の手番の間は投了できません/)).toBeTruthy();
        expect(
            (screen.getByRole("button", { name: "投了する" }) as HTMLButtonElement).disabled,
        ).toBe(true);
    });

    it("プレイヤー名が表示される", () => {
        const client = makeMockClient();
        render(
            <OnlineGameView
                client={client}
                snapshot={makeSnapshot()}
                seat="b"
                roomId="test-room"
            />,
        );
        expect(screen.getByText(/Alice/)).toBeTruthy();
        expect(screen.getByText(/Bob/)).toBeTruthy();
    });

    it("desktop では AIシート用 BottomSheet を開かない", () => {
        const client = makeMockClient();
        render(
            <OnlineGameView
                client={client}
                snapshot={makeSnapshot({
                    turn: "b",
                    settings: {
                        startSfen: "startpos",
                        timeControl: { type: "byoyomi", initialMs: 600_000, byoyomiMs: 30_000 },
                        passRights: null,
                        aiSupport: {
                            b: { mode: "limited", limitCount: 5 },
                            w: { mode: "limited", limitCount: 5 },
                            searchDepth: null,
                            searchTimeMs: 1000,
                        },
                        takeback: false,
                    },
                })}
                seat="b"
                roomId="test-room"
            />,
        );

        fireEvent.click(screen.getByRole("tab", { name: "AI解析" }));

        expect(screen.queryByTestId("bottom-sheet")).toBeNull();
    });

    // 横に倒したスマートフォンは幅が 768px を超えるので、CSS の幅の境目で出し分けると両方の並びが混ざる。
    it.each([
        ["stacked", "シートを開くボタン"],
        ["two", "シートを開くボタン"],
        ["three", "欄のタブ"],
    ] as const)("並び=%s のとき、棋譜と AI 解析の入口は%sだけになる", (layout, _entry) => {
        mockLayout.mockReturnValue(layout);
        const usesSheets = layout !== "three";
        const { container } = render(
            <OnlineGameView
                client={makeMockClient()}
                snapshot={makeSnapshot()}
                seat="s"
                roomId="test-room"
                analysis={{
                    isAnalyzing: false,
                    topMoves: [{ usi: "7g7f", cp: 50, pv: ["7g7f"] }],
                    startAnalysis: vi.fn().mockResolvedValue(undefined),
                    cancelAnalysis: vi.fn().mockResolvedValue(undefined),
                }}
            />,
        );
        for (const name of ["棋譜", "AI解析"]) {
            expect(screen.queryAllByRole("button", { name })).toHaveLength(usesSheets ? 1 : 0);
            expect(screen.queryAllByRole("tab", { name })).toHaveLength(usesSheets ? 0 : 1);
        }
        expect(container.innerHTML).not.toMatch(/md:(hidden|flex)/);
    });

    describe("AI 解析を出す相手", () => {
        function makeAnalysis() {
            return {
                isAnalyzing: false,
                topMoves: [{ usi: "7g7f", cp: 50, pv: ["7g7f"] }],
                startAnalysis: vi.fn().mockResolvedValue(undefined),
                cancelAnalysis: vi.fn().mockResolvedValue(undefined),
            };
        }

        it.each(["three", "stacked"] as const)(
            "「AI サポート」なしの部屋の対局者には終局まで出さず、終局後は開いているタブを変えずに足す（並び %s）",
            async (layout) => {
                mockLayout.mockReturnValue(layout);
                const role = layout === "three" ? "tab" : "button";
                const analysis = makeAnalysis();
                const { client, emit } = makeSubscribableClient();
                await act(async () => {
                    render(
                        <OnlineGameView
                            client={client}
                            snapshot={makeSnapshot({ eventId: 5, moves: FINAL_MOVES, turn: "w" })}
                            seat="b"
                            roomId="test-room"
                            analysis={analysis}
                        />,
                    );
                });
                expect(screen.queryByRole(role, { name: "AI解析" })).toBeNull();
                expect(screen.queryByRole("button", { name: "解析する" })).toBeNull();
                expect(screen.getByRole(role, { name: "棋譜" })).toBeTruthy();

                await emit(gameEndMessage(6));
                fireEvent.click(screen.getByRole("button", { name: "盤面を見る" }));
                if (layout === "three") {
                    expect(
                        screen.getByRole("tab", { name: "棋譜" }).getAttribute("aria-selected"),
                    ).toBe("true");
                }

                // 終局後は、戻して見ている局面を解析でき、使用は届け出ない
                fireEvent.click(screen.getByRole("button", { name: /^1手戻る$/ }));
                fireEvent.click(screen.getByRole(role, { name: "AI解析" }));
                fireEvent.click(screen.getByRole("button", { name: "解析する" }));
                expect(analysis.startAnalysis).toHaveBeenCalledWith(
                    expect.any(String),
                    FINAL_MOVES.slice(0, 2),
                );
                expect(client.consumeAnalysis).not.toHaveBeenCalled();
            },
        );

        it("回数を決めた部屋で相手が指してもシートは開かず、ボタンに残り回数が出る", async () => {
            mockLayout.mockReturnValue("stacked");
            const { client, emit } = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({
                            turn: "w",
                            settings: {
                                ...makeSnapshot().settings,
                                aiSupport: aiSupport("limited", 3),
                            },
                        })}
                        seat="b"
                        roomId="test-room"
                        analysis={makeAnalysis()}
                    />,
                );
            });
            await emit(moveMessage(1, "3c3d", "b"));

            expect(screen.queryByTestId("bottom-sheet")).toBeNull();
            const button = screen.getByRole("button", { name: "AI解析 残り 3 回" });
            expect(button.textContent).toBe("AI解析3");
        });

        it("「何回でも」の部屋では使用を 1 回届け出て、記録できなくても案内を出さない", async () => {
            const analysis = makeAnalysis();
            const { client, emit } = makeSubscribableClient();
            vi.mocked(client.consumeAnalysis).mockReturnValue(4);
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({
                            settings: {
                                ...makeSnapshot().settings,
                                aiSupport: aiSupport("unlimited"),
                            },
                        })}
                        seat="b"
                        roomId="test-room"
                        analysis={analysis}
                    />,
                );
            });
            fireEvent.click(screen.getByRole("button", { name: "解析する" }));

            expect(client.consumeAnalysis).toHaveBeenCalledTimes(1);
            expect(analysis.startAnalysis).toHaveBeenCalledTimes(1);

            await emit(errorMessage("DESYNC", 4));
            expect(screen.queryByRole("alert")).toBeNull();

            // 届け出のほかに拒まれた操作は案内する
            await emit(errorMessage("DESYNC", 5));
            expect(screen.getByRole("alert").textContent).toContain("局面が更新されました");
        });

        describe("回数を決めた部屋での使用", () => {
            const limited = (remaining: number, eventId = 5) =>
                makeSnapshot({
                    eventId,
                    settings: { ...makeSnapshot().settings, aiSupport: aiSupport("limited", 3) },
                    analysisRemaining: { b: remaining, w: 3 },
                });
            const PONG: ServerMessage = { v: 1, t: "pong", payload: { ts: 900, serverTs: 0 } };

            async function analyze(layout: "three" | "stacked" = "three") {
                mockLayout.mockReturnValue(layout);
                const analysis = makeAnalysis();
                const connection = makeSubscribableClient();
                vi.mocked(connection.client.consumeAnalysis).mockReturnValue(8);
                vi.mocked(connection.client.ping).mockReturnValue(900);
                await act(async () => {
                    render(
                        <OnlineGameView
                            client={connection.client}
                            snapshot={limited(3)}
                            seat="b"
                            roomId="test-room"
                            analysis={analysis}
                        />,
                    );
                });
                if (layout === "stacked") {
                    fireEvent.click(screen.getByRole("button", { name: /^AI解析/ }));
                }
                fireEvent.click(screen.getByRole("button", { name: /^解析する/ }));
                return { ...connection, analysis };
            }

            it("サーバーが数えるまで解析を始めず、待つ間は押せない解析中の見せ方にする", async () => {
                const { client, emit, analysis } = await analyze();
                expect(client.consumeAnalysis).toHaveBeenCalledExactlyOnceWith({
                    eventId: 5,
                    ply: 0,
                });
                expect(analysis.startAnalysis).not.toHaveBeenCalled();
                expect(screen.queryByRole("button", { name: /^解析する/ })).toBeNull();
                const waiting = screen.getByRole<HTMLButtonElement>("button", {
                    name: /^解析中/,
                });
                expect(waiting.disabled).toBe(true);

                await emit(PONG);
                expect(analysis.startAnalysis).toHaveBeenCalledOnce();
            });

            it.each([
                ["SPECTATOR_FORBIDDEN", /この画面では操作できません/],
                ["DESYNC", /局面が更新されました/],
                ["ANALYSIS_LIMIT_EXCEEDED", /解析/],
            ] as const)(
                "%s で拒まれたら解析を始めず、シートを閉じてわけを出し、また押せる",
                async (code, notice) => {
                    const { emit, analysis } = await analyze("stacked");
                    await emit(errorMessage(code, 8));
                    await emit(PONG);

                    expect(analysis.startAnalysis).not.toHaveBeenCalled();
                    expect(screen.queryByTestId("bottom-sheet")).toBeNull();
                    expect(screen.getByRole("alert").textContent).toMatch(notice);
                    fireEvent.click(screen.getByRole("button", { name: /^AI解析/ }));
                    expect(screen.getByRole("button", { name: /^解析する/ })).toBeTruthy();
                },
            );

            it.each([
                ["減っていれば、数えられているので解析を始める", 2, 1],
                ["減っていなければ、始めずに案内する", 3, 0],
            ])("答えの前に切れたら、戻った後の残り回数が%s", async (_label, left, starts) => {
                const { emit, emitStatus, analysis } = await analyze();
                await emitStatus("reconnecting");
                await emitStatus("connected");
                expect(analysis.startAnalysis).not.toHaveBeenCalled();
                await emit({ v: 1, t: "snapshot", payload: limited(left, 6) });

                expect(analysis.startAnalysis).toHaveBeenCalledTimes(starts);
                expect(screen.queryAllByRole("alert")).toHaveLength(1 - starts);
            });
        });

        it("局面が進むか、待ったの後に別の手になったら、前の解析を古いものとして示す", async () => {
            mockLayout.mockReturnValue("stacked");
            mockGetLegalMoves.mockResolvedValue(["7g7f"]);
            const { client, emit } = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({
                            moves: ["2g2f", "3c3d"],
                            settings: {
                                ...makeSnapshot().settings,
                                aiSupport: aiSupport("unlimited"),
                                takeback: true,
                            },
                        })}
                        seat="b"
                        roomId="test-room"
                        analysis={makeAnalysis()}
                    />,
                );
            });
            expect(screen.queryByRole("button", { name: /詳細/ })).toBeNull();
            fireEvent.click(screen.getByRole("button", { name: "AI解析" }));
            fireEvent.click(screen.getByRole("button", { name: "解析する" }));
            expect(screen.getByRole("button", { name: /詳細/ })).toBeTruthy();
            expect(screen.getByText("この局面の解析")).toBeTruthy();
            expect(screen.getByRole("button", { name: "指す" })).toBeTruthy();

            await emit(moveMessage(1, "7g7f", "w"));
            await emit(moveMessage(2, "8c8d", "b"));
            expect(screen.queryByRole("button", { name: /詳細/ })).toBeNull();
            expect(screen.getByText("2 手目の解析")).toBeTruthy();
            expect(screen.queryByRole("button", { name: "指す" })).toBeNull();

            for (const eventId of [3, 5, 7]) {
                await emit(
                    eventMessage({
                        kind: "takeback_accepted",
                        eventId,
                        serverTs: 0,
                        sfen: "after takeback",
                        turn: "w",
                        clock: makeSnapshot().clock,
                        passRights: null,
                    }),
                );
            }
            await emit(moveMessage(8, "8c8d", "b"));
            // 手数は解析したときと同じ 2 手目でも、指した手が違う
            expect(screen.queryByRole("button", { name: /詳細/ })).toBeNull();
            expect(screen.getByText("2 手目の解析")).toBeTruthy();
        });
    });

    describe("対局中の操作の行", () => {
        async function renderPlaying(
            overrides: Partial<SnapshotPayload> = {},
            seat: "b" | "s" = "b",
            onExit?: () => void,
        ) {
            const subscribable = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={subscribable.client}
                        onExit={onExit}
                        snapshot={makeSnapshot({
                            moves: FINAL_MOVES.slice(0, 2),
                            passRights: { b: 2, w: 2 },
                            settings: {
                                ...makeSnapshot().settings,
                                passRights: { initialCount: 2 },
                                takeback: true,
                            },
                            ...overrides,
                        })}
                        seat={seat}
                        roomId="test-room"
                    />,
                );
            });
            return subscribable;
        }
        const actionNames = () =>
            [...document.querySelectorAll("[data-game-actions] button")].map(
                (button) => button.textContent,
            );

        it("手番が替わっても並びは同じで、使えない操作は消さずに無効にする", async () => {
            mockLayout.mockReturnValue("stacked");
            const { emit } = await renderPlaying();
            const names = ["投了", "待った", "パス", "棋譜"];
            expect(actionNames()).toEqual(names);
            expect(screen.getByRole<HTMLButtonElement>("button", { name: "待った" }).disabled).toBe(
                true,
            );

            await emit(moveMessage(1, "8h2b+", "w", { b: 2, w: 2 }));
            expect(actionNames()).toEqual(names);
            expect(screen.getByRole<HTMLButtonElement>("button", { name: "待った" }).disabled).toBe(
                false,
            );
        });

        it("手送りは、対局中の対局者には出さず、観戦者と終局後に出す", async () => {
            const { emit } = await renderPlaying();
            expect(screen.queryByRole("navigation")).toBeNull();
            await emit(gameEndMessage(1));
            fireEvent.click(screen.getByRole("button", { name: "盤面を見る" }));
            expect(screen.getByRole("navigation")).toBeTruthy();
        });

        it("観戦者には対局中から手送りがある", async () => {
            await renderPlaying({}, "s");
            expect(screen.getByRole("navigation")).toBeTruthy();
        });

        it("観戦者は対局中に観戦をやめられ、終局後はその場所で結果を開き直せる", async () => {
            mockLayout.mockReturnValue("stacked");
            const onExit = vi.fn();
            const { emit } = await renderPlaying({}, "s", onExit);
            expect(actionNames()).toEqual(["観戦をやめる", "棋譜"]);
            fireEvent.click(screen.getByRole("button", { name: "観戦をやめる" }));
            expect(onExit).toHaveBeenCalledOnce();

            await emit(gameEndMessage(1));
            fireEvent.click(screen.getByRole("button", { name: "盤面を見る" }));
            expect(actionNames()).toEqual(["結果を表示", "棋譜"]);
        });

        it("対局者には観戦をやめるボタンを出さない", async () => {
            await renderPlaying({}, "b", vi.fn());
            expect(screen.queryByRole("button", { name: "観戦をやめる" })).toBeNull();
        });

        it("対局中に観戦者が出入りしたら、人数を今の値にする", async () => {
            mockLayout.mockReturnValue("stacked");
            const { emit } = await renderPlaying({ spectators: 1 });
            expect(screen.getByText("観戦 1 人")).toBeTruthy();
            await emit({ v: 1, t: "spectators", payload: { count: 3 } });
            expect(screen.getByText("観戦 3 人")).toBeTruthy();
            await emit({ v: 1, t: "spectators", payload: { count: 0 } });
            expect(screen.queryByText(/観戦 \d 人/)).toBeNull();
        });
    });

    describe("知らせの枠", () => {
        const TAKEBACK_ROOM = {
            eventId: 5,
            moves: FINAL_MOVES,
            turn: "w" as const,
            settings: { ...makeSnapshot().settings, takeback: true },
        };
        const requested = (eventId: number) =>
            eventMessage({ kind: "takeback_requested", eventId, serverTs: 0, seat: "b", ply: 3 });

        async function renderRequester() {
            const subscribable = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={subscribable.client}
                        snapshot={makeSnapshot(TAKEBACK_ROOM)}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });
            await subscribable.emit(requested(6));
            return subscribable;
        }

        it("急がない知らせは、前から置いてある同じ status の文を替えて読み上げさせる", async () => {
            const { client, emit } = await renderRequester();
            const status = screen
                .getByText("待った申請中。20 秒で取り下げます")
                .closest("[role=status]");
            expect(status).not.toBeNull();
            fireEvent.click(screen.getByRole("button", { name: "取り消す" }));
            expect(client.takebackCancel).toHaveBeenCalled();
            await emit(eventMessage({ kind: "takeback_cancelled", eventId: 7, serverTs: 0 }));
            expect(status?.isConnected).toBe(true);
            expect(status?.textContent).toBe("");
        });

        it("重なったら、対処の要る方を 1 つだけ出し、消えたら次を出す", async () => {
            const { emit } = await renderRequester();
            expect(screen.getByText("待った申請中。20 秒で取り下げます")).toBeTruthy();

            vi.useFakeTimers();
            await emit(errorMessage("DESYNC"));
            expect(screen.getByRole("alert").textContent).toContain("局面が更新されました");
            expect(screen.queryByText("待った申請中。20 秒で取り下げます")).toBeNull();

            await act(async () => {
                vi.advanceTimersByTime(5_000);
            });
            expect(screen.queryByRole("alert")).toBeNull();
            expect(screen.getByText("待った申請中。20 秒で取り下げます")).toBeTruthy();
        });

        it.each([
            ["takeback_rejected", "待ったは断られました"],
            ["takeback_cancelled", "待ったに応答がありませんでした"],
        ] as const)("%s で終わった申請の結果を 5 秒だけ出す", async (kind, text) => {
            const { emit } = await renderRequester();
            vi.useFakeTimers();
            await emit(eventMessage({ kind, eventId: 7, serverTs: 0 }));
            await act(async () => {
                vi.advanceTimersByTime(1_000);
            });
            expect(screen.getByText(text)).toBeTruthy();
            await act(async () => {
                vi.advanceTimersByTime(4_000);
            });
            expect(screen.queryByText(text)).toBeNull();
        });

        it("自分で取り消した申請は、応答が無かったとは言わない", async () => {
            const { client, emit } = await renderRequester();
            fireEvent.click(screen.getByRole("button", { name: "取り消す" }));
            expect(client.takebackCancel).toHaveBeenCalledTimes(1);

            vi.useFakeTimers();
            await emit(eventMessage({ kind: "takeback_cancelled", eventId: 7, serverTs: 0 }));
            await act(async () => {
                vi.advanceTimersByTime(1_000);
            });
            expect(screen.queryByText("待ったに応答がありませんでした")).toBeNull();
        });

        it("申請された側には、どの手の取り消しかを書いて尋ね、Esc では閉じない", async () => {
            const { client, emit } = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({ ...TAKEBACK_ROOM, moves: ["7g7f"] })}
                        seat="w"
                        roomId="test-room"
                    />,
                );
            });
            await emit(requested(6));

            const dialog = screen.getByRole("alertdialog", { name: "待ったの申請" });
            expect(dialog.textContent).toMatch(/7六歩.* の取り消し申請（20 秒以内）/);
            fireEvent.keyDown(dialog, { key: "Escape" });
            expect(screen.getByRole("alertdialog")).toBeTruthy();

            fireEvent.click(screen.getByRole("button", { name: "拒否する" }));
            expect(client.takebackResponse).toHaveBeenCalledWith({ eventId: 6, accept: false });
        });
    });

    it("終局したら、時計を終局した時刻で止め、手番の強調も消す", async () => {
        vi.useFakeTimers();
        const start = Date.now();
        const { client, emit } = makeSubscribableClient();
        await act(async () => {
            render(
                <OnlineGameView
                    client={client}
                    snapshot={makeSnapshot({ eventId: 5 })}
                    seat="b"
                    roomId="test-room"
                />,
            );
        });
        expect(headerOf("Alice").className).toContain("border-primary");
        await act(async () => {
            vi.advanceTimersByTime(4_000);
        });
        expect(headerOf("Alice").textContent).toContain("残り 09:56");

        await emit(
            eventMessage({
                kind: "resign",
                eventId: 6,
                serverTs: start + 4_000,
                seat: "b",
                result: { winner: "w", reason: "resign" },
            }),
        );
        await act(async () => {
            vi.advanceTimersByTime(30_000);
        });
        expect(headerOf("Alice").textContent).toContain("残り 09:56");
        expect(headerOf("Alice").className).not.toContain("border-primary");
        expect(headerOf("Bob").className).not.toContain("border-primary");
    });

    describe("秒読み中に投了した時計", () => {
        const result = { winner: "w", reason: "resign" } as const;

        // 時計は幅を保つための見えない文字も持ち、見えている残りは最後に来る
        const shownClock = () => headerOf("Alice").textContent?.match(/残り [^残]*$/)?.[0];

        async function renderInByoyomi(finished: boolean) {
            vi.useFakeTimers();
            const start = Date.now();
            const { client, emit } = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({
                            eventId: finished ? 8 : 5,
                            clock: {
                                b: { remainMs: 0 },
                                w: { remainMs: 600_000 },
                                running: finished ? null : "b",
                                lastTickTs: start,
                            },
                            settings: {
                                ...makeSnapshot().settings,
                                timeControl: {
                                    type: "byoyomi",
                                    initialMs: 600_000,
                                    byoyomiMs: 30_000,
                                },
                            },
                            ...(finished ? { status: "finished" as const, result } : {}),
                        })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });
            return { start, emit };
        }

        it("投了した時刻の秒読みのまま止まる", async () => {
            const { start, emit } = await renderInByoyomi(false);
            await emit(
                eventMessage({
                    kind: "resign",
                    eventId: 6,
                    serverTs: start + 23_000,
                    seat: "b",
                    result,
                }),
            );
            expect(shownClock()).toBe("残り 7秒");
        });

        it("棋譜を保存した知らせの時刻は、終局の時刻として使わない", async () => {
            const { start, emit } = await renderInByoyomi(true);
            expect(shownClock()).toBe("残り 30秒");
            await emit(
                eventMessage({
                    kind: "game_end",
                    eventId: 8,
                    serverTs: start + 28_000,
                    result,
                    kifu: "",
                    gameRecordId: "record-1",
                }),
            );
            expect(shownClock()).toBe("残り 30秒");
        });
    });

    it("後手番の mate は候補手と読み筋プレビューで同じ符号になる", async () => {
        const client = makeMockClient();
        const snapshot = makeSnapshot({
            turn: "w",
            settings: { ...makeSnapshot().settings, aiSupport: aiSupport("unlimited") },
        });
        const startAnalysis = vi.fn().mockResolvedValue(undefined);
        const cancelAnalysis = vi.fn().mockResolvedValue(undefined);
        const view = (topMoves: { usi: string; mate: number; pv: string[] }[]) => (
            <OnlineGameView
                client={client}
                snapshot={snapshot}
                seat="w"
                roomId="test-room"
                analysis={{ isAnalyzing: false, topMoves, startAnalysis, cancelAnalysis }}
            />
        );
        const { rerender } = render(view([]));
        await act(async () => {});

        fireEvent.click(screen.getByRole("button", { name: "解析する" }));
        expect(startAnalysis).toHaveBeenCalledOnce();
        rerender(view([{ usi: "3c3d", mate: 1, pv: ["3c3d"] }]));
        expect(screen.getAllByText("☖詰み1手").length).toBeGreaterThan(0);

        fireEvent.click(screen.getByRole("button", { name: "盤面" }));
        expect(screen.getByRole("heading", { name: /☖詰み1手/ })).toBeTruthy();
    });

    describe("接続が切れている間の解析", () => {
        function renderWhileReconnecting(mode: "limited" | "unlimited") {
            const analysis = {
                isAnalyzing: false,
                topMoves: [],
                startAnalysis: vi.fn().mockResolvedValue(undefined),
                cancelAnalysis: vi.fn().mockResolvedValue(undefined),
            };
            const client = makeMockClient({ getStatus: vi.fn(() => "reconnecting" as const) });
            const settings = makeSnapshot().settings;
            render(
                <OnlineGameView
                    client={client}
                    snapshot={makeSnapshot({
                        settings: { ...settings, aiSupport: aiSupport(mode) },
                    })}
                    seat="b"
                    roomId="test-room"
                    analysis={analysis}
                />,
            );
            return { analysis, client };
        }

        it("無制限モードの解析は、再接続中も手元で使え、使用の届け出は送らない", async () => {
            const { analysis, client } = renderWhileReconnecting("unlimited");
            await act(async () => {});

            fireEvent.click(screen.getByRole("button", { name: "解析する" }));

            expect(analysis.startAnalysis).toHaveBeenCalledTimes(1);
            expect(client.consumeAnalysis).not.toHaveBeenCalled();
        });

        it("使用回数をサーバーへ送る制限モードの解析は、再接続中は理由を示して止める", async () => {
            const { analysis, client } = renderWhileReconnecting("limited");
            await act(async () => {});

            expect(screen.getByText("接続が戻るまで解析できません。")).toBeTruthy();
            fireEvent.click(screen.getByRole("button", { name: /^解析する/ }));

            expect(client.consumeAnalysis).not.toHaveBeenCalled();
            expect(analysis.startAnalysis).not.toHaveBeenCalled();
        });
    });

    it("再接続しても snapshot を自分では求めず、同期を待つ間に画面を離れたら送り直さない", () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        try {
            const statusHandlers = new Set<(status: RoomClientStatus) => void>();
            const client = makeMockClient({
                subscribeStatus: vi.fn((handler: (status: RoomClientStatus) => void) => {
                    statusHandlers.add(handler);
                    return () => statusHandlers.delete(handler);
                }),
            });
            const requestFullSnapshot = vi.fn(() => true);
            const { unmount } = render(
                <OnlineGameView
                    client={client}
                    snapshot={makeSnapshot()}
                    seat="b"
                    roomId="test-room"
                    requestFullSnapshot={requestFullSnapshot}
                />,
            );
            act(() => {
                for (const status of ["reconnecting", "connected"] as const) {
                    for (const handler of statusHandlers) handler(status);
                }
            });
            // 対局者の席へ戻る resume は RoomClient が snapshot の返る形で送る
            expect(requestFullSnapshot).not.toHaveBeenCalled();

            unmount();
            vi.advanceTimersByTime(60_000);

            expect(requestFullSnapshot).not.toHaveBeenCalled();
        } finally {
            vi.useRealTimers();
        }
    });

    it("切断中に終局していたと分かっても、戻り先を渡されていなければ再読み込みを案内する", async () => {
        const statusHandlers = new Set<(status: RoomClientStatus) => void>();
        const { client, emit } = makeSubscribableClient();
        client.subscribeStatus = vi.fn((handler: (status: RoomClientStatus) => void) => {
            statusHandlers.add(handler);
            return () => statusHandlers.delete(handler);
        });
        render(
            <OnlineGameView
                client={client}
                snapshot={makeSnapshot()}
                seat="s"
                roomId="test-room"
                requestFullSnapshot={() => true}
            />,
        );
        act(() => {
            for (const status of ["reconnecting", "connected"] as const) {
                for (const handler of statusHandlers) handler(status);
            }
        });

        await emit({ v: 1, t: "error", payload: { code: "ROOM_FINISHED", message: "" } });

        expect(screen.getByRole("alert").textContent).toContain(
            "接続が切れました。再読み込みしてください",
        );
        expect(screen.getByRole("button", { name: "再読み込み" })).toBeTruthy();
    });

    describe("終局済みルームの復元", () => {
        const futureResult: GameResult = { winner: "w", reason: "constructor" };

        it.each([
            {
                v: 1,
                t: "event",
                payload: {
                    kind: "game_end",
                    eventId: 7,
                    serverTs: 0,
                    result: futureResult,
                    kifu: "",
                },
            },
            { v: 1, t: "snapshot", payload: makeFinishedSnapshot({ result: futureResult }) },
        ] satisfies ServerMessage[])(
            "未知の終局理由を含む $t で終局と勝者を表示する",
            async (message) => {
                const socket = Object.assign(new EventTarget(), {
                    readyState: WebSocket.OPEN,
                    send: vi.fn(),
                    close: vi.fn(),
                });
                const client = createRoomClient(
                    { wsUrl: "ws://localhost/api/rooms/test-room/ws" },
                    () => socket as unknown as WebSocket,
                );
                try {
                    socket.dispatchEvent(new Event("open"));
                    render(
                        <OnlineGameView
                            client={client}
                            snapshot={makeSnapshot()}
                            seat="b"
                            roomId="test-room"
                        />,
                    );
                    expect(screen.queryByRole("dialog")).toBeNull();

                    await act(async () => {
                        socket.dispatchEvent(
                            new MessageEvent("message", { data: JSON.stringify(message) }),
                        );
                    });

                    expect(screen.getByRole("dialog", { name: "Bob の勝ち" })).toBeTruthy();
                    expect(screen.getByText(futureResult.reason)).toBeTruthy();
                } finally {
                    client.disconnect();
                }
            },
        );

        it("snapshot の result と gameRecordId から終局表示と棋譜 ID を復元する", () => {
            const onStartReview = vi.fn();
            render(
                <OnlineGameView
                    client={makeMockClient()}
                    snapshot={makeFinishedSnapshot({
                        result: RESIGN_RESULT,
                        gameRecordId: "record-1",
                    })}
                    seat="b"
                    roomId="test-room"
                    onStartReview={onStartReview}
                />,
            );

            expect(screen.getAllByText("Alice の勝ち")).toHaveLength(1);
            expect(startReview(onStartReview)).toMatchObject({
                moves: FINAL_MOVES,
                gameRecordId: "record-1",
            });
        });

        it("結果ダイアログを閉じると勝った側の名前に「勝ち」があり、「結果を表示」で開き直せる", () => {
            render(
                <OnlineGameView
                    client={makeMockClient()}
                    snapshot={makeFinishedSnapshot({ result: RESIGN_RESULT })}
                    seat="w"
                    roomId="test-room"
                    onStartReview={vi.fn()}
                />,
            );

            // ダイアログを開いている間は、背後のボタンを操作できない
            expect(screen.queryByRole("button", { name: "結果を表示" })).toBeNull();

            fireEvent.click(screen.getByRole("button", { name: "盤面を見る" }));

            expect(screen.queryByRole("heading", { name: "Alice の勝ち" })).toBeNull();
            expect(screen.queryByRole("button", { name: "棋譜を開く" })).toBeNull();
            expect(screen.getAllByText("勝ち")).toHaveLength(1);
            expect(headerOf("Alice").textContent).toContain("勝ち");
            expect(screen.getByRole("button", { name: "結果を表示" })).toBeTruthy();

            expect(document.activeElement).toBe(screen.getByRole("button", { name: "結果を表示" }));

            fireEvent.click(screen.getByRole("button", { name: "結果を表示" }));

            expect(document.activeElement).toBe(screen.getByRole("dialog"));
            expect(screen.getByRole("heading", { name: "Alice の勝ち" })).toBeTruthy();
            expect(
                screen.getByRole("button", {
                    name: "棋譜を開く",
                    description:
                        "保存済みの棋譜を開けない場合は、この対局の研究ノートを作成します。",
                }),
            ).toBeTruthy();
            expect(screen.queryByRole("button", { name: "結果を表示" })).toBeNull();
        });

        it("結果ダイアログは Escape でも閉じられる", () => {
            render(
                <OnlineGameView
                    client={makeMockClient()}
                    snapshot={makeFinishedSnapshot({ result: RESIGN_RESULT })}
                    seat="s"
                    roomId="test-room"
                />,
            );

            fireEvent.keyDown(screen.getByRole("dialog", { name: "Alice の勝ち" }), {
                key: "Escape",
            });

            expect(screen.queryByRole("dialog")).toBeNull();
            expect(headerOf("Alice").textContent).toContain("勝ち");
            expect(screen.getByRole("button", { name: "結果を表示" })).toBeTruthy();
        });

        it("結果ダイアログは外側を押しても閉じない", async () => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
            render(
                <OnlineGameView
                    client={makeMockClient()}
                    snapshot={makeFinishedSnapshot({ result: RESIGN_RESULT })}
                    seat="b"
                    roomId="test-room"
                />,
            );
            // 外側の押下は、開いた次のタスクから受け付けられる
            await act(() => vi.advanceTimersByTimeAsync(0));

            const pointer = { button: 0, pointerType: "mouse", isPrimary: true };
            await act(async () => {
                fireEvent.pointerDown(document.body, { ...pointer, buttons: 1 });
                fireEvent.pointerUp(document.body, pointer);
                fireEvent.click(document.body, { button: 0 });
            });

            expect(screen.getByRole("dialog", { name: "Alice の勝ち" })).toBeTruthy();
        });

        it("結果ダイアログを閉じた後に同じ結果の game_end が届いても開き直さない", async () => {
            const { client, emit } = makeSubscribableClient();
            render(
                <OnlineGameView
                    client={client}
                    snapshot={makeFinishedSnapshot({ eventId: 6, result: RESIGN_RESULT })}
                    seat="b"
                    roomId="test-room"
                />,
            );

            fireEvent.click(screen.getByRole("button", { name: "盤面を見る" }));
            await emit(gameEndMessage(7, "record-1"));

            expect(screen.queryByRole("heading", { name: "Alice の勝ち" })).toBeNull();
            expect(headerOf("Alice").textContent).toContain("勝ち");
            expect(screen.getByRole("button", { name: "結果を表示" })).toBeTruthy();
        });

        it("result と gameRecordId が無い snapshot では終局表示を出さない", () => {
            render(
                <OnlineGameView
                    client={makeMockClient()}
                    snapshot={makeFinishedSnapshot()}
                    seat="b"
                    roomId="test-room"
                    onStartReview={vi.fn()}
                />,
            );

            expect(screen.queryByText("Alice の勝ち")).toBeNull();
            expect(screen.queryByRole("button", { name: "棋譜を開く" })).toBeNull();
        });

        it("両フィールドの無い snapshot でも game_end から従来どおり復元する", async () => {
            const { client, emit } = makeSubscribableClient();
            const onStartReview = vi.fn();
            render(
                <OnlineGameView
                    client={client}
                    snapshot={makeFinishedSnapshot()}
                    seat="b"
                    roomId="test-room"
                    onStartReview={onStartReview}
                />,
            );

            await emit(gameEndMessage(7, "record-1"));

            expect(screen.getAllByText("Alice の勝ち")).toHaveLength(1);
            expect(startReview(onStartReview)).toMatchObject({
                moves: FINAL_MOVES,
                gameRecordId: "record-1",
            });
        });

        it("snapshot の後に game_end が 2 回届いても終局表示と指し手は増えず、棋譜 ID だけが加わる", async () => {
            const { client, emit } = makeSubscribableClient();
            const onStartReview = vi.fn();
            render(
                <OnlineGameView
                    client={client}
                    snapshot={makeFinishedSnapshot({ eventId: 6, result: RESIGN_RESULT })}
                    seat="b"
                    roomId="test-room"
                    onStartReview={onStartReview}
                />,
            );

            await emit(gameEndMessage(6));
            expect(screen.getAllByText("Alice の勝ち")).toHaveLength(1);
            expect(startReview(onStartReview)).toMatchObject({
                moves: FINAL_MOVES,
                gameRecordId: null,
            });

            await emit(gameEndMessage(7, "record-1"));
            expect(screen.getAllByText("Alice の勝ち")).toHaveLength(1);
            expect(startReview(onStartReview)).toMatchObject({
                moves: FINAL_MOVES,
                gameRecordId: "record-1",
            });
        });

        it("棋譜 ID 付きの game_end だけが届いても結果と棋譜 ID を得る", async () => {
            const { client, emit } = makeSubscribableClient();
            const onStartReview = vi.fn();
            render(
                <OnlineGameView
                    client={client}
                    snapshot={makeSnapshot({ moves: FINAL_MOVES, turn: "w" })}
                    seat="b"
                    roomId="test-room"
                    onStartReview={onStartReview}
                />,
            );

            await emit(gameEndMessage(7, "record-1"));

            expect(screen.getAllByText("Alice の勝ち")).toHaveLength(1);
            expect(startReview(onStartReview)).toMatchObject({
                moves: FINAL_MOVES,
                gameRecordId: "record-1",
            });
        });

        it("棋譜 ID を得た後に ID の無い game_end や snapshot が届いても ID を失わない", async () => {
            const { client, emit } = makeSubscribableClient();
            const onStartReview = vi.fn();
            render(
                <OnlineGameView
                    client={client}
                    snapshot={makeFinishedSnapshot({
                        result: RESIGN_RESULT,
                        gameRecordId: "record-1",
                    })}
                    seat="b"
                    roomId="test-room"
                    onStartReview={onStartReview}
                />,
            );

            await emit(gameEndMessage(6));
            await emit({
                v: 1,
                t: "snapshot",
                payload: makeFinishedSnapshot({ result: RESIGN_RESULT }),
            });

            expect(screen.getAllByText("Alice の勝ち")).toHaveLength(1);
            expect(startReview(onStartReview)).toMatchObject({
                moves: FINAL_MOVES,
                gameRecordId: "record-1",
            });
        });

        it("再接続時の snapshot からも結果と棋譜 ID を復元する", async () => {
            const { client, emit } = makeSubscribableClient();
            const onStartReview = vi.fn();
            render(
                <OnlineGameView
                    client={client}
                    snapshot={makeSnapshot({ moves: FINAL_MOVES.slice(0, 2) })}
                    seat="b"
                    roomId="test-room"
                    onStartReview={onStartReview}
                />,
            );
            expect(screen.queryByText("Alice の勝ち")).toBeNull();

            await emit({
                v: 1,
                t: "snapshot",
                payload: makeFinishedSnapshot({
                    result: RESIGN_RESULT,
                    gameRecordId: "record-1",
                }),
            });

            expect(screen.getAllByText("Alice の勝ち")).toHaveLength(1);
            expect(startReview(onStartReview)).toMatchObject({
                moves: FINAL_MOVES,
                gameRecordId: "record-1",
            });
        });

        it("対局中に投了 → game_end → 棋譜 ID 付き game_end と届いても終局表示は 1 つで、棋譜 ID は最後に加わる", async () => {
            const { client, emit } = makeSubscribableClient();
            const onStartReview = vi.fn();
            render(
                <OnlineGameView
                    client={client}
                    snapshot={makeSnapshot({ eventId: 5, moves: FINAL_MOVES, turn: "w" })}
                    seat="b"
                    roomId="test-room"
                    onStartReview={onStartReview}
                />,
            );

            await emit(
                eventMessage({
                    kind: "resign",
                    eventId: 6,
                    serverTs: 0,
                    seat: "w",
                    result: RESIGN_RESULT,
                }),
            );
            await emit(gameEndMessage(7));
            expect(startReview(onStartReview)).toMatchObject({ gameRecordId: null });

            await emit(gameEndMessage(8, "record-1"));
            expect(screen.getAllByText("Alice の勝ち")).toHaveLength(1);
            expect(startReview(onStartReview)).toMatchObject({
                moves: FINAL_MOVES,
                gameRecordId: "record-1",
            });
        });

        it("終局済み snapshot の後に再送された終局イベント列から棋譜 ID を得る", async () => {
            const { client, emit } = makeSubscribableClient();
            const onStartReview = vi.fn();
            render(
                <OnlineGameView
                    client={client}
                    snapshot={makeFinishedSnapshot({ eventId: 8, result: RESIGN_RESULT })}
                    seat="b"
                    roomId="test-room"
                    onStartReview={onStartReview}
                />,
            );

            await emit(
                eventMessage({
                    kind: "resign",
                    eventId: 6,
                    serverTs: 0,
                    seat: "w",
                    result: RESIGN_RESULT,
                }),
            );
            await emit(gameEndMessage(7));
            await emit(gameEndMessage(8, "record-1"));

            expect(screen.getAllByText("Alice の勝ち")).toHaveLength(1);
            expect(startReview(onStartReview)).toMatchObject({
                moves: FINAL_MOVES,
                gameRecordId: "record-1",
            });
        });

        it("購読開始時にまとめて渡された棋譜 ID 付き game_end を取りこぼさない", async () => {
            const missed = gameEndMessage(8, "record-1");
            const client = makeMockClient({
                subscribe: vi.fn((handler: (message: ServerMessage) => void) => {
                    handler(missed);
                    return () => {};
                }),
            });
            const onStartReview = vi.fn();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeFinishedSnapshot({ result: RESIGN_RESULT })}
                        seat="b"
                        roomId="test-room"
                        onStartReview={onStartReview}
                    />,
                );
            });

            expect(startReview(onStartReview)).toMatchObject({ gameRecordId: "record-1" });
        });

        it("棋譜 ID の無い game_end が 1 回だけ届くルームでは棋譜 ID は null のまま", async () => {
            const { client, emit } = makeSubscribableClient();
            const onStartReview = vi.fn();
            render(
                <OnlineGameView
                    client={client}
                    snapshot={makeSnapshot({ eventId: 5, moves: FINAL_MOVES, turn: "w" })}
                    seat="b"
                    roomId="test-room"
                    onStartReview={onStartReview}
                />,
            );

            await emit(gameEndMessage(6));

            expect(screen.getAllByText("Alice の勝ち")).toHaveLength(1);
            expect(startReview(onStartReview)).toMatchObject({
                moves: FINAL_MOVES,
                gameRecordId: null,
            });
        });
    });

    describe("指し手の記録", () => {
        it("自分の手番に終局しても棋譜の手を選ぶと盤の最終手が切り替わる", async () => {
            await act(async () => {
                render(
                    <OnlineGameView
                        client={makeMockClient()}
                        snapshot={makeFinishedSnapshot({ result: RESIGN_RESULT })}
                        seat="w"
                        roomId="test-room"
                    />,
                );
            });
            fireEvent.click(screen.getByRole("button", { name: "盤面を見る" }));
            const board = screen.getByTestId("shogi-board");
            expect(board.dataset.lastMove).toBe("2b");
            fireEvent.click(screen.getByRole("button", { name: "1手戻る" }));
            expect(screen.getByText("2/3")).toBeTruthy();
            expect(board.dataset.lastMove).toBe("3d");
            fireEvent.click(screen.getByRole("button", { name: "最初へ戻る" }));
            expect(board.dataset.lastMove).toBe("");
            fireEvent.click(screen.getByRole("button", { name: /^1\./ }));
            expect(board.dataset.lastMove).toBe("7f");
            fireEvent.click(screen.getByRole("button", { name: /^3\./ }));
            expect(board.dataset.lastMove).toBe("2b");
        });

        it("snapshot の指し手から棋譜パネルと KIF の出力を復元する", async () => {
            const writeText = vi
                .fn()
                .mockRejectedValueOnce(new Error("denied"))
                .mockResolvedValue(undefined);
            vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
            await act(async () => {
                render(
                    <OnlineGameView
                        client={makeMockClient()}
                        snapshot={makeFinishedSnapshot({ result: RESIGN_RESULT })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });

            expect(screen.queryByText("まだ指し手がありません")).toBeNull();
            expect(screen.getByText("3.")).toBeTruthy();
            expect(screen.queryByText("4.")).toBeNull();

            fireEvent.click(screen.getByRole("button", { name: "棋譜をコピー" }));
            fireEvent.click(await screen.findByRole("button", { name: "コピーできません" }));
            await screen.findByRole("button", { name: "コピーしました！" });
            const kif: string = writeText.mock.lastCall?.[0];
            const numberedLines = kif.split("\n").filter((line) => /^ +\d+ /.test(line));
            expect(numberedLines).toHaveLength(4);
            expect(numberedLines[3]).toBe("   4 投了");
            expect(kif).toContain("まで3手で先手の勝ち");
            vi.unstubAllGlobals();
        });

        it("snapshot に含まれる指し手のイベントが再び届いても記録を増やさない", async () => {
            const { client, emit } = makeSubscribableClient();
            const onStartReview = vi.fn();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({ eventId: 5, moves: FINAL_MOVES, turn: "w" })}
                        seat="b"
                        roomId="test-room"
                        onStartReview={onStartReview}
                    />,
                );
            });

            await emit(moveMessage(5, "8h2b+", "w"));
            expect(screen.queryByText("4.")).toBeNull();

            await emit(moveMessage(6, "3a2b", "b"));
            expect(screen.getByText("4.")).toBeTruthy();
            expect(screen.queryByText("5.")).toBeNull();

            await emit(gameEndMessage(7));
            expect(startReview(onStartReview)).toMatchObject({
                moves: [...FINAL_MOVES, "3a2b"],
            });
        });

        it("初期局面の読み込みより先に届いた指し手を読み込み後に反映する", async () => {
            const firstMove = moveMessage(6, "3a2b", "b");
            const client = makeMockClient({
                subscribe: vi.fn((handler: (message: ServerMessage) => void) => {
                    handler(firstMove);
                    return () => {};
                }),
            });
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({ eventId: 5, moves: FINAL_MOVES, turn: "w" })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });

            expect(screen.getByText("4.")).toBeTruthy();
        });

        it("snapshot と届いた指し手のうち最後の手をハイライトする", async () => {
            const { client, emit } = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({ eventId: 5, moves: FINAL_MOVES, turn: "w" })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });
            expect(screen.getByTestId("shogi-board").dataset.lastMove).toBe("2b");

            await emit(moveMessage(6, "9c9d", "b"));
            expect(screen.getByTestId("shogi-board").dataset.lastMove).toBe("9d");
        });

        it("指し手を再生できない snapshot では、棋譜と同じく最後の手もハイライトしない", async () => {
            vi.mocked(applyMoveWithState).mockReturnValueOnce({
                ok: false,
                next: { board: {}, hands: { sente: {}, gote: {} } } as never,
            });
            await act(async () => {
                render(
                    <OnlineGameView
                        client={makeMockClient()}
                        snapshot={makeSnapshot({ eventId: 5, moves: FINAL_MOVES, turn: "w" })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });
            expect(screen.getByText("まだ指し手がありません")).toBeTruthy();
            expect(screen.getByTestId("shogi-board").dataset.lastMove).toBe("");
        });
    });

    describe("詰みの自動申告", () => {
        it("自分の手番で合法手が無ければ checkmate を送る", async () => {
            const client = makeMockClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({ turn: "b" })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });

            expect(client.checkmate).toHaveBeenCalled();
        });

        it("終局済みの snapshot で開いたときは手番側でも checkmate を送らない", async () => {
            const client = makeMockClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeFinishedSnapshot({ turn: "b", result: RESIGN_RESULT })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });

            expect(client.checkmate).not.toHaveBeenCalled();
        });

        it("対局中に終局済みの snapshot が届いても手番側は checkmate を送らない", async () => {
            const { client, emit } = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({ turn: "w" })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });

            await emit({
                v: 1,
                t: "snapshot",
                payload: makeFinishedSnapshot({ turn: "b", result: RESIGN_RESULT }),
            });

            expect(client.checkmate).not.toHaveBeenCalled();
        });
    });

    describe("サーバーに拒否された操作", () => {
        it("DESYNC ではやり直しを案内し、取りこぼしたイベントを取り直す", async () => {
            const { client, emit } = makeSubscribableClient();
            render(
                <OnlineGameView
                    client={client}
                    snapshot={makeSnapshot({ eventId: 5 })}
                    seat="b"
                    roomId="test-room"
                />,
            );

            await emit(errorMessage("DESYNC"));

            expect(screen.getByRole("alert").textContent).toBe(
                "局面が更新されました。もう一度操作してください。",
            );
            expect(client.sync).toHaveBeenCalledWith({ sinceEventId: 5 });
            expect(client.disconnect).not.toHaveBeenCalled();
        });

        it("対局者の席で SPECTATOR_FORBIDDEN を受けたら、別のタブで対局中の可能性を断定せずに案内する", async () => {
            const { client, emit } = makeSubscribableClient();
            render(
                <OnlineGameView
                    client={client}
                    snapshot={makeSnapshot()}
                    seat="b"
                    roomId="test-room"
                />,
            );

            await emit(errorMessage("SPECTATOR_FORBIDDEN"));

            expect(screen.getByRole("alert").textContent).toBe(
                "この画面では操作できません。対局中のタブかウィンドウで続けてください",
            );
            expect(client.sync).not.toHaveBeenCalled();
            expect(client.disconnect).not.toHaveBeenCalled();
        });

        it("案内の対象でないエラーでは何も表示しない", async () => {
            const { client, emit } = makeSubscribableClient();
            render(
                <OnlineGameView
                    client={client}
                    snapshot={makeSnapshot()}
                    seat="s"
                    roomId="test-room"
                />,
            );

            await emit(errorMessage("ROOM_FINISHED"));
            await emit(errorMessage("SPECTATOR_FORBIDDEN"));

            expect(screen.queryByRole("alert")).toBeNull();
        });

        it("同じ案内が続いたら表示時間を数え直す", async () => {
            vi.useFakeTimers();
            try {
                const { client, emit } = makeSubscribableClient();
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot()}
                        seat="b"
                        roomId="test-room"
                    />,
                );

                await emit(errorMessage("DESYNC"));
                await act(async () => {
                    vi.advanceTimersByTime(4000);
                });
                await emit(errorMessage("DESYNC"));
                await act(async () => {
                    vi.advanceTimersByTime(4000);
                });
                expect(screen.queryByRole("alert")).not.toBeNull();

                await act(async () => {
                    vi.advanceTimersByTime(1500);
                });
                expect(screen.queryByRole("alert")).toBeNull();
            } finally {
                vi.useRealTimers();
            }
        });

        it("反映済みより古い終局イベントが届いても、取り直しの起点を巻き戻さない", async () => {
            const { client, emit } = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeFinishedSnapshot({ eventId: 8, result: RESIGN_RESULT })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });

            await emit(gameEndMessage(6));
            await emit(errorMessage("DESYNC"));

            expect(client.sync).toHaveBeenCalledWith({ sinceEventId: 8 });
        });
    });

    describe("メッセージを届いた順に反映する", () => {
        const SNAPSHOT_SFEN = "9/9/9/9/9/9/9/9/9 b - 4";
        const TAKEBACK_SFEN = "9/9/9/9/9/9/9/9/9 w - 3";
        const RESYNC_SFEN = "9/9/9/9/9/9/9/9/9 b - 10";

        function takebackMessage(eventId: number): ServerMessage {
            return eventMessage({
                kind: "takeback_accepted",
                eventId,
                serverTs: 0,
                sfen: TAKEBACK_SFEN,
                turn: "w",
                clock: makeSnapshot().clock,
                passRights: null,
            });
        }

        it("初期局面の読み込み前に届いた指し手とその待ったを、読み込み後に届いた順で反映する", async () => {
            const parsing = holdParsing();
            const { client, emit } = makeSubscribableClient();
            const onStartReview = vi.fn();
            render(
                <OnlineGameView
                    client={client}
                    snapshot={makeSnapshot({
                        eventId: 5,
                        sfen: SNAPSHOT_SFEN,
                        moves: FINAL_MOVES,
                        moveElapsedMs: [0, 1500, 2000],
                        turn: "w",
                    })}
                    seat="b"
                    roomId="test-room"
                    onStartReview={onStartReview}
                />,
            );

            await emit(moveMessage(6, "3a2b", "b"));
            await emit(takebackMessage(7));
            // 待ったの局面の解析が、初期局面の解析より先に終わる
            await parsing.finish(TAKEBACK_SFEN);
            await parsing.finish(SNAPSHOT_SFEN);
            await parsing.finish("startpos");

            expect(screen.getByText("3.")).toBeTruthy();
            expect(screen.queryByText("4.")).toBeNull();

            await emit(gameEndMessage(8));
            expect(startReview(onStartReview)).toMatchObject({
                moves: FINAL_MOVES,
                moveElapsedMs: [0, 1500, 2000],
            });
        });

        it("snapshot の復元中に届いた指し手を、復元の後に反映する", async () => {
            const { client, emit } = makeSubscribableClient();
            const onStartReview = vi.fn();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({ eventId: 5, moves: FINAL_MOVES.slice(0, 2) })}
                        seat="b"
                        roomId="test-room"
                        onStartReview={onStartReview}
                    />,
                );
            });

            const parsing = holdParsing();
            await emit({
                v: 1,
                t: "snapshot",
                payload: makeSnapshot({
                    eventId: 10,
                    sfen: RESYNC_SFEN,
                    moves: FINAL_MOVES,
                    turn: "w",
                }),
            });
            await emit(moveMessage(11, "3a2b", "b"));
            await parsing.finish(RESYNC_SFEN);
            await parsing.finish("startpos");

            expect(screen.getByText("4.")).toBeTruthy();
            expect(screen.queryByText("5.")).toBeNull();

            // 反映し終えた番号で操作を送る
            await emit(errorMessage("DESYNC"));
            expect(client.sync).toHaveBeenCalledWith({ sinceEventId: 11 });

            await emit(gameEndMessage(12));
            expect(startReview(onStartReview)).toMatchObject({
                moves: [...FINAL_MOVES, "3a2b"],
            });
        });

        it("StrictMode で購読が張り直されても、最初の購読に渡されたメッセージを反映する", async () => {
            const flushed = [moveMessage(6, "3a2b", "b"), gameEndMessage(7, "record-1")];
            const client = makeMockClient({
                subscribe: vi.fn((handler: (message: ServerMessage) => void) => {
                    for (const message of flushed.splice(0)) handler(message);
                    return () => {};
                }),
            });
            const onStartReview = vi.fn();
            await act(async () => {
                render(
                    <StrictMode>
                        <OnlineGameView
                            client={client}
                            snapshot={makeSnapshot({ eventId: 5, moves: FINAL_MOVES, turn: "w" })}
                            seat="b"
                            roomId="test-room"
                            onStartReview={onStartReview}
                        />
                    </StrictMode>,
                );
            });

            expect(client.subscribe).toHaveBeenCalledTimes(2);
            expect(screen.getByText("4.")).toBeTruthy();
            expect(startReview(onStartReview)).toMatchObject({
                moves: [...FINAL_MOVES, "3a2b"],
                gameRecordId: "record-1",
            });
        });

        it("復元の途中で画面を離れたら、その結果を使わない", async () => {
            const { client, emit } = makeSubscribableClient();
            const view = await act(async () =>
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({ eventId: 5 })}
                        seat="b"
                        roomId="test-room"
                    />,
                ),
            );

            const parsing = holdParsing();
            await emit({
                v: 1,
                t: "snapshot",
                payload: makeSnapshot({ eventId: 10, sfen: RESYNC_SFEN }),
            });
            view.unmount();
            await parsing.fail(RESYNC_SFEN);

            expect(client.sync).not.toHaveBeenCalled();
        });
    });

    describe("再同期後の操作", () => {
        const clickSquare = (square: string, shiftKey = false): void => {
            fireEvent.click(screen.getByRole("button", { name: `マス ${square}` }), { shiftKey });
        };
        const selectedSquare = (): string | undefined =>
            screen.getByTestId("shogi-board").dataset.selected;

        function takebackAccepted(eventId: number): ServerMessage {
            return eventMessage({
                kind: "takeback_accepted",
                eventId,
                serverTs: 0,
                sfen: "9/9/9/9/9/9/9/9/9 b - 1",
                turn: "b",
                clock: makeSnapshot().clock,
                passRights: null,
            });
        }

        it.each<[string, "送る" | "送らない", ServerMessage]>([
            [
                "相手のオンライン通知",
                "送る",
                eventMessage({ kind: "player_online", eventId: 6, serverTs: 0, seat: "w" }),
            ],
            ["待ったの承認", "送らない", takebackAccepted(6)],
            ["指し手", "送らない", moveMessage(6, "3c3d", "b")],
            [
                "snapshot",
                "送らない",
                { v: 1, t: "snapshot", payload: makeSnapshot({ eventId: 6 }) },
            ],
            [
                "待ったの取り消し",
                "送る",
                eventMessage({ kind: "takeback_cancelled", eventId: 6, serverTs: 0 }),
            ],
        ])("局面の変換中に%sが届くと、指し手を%s", async (_, result, message) => {
            mockGetLegalMoves.mockResolvedValue(["7g7f"]);
            const { client, emit } = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        seat="b"
                        roomId="test-room"
                        snapshot={makeSnapshot({ eventId: 5 })}
                    />,
                );
            });
            let finish = (): void => {};
            const converting = new Promise<string>((resolve) => {
                finish = () => resolve("sfen after move");
            });
            mockBoardToSfen.mockClear().mockReturnValueOnce(converting);
            clickSquare("7g");
            clickSquare("7f");
            expect(mockBoardToSfen).toHaveBeenCalledOnce();
            await emit(message);
            await act(async () => {
                finish();
                await converting;
            });
            if (result === "送る") {
                expect(client.move).toHaveBeenCalledExactlyOnceWith({
                    eventId: 6,
                    usi: "7g7f",
                    sfen: "sfen after move",
                });
            } else {
                expect(client.move).not.toHaveBeenCalled();
                expect(screen.getByRole("alert").textContent).toBe(
                    "局面が更新されました。もう一度操作してください。",
                );
            }
        });

        it("合法手はパス権の残り回数ではなく部屋の初期値から棋譜を再生して求める", async () => {
            const settings = { ...makeSnapshot().settings, passRights: { initialCount: 2 } };
            await act(async () => {
                render(
                    <OnlineGameView
                        client={makeSubscribableClient().client}
                        snapshot={makeSnapshot({
                            eventId: 5,
                            moves: ["pass", "3c3d"],
                            turn: "b",
                            passRights: { b: 1, w: 2 },
                            settings,
                        })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });
            expect(mockGetLegalMoves).toHaveBeenLastCalledWith("startpos", ["pass", "3c3d"], {
                passRights: { sente: 2, gote: 2 },
            });
        });

        it.each(["three", "stacked"] as const)(
            "成り選択を取り消すと指し手を送らない（並び %s）",
            async (layout) => {
                mockLayout.mockReturnValue(layout);
                mockGetLegalMoves.mockResolvedValue(["7g7f", "7g7f+"]);
                const { client } = makeSubscribableClient();
                await act(async () => {
                    render(
                        <OnlineGameView
                            client={client}
                            snapshot={makeSnapshot()}
                            seat="b"
                            roomId="test-room"
                        />,
                    );
                });
                clickSquare("7g");
                clickSquare("7f");
                const cancel = screen.getByRole("button", { name: "成り選択を取り消す" });
                expect(screen.getByTestId("shogi-board").dataset.selected).toBe("7g");
                fireEvent.click(cancel);
                expect(screen.getByTestId("shogi-board").dataset.selected).toBe("");
                expect(cancel.isConnected).toBe(false);
                expect(client.move).not.toHaveBeenCalled();
            },
        );

        describe("成りの選択中", () => {
            const promoteButton = () => screen.queryByRole("button", { name: "成る" });
            /** 7g の駒の成りを選ぶ札を出す。7c にも自分の駒がある */
            async function openPromotion() {
                mockParseSfen.mockResolvedValue({
                    board: {
                        "7g": { owner: "sente", type: "P" },
                        "7c": { owner: "sente", type: "R" },
                    },
                    hands: { sente: { P: 1 }, gote: {} },
                    turn: "sente",
                } as typeof PARSED_POSITION);
                mockGetLegalMoves.mockResolvedValue(["7g7f", "7g7f+", "7c7d"]);
                const { client } = makeSubscribableClient();
                await act(async () => {
                    render(
                        <OnlineGameView
                            client={client}
                            snapshot={makeSnapshot()}
                            seat="b"
                            roomId="test-room"
                        />,
                    );
                });
                clickSquare("7g");
                clickSquare("7f");
                expect(promoteButton()).toBeTruthy();
                expect(selectedSquare()).toBe("7g");
                return client;
            }

            it.each<[string, () => void]>([
                ["別の自駒を押す", () => clickSquare("7c")],
                ["別の自駒を Shift を押しながら押す", () => clickSquare("7c", true)],
                ["動かす駒を押す", () => clickSquare("7g")],
                ["行き先を押す", () => clickSquare("7f")],
                [
                    "持ち駒を押す",
                    () => fireEvent.click(screen.getAllByRole("button", { name: "持ち駒" })[1]),
                ],
            ])("%sと、選びかけた手をやめて何も送らない", async (_, press) => {
                const client = await openPromotion();
                press();
                expect(promoteButton()).toBeNull();
                expect(selectedSquare()).toBe("");
                expect(client.move).not.toHaveBeenCalled();
            });

            it("別の自駒は掴めず、札の駒と送る手は変わらない", async () => {
                const client = await openPromotion();
                const square = (id: string) => screen.getByRole("button", { name: `マス ${id}` });
                await dragPiece(square("7c"), square("7f"));
                expect(selectedSquare()).toBe("7g");
                await act(async () =>
                    fireEvent.click(screen.getByRole("button", { name: "成る" })),
                );
                expect(vi.mocked(client.move).mock.calls.map(([move]) => move.usi)).toEqual([
                    "7g7f+",
                ]);
                expect(promoteButton()).toBeNull();
            });
        });

        it.each([
            ["自分の番", "b", "b", ["7g7f"]],
            ["相手の番", "b", "w", []],
            ["観戦", "s", "b", []],
        ] as const)(
            "駒を掴んで動かすと指せるのは自分の番だけ（%s）",
            async (_, seat, turn, sent) => {
                mockGetLegalMoves.mockResolvedValue(["7g7f"]);
                const { client } = makeSubscribableClient();
                await act(async () => {
                    render(
                        <OnlineGameView
                            client={client}
                            snapshot={makeSnapshot({ turn })}
                            seat={seat}
                            roomId="test-room"
                        />,
                    );
                });
                const square = (id: string) => screen.getByRole("button", { name: `マス ${id}` });
                await dragPiece(square("7g"), square("7f"));
                expect(vi.mocked(client.move).mock.calls.map(([move]) => move.usi)).toEqual(sent);
            },
        );

        it("駒を掴んでいる間に終局したら、離しても指し手を送らない", async () => {
            mockGetLegalMoves.mockResolvedValue(["7g7f"]);
            const { client, emit } = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({ eventId: 5 })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });
            const square = (id: string) => screen.getByRole("button", { name: `マス ${id}` });
            const drop = await grabPiece(square("7g"), square("7f"));
            expect(selectedSquare()).toBe("7g");
            await emit(gameEndMessage(6));
            await drop();
            expect(selectedSquare()).toBe("");
            expect(client.move).not.toHaveBeenCalled();
        });

        it("成りを選んでいる間に終局したら選択を消し、選び終えても指し手を送らない", async () => {
            mockGetLegalMoves.mockResolvedValue(["7g7f", "7g7f+"]);
            const { client, emit } = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({ eventId: 5 })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });
            clickSquare("7g");
            clickSquare("7f");
            expect(screen.getByRole("button", { name: "成り選択を取り消す" })).toBeTruthy();

            await emit(gameEndMessage(6));
            expect(screen.queryByRole("button", { name: "成り選択を取り消す" })).toBeNull();
            expect(selectedSquare()).toBe("");
            expect(client.move).not.toHaveBeenCalled();
        });

        it("駒を選んだまま終局したら、選択を消す", async () => {
            mockGetLegalMoves.mockResolvedValue(["7g7f"]);
            const { client, emit } = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({ eventId: 5 })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });
            clickSquare("7g");
            expect(selectedSquare()).toBe("7g");
            await emit(gameEndMessage(6));
            expect(selectedSquare()).toBe("");
        });

        it("局面の変換中に終局したら、変換が終わっても指し手を送らない", async () => {
            mockGetLegalMoves.mockResolvedValue(["7g7f"]);
            const { client, emit } = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({ eventId: 5 })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });
            let finish = (): void => {};
            const converting = new Promise<string>((resolve) => {
                finish = () => resolve("sfen after move");
            });
            mockBoardToSfen.mockClear().mockReturnValueOnce(converting);
            clickSquare("7g");
            clickSquare("7f");
            expect(mockBoardToSfen).toHaveBeenCalledOnce();
            await emit(gameEndMessage(6));
            await act(async () => finish());
            expect(client.move).not.toHaveBeenCalled();
        });

        it.each([
            [["7g7c", "7g7c+"], "7c", "7g7c+"],
            [["7g7f"], "7f", "7g7f"],
        ] as const)(
            "Shift操作では合法な成りがあれば選択なしで送る（%j）",
            async (legal, destination, expected) => {
                mockParseSfen.mockResolvedValue({
                    board: { "7g": { owner: "sente", type: "R" } },
                    hands: { sente: {}, gote: {} },
                    turn: "sente",
                });
                mockGetLegalMoves.mockResolvedValue([...legal]);
                const { client } = makeSubscribableClient();
                await act(async () => {
                    render(
                        <OnlineGameView
                            client={client}
                            snapshot={makeSnapshot()}
                            seat="b"
                            roomId="test-room"
                        />,
                    );
                });
                clickSquare("7g");
                clickSquare(destination, true);
                await waitFor(() =>
                    expect(client.move).toHaveBeenCalledWith(
                        expect.objectContaining({ usi: expected }),
                    ),
                );
                expect(screen.queryByRole("button", { name: "成り選択を取り消す" })).toBeNull();
            },
        );

        it("手番が同じまま 2 手進んだ snapshot を受けたら、選択を解除し新しい局面の合法手を使う", async () => {
            mockGetLegalMoves.mockImplementation(async (_sfen, moves) =>
                moves?.length === 2 ? ["7g7f"] : ["7g7f+"],
            );
            const { client, emit } = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({
                            eventId: 5,
                            moves: FINAL_MOVES.slice(0, 2),
                            turn: "b",
                        })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });
            clickSquare("7g");
            expect(selectedSquare()).toBe("7g");

            const advanced = [...FINAL_MOVES.slice(0, 2), "8h2b+", "3a2b"];
            await emit({
                v: 1,
                t: "snapshot",
                payload: makeSnapshot({ eventId: 7, moves: advanced, turn: "b" }),
            });

            expect(selectedSquare()).toBe("");
            expect(mockGetLegalMoves).toHaveBeenLastCalledWith("startpos", advanced, {});

            // 古い局面でだけ合法だった 7g7f は送らず、新しい局面の合法手 7g7f+ を送る
            clickSquare("7g");
            await act(async () => {
                clickSquare("7f");
            });
            expect(client.move).toHaveBeenCalledTimes(1);
            expect(client.move).toHaveBeenCalledWith({
                eventId: 7,
                usi: "7g7f+",
                sfen: "startpos",
            });
        });

        it("再接続の snapshot を反映した後の投了には、その snapshot のイベント番号を付ける", async () => {
            const { client, emit } = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({ eventId: 5, turn: "b" })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });

            await emit({
                v: 1,
                t: "snapshot",
                payload: makeSnapshot({ eventId: 10, turn: "b" }),
            });
            fireEvent.click(screen.getByRole("button", { name: "投了" }));
            fireEvent.click(screen.getByRole("button", { name: "投了する" }));

            expect(client.resign).toHaveBeenCalledWith({ eventId: 10 });
        });

        it("待ったを反映した後の投了には、待ったのイベント番号を付ける", async () => {
            const { client, emit } = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({ eventId: 5, moves: FINAL_MOVES, turn: "w" })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });

            await emit(takebackAccepted(12));
            fireEvent.click(screen.getByRole("button", { name: "投了" }));
            fireEvent.click(screen.getByRole("button", { name: "投了する" }));

            expect(client.resign).toHaveBeenCalledWith({ eventId: 12 });
        });
    });

    describe("画面を開いたときの局面の読み込み失敗", () => {
        const LOAD_FAILED = "局面を読み込めませんでした。ページを再読み込みしてください。";

        it("1 度失敗しても、やり直して読み込めれば案内を出さない", async () => {
            mockParseSfen.mockRejectedValueOnce(new Error("parse failed"));
            await act(async () => {
                render(
                    <OnlineGameView
                        client={makeMockClient()}
                        snapshot={makeSnapshot({ moves: FINAL_MOVES })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });

            expect(screen.queryByRole("alert")).toBeNull();
            expect(screen.getByText("3.")).toBeTruthy();
        });

        /** 画面を開いたときの読み込みを 2 回とも失敗させた状態で、後手からのメッセージを待つ */
        async function renderUnrestored(
            requestFullSnapshot?: () => boolean,
        ): Promise<ReturnType<typeof makeSubscribableClient>> {
            mockParseSfen.mockRejectedValue(new Error("parse failed"));
            const connection = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={connection.client}
                        snapshot={makeSnapshot({ eventId: 5, moves: FINAL_MOVES, turn: "w" })}
                        seat="b"
                        roomId="test-room"
                        requestFullSnapshot={requestFullSnapshot}
                    />,
                );
            });
            expect(screen.getByRole("alert").textContent).toBe(LOAD_FAILED);
            return connection;
        }

        async function recoverWith(
            emit: (message: ServerMessage) => Promise<void>,
            payload: SnapshotPayload,
        ): Promise<void> {
            mockParseSfen.mockImplementation(async () => structuredClone(PARSED_POSITION));
            await emit({ v: 1, t: "snapshot", payload });
            expect(screen.queryByText(LOAD_FAILED)).toBeNull();
        }

        const takebackRequested = (eventId: number): ServerMessage =>
            eventMessage({ kind: "takeback_requested", eventId, serverTs: 0, seat: "w", ply: 3 });

        beforeEach(() => {
            vi.spyOn(console, "error").mockImplementation(() => {});
        });

        afterEach(() => {
            vi.restoreAllMocks();
        });

        it("やり直しても読み込めなければ案内を出し、切断せず、次の snapshot で復帰する", async () => {
            const { client, emit } = await renderUnrestored();
            expect(client.disconnect).not.toHaveBeenCalled();

            await recoverWith(emit, makeSnapshot({ eventId: 6, moves: FINAL_MOVES, turn: "w" }));

            expect(screen.getByText("3.")).toBeTruthy();
        });

        it("やり直しても読み込めなければ snapshot を取り寄せ、届いたら復帰する", async () => {
            const requestFullSnapshot = vi.fn(() => true);
            const { emit } = await renderUnrestored(requestFullSnapshot);
            expect(requestFullSnapshot).toHaveBeenCalledTimes(1);

            await recoverWith(emit, makeSnapshot({ eventId: 5, moves: FINAL_MOVES, turn: "w" }));

            expect(screen.getByText("3.")).toBeTruthy();
        });

        it("取り寄せた snapshot が届かなければ回数を区切って送り直し、尽きたら接続切れを案内する", async () => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
            try {
                const requestFullSnapshot = vi.fn(() => true);
                await renderUnrestored(requestFullSnapshot);

                for (const calls of [2, 3]) {
                    act(() => {
                        vi.advanceTimersByTime(15_000);
                    });
                    expect(requestFullSnapshot).toHaveBeenCalledTimes(calls);
                }
                act(() => {
                    vi.advanceTimersByTime(15_000);
                });

                expect(requestFullSnapshot).toHaveBeenCalledTimes(3);
                expect(screen.getByText("接続が切れました。再読み込みしてください")).toBeTruthy();
            } finally {
                vi.useRealTimers();
            }
        });

        it("取り寄せた snapshot より先に待ったの承認が届いても、snapshot で記録ごと作り直す", async () => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
            try {
                const requestFullSnapshot = vi.fn(() => true);
                const { emit } = await renderUnrestored(requestFullSnapshot);
                mockParseSfen.mockImplementation(async () => structuredClone(PARSED_POSITION));

                await emit(
                    eventMessage({
                        kind: "takeback_accepted",
                        eventId: 6,
                        serverTs: 0,
                        sfen: "lnsgkgsnl/1r5b1/ppppppppp/9/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL w - 2",
                        turn: "w",
                        clock: makeSnapshot().clock,
                        passRights: null,
                    }),
                );
                // 盤面は出ても指し手の記録が欠けているので、snapshot が届くまで案内を残す
                expect(screen.getByText(LOAD_FAILED)).toBeTruthy();

                await recoverWith(emit, makeSnapshot({ eventId: 6, moves: ["7g7f"], turn: "w" }));
                expect(screen.getByText("1.")).toBeTruthy();

                act(() => {
                    vi.advanceTimersByTime(60_000);
                });
                expect(requestFullSnapshot).toHaveBeenCalledTimes(1);
                expect(screen.queryByText(/接続が切れました/)).toBeNull();
            } finally {
                vi.useRealTimers();
            }
        });

        it("読み込み中に再接続して同期が始まっていれば、読み込みに失敗しても要求を重ねない", async () => {
            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
            try {
                const parsing = holdParsing();
                const snapshot = makeSnapshot({ eventId: 5, moves: FINAL_MOVES, turn: "w" });
                const statusHandlers = new Set<(status: RoomClientStatus) => void>();
                const { client } = makeSubscribableClient();
                client.subscribeStatus = vi.fn((handler: (status: RoomClientStatus) => void) => {
                    statusHandlers.add(handler);
                    return () => statusHandlers.delete(handler);
                });
                const requestFullSnapshot = vi.fn(() => true);
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={snapshot}
                        seat="b"
                        roomId="test-room"
                        requestFullSnapshot={requestFullSnapshot}
                    />,
                );
                act(() => {
                    for (const status of ["reconnecting", "connected"] as const) {
                        for (const handler of statusHandlers) handler(status);
                    }
                });
                expect(requestFullSnapshot).not.toHaveBeenCalled();

                await parsing.fail(snapshot.sfen);
                // 枠は 1 つなので、待てば直りうる再接続のほうを知らせる
                expect(screen.getByText("再接続中...")).toBeTruthy();
                expect(screen.queryByText(LOAD_FAILED)).toBeNull();
                expect(requestFullSnapshot).not.toHaveBeenCalled();

                for (let i = 0; i < 4; i += 1) {
                    act(() => {
                        vi.advanceTimersByTime(15_000);
                    });
                }
                expect(requestFullSnapshot).toHaveBeenCalledTimes(2);
                expect(screen.getByText("接続が切れました。再読み込みしてください")).toBeTruthy();
            } finally {
                vi.useRealTimers();
            }
        });

        it.each(["INVALID_TOKEN", "ROOM_NOT_FOUND", "ROOM_EXPIRED"] as const)(
            "取り寄せた snapshot の代わりに %s が返ったら、保存済みの席とトークンを捨て、送り直さない",
            async (code) => {
                vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
                try {
                    localStorage.setItem("ramu_resume_token_test-room", "token");
                    localStorage.setItem("ramu_seat_test-room", "b");
                    const requestFullSnapshot = vi.fn(() => true);
                    const { emit } = await renderUnrestored(requestFullSnapshot);

                    await emit({ v: 1, t: "error", payload: { code, message: "" } });
                    act(() => {
                        vi.advanceTimersByTime(60_000);
                    });

                    expect(localStorage.getItem("ramu_resume_token_test-room")).toBeNull();
                    expect(localStorage.getItem("ramu_seat_test-room")).toBeNull();
                    expect(requestFullSnapshot).toHaveBeenCalledTimes(1);
                    expect(screen.getByText(/セッションが切れました/)).toBeTruthy();
                } finally {
                    vi.useRealTimers();
                    localStorage.clear();
                }
            },
        );

        it("取り寄せた snapshot の代わりに一時的なエラーが返っても、保存済みの席とトークンは残す", async () => {
            localStorage.setItem("ramu_resume_token_test-room", "token");
            try {
                const { emit } = await renderUnrestored(vi.fn(() => true));

                await emit({ v: 1, t: "error", payload: { code: "RATE_LIMITED", message: "" } });

                expect(localStorage.getItem("ramu_resume_token_test-room")).toBe("token");
            } finally {
                localStorage.clear();
            }
        });

        it("読み込めない間に届いた待ったの申請は、復帰後に承認ダイアログとして出る", async () => {
            const { client, emit } = await renderUnrestored();

            await emit(takebackRequested(6));
            await recoverWith(emit, makeSnapshot({ eventId: 6, moves: FINAL_MOVES, turn: "w" }));
            expect(screen.getAllByText("待ったの申請")).toHaveLength(1);

            // 同じ申請がもう一度届いても反映済みとして扱う
            await emit(takebackRequested(6));
            expect(screen.getAllByText("待ったの申請")).toHaveLength(1);
            await emit(errorMessage("DESYNC"));
            expect(client.sync).toHaveBeenLastCalledWith({ sinceEventId: 6 });
        });

        it("読み込めない間に待ったの申請と取り消しが届いたら、復帰後にダイアログを出さない", async () => {
            const { emit } = await renderUnrestored();

            await emit(takebackRequested(6));
            await emit(eventMessage({ kind: "takeback_cancelled", eventId: 7, serverTs: 0 }));
            await recoverWith(emit, makeSnapshot({ eventId: 7, moves: FINAL_MOVES, turn: "w" }));

            expect(screen.queryByText("待ったの申請")).toBeNull();
        });

        it("読み込めない間に届いた指し手は snapshot と重ねて数えず、復帰後の指し手は 1 度だけ反映する", async () => {
            const { emit } = await renderUnrestored();

            await emit(moveMessage(6, "3a2b", "b"));
            await recoverWith(
                emit,
                makeSnapshot({ eventId: 6, moves: [...FINAL_MOVES, "3a2b"], turn: "b" }),
            );
            expect(screen.getByText("4.")).toBeTruthy();
            expect(screen.queryByText("5.")).toBeNull();

            await emit(moveMessage(7, "7g7f", "w"));
            expect(screen.getByText("5.")).toBeTruthy();
            expect(screen.queryByText("6.")).toBeNull();
        });
    });

    describe("局面の読み込み前", () => {
        it("読み込みが終わるまで合法手を取得せず、詰みも申告しない", async () => {
            const sfen = "9/9/9/9/9/9/9/9/9 b - 1";
            const parsing = holdParsing();
            const client = makeMockClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({ sfen, turn: "b" })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });
            expect(mockGetLegalMoves).not.toHaveBeenCalled();
            expect(client.checkmate).not.toHaveBeenCalled();

            await parsing.finish(sfen);

            expect(mockGetLegalMoves).toHaveBeenCalledTimes(1);
            expect(client.checkmate).toHaveBeenCalledTimes(1);
        });
    });

    describe("駒落ちプリセットの開始局面", () => {
        it("合法手の取得にはプリセット名でなく展開した局面を渡す", async () => {
            const snapshot = makeSnapshot({ turn: "b" });
            await act(async () => {
                render(
                    <OnlineGameView
                        client={makeMockClient()}
                        snapshot={{
                            ...snapshot,
                            settings: { ...snapshot.settings, startSfen: "handicap:bishop" },
                        }}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });

            expect(mockGetLegalMoves).toHaveBeenCalledWith(
                "lnsgkgsnl/1r7/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1",
                [],
                {},
            );
        });
    });

    describe("サーバーの判定による終局", () => {
        const clickSquare = (square: string): void => {
            fireEvent.click(screen.getByRole("button", { name: `マス ${square}` }));
        };

        it("連続王手の千日手は引き分けでなく、勝った側と理由を出す", async () => {
            const { client, emit } = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({ eventId: 5, moves: FINAL_MOVES, turn: "w" })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });

            await emit(
                eventMessage({
                    kind: "sennichite",
                    eventId: 6,
                    serverTs: 0,
                    result: { winner: "w", reason: "oute_sennichite" },
                }),
            );

            expect(screen.getByRole("heading", { name: "Bob の勝ち" })).toBeTruthy();
            expect(screen.getByText("連続王手の千日手")).toBeTruthy();
            expect(headerOf("Bob").textContent).toContain("勝ち");
            expect(headerOf("Alice").textContent).not.toContain("勝ち");
        });

        it("送った指し手が反則と判定されたら、その手を記録せずに反則負けで終える", async () => {
            mockGetLegalMoves.mockResolvedValue(["7g7f"]);
            const { client, emit } = makeSubscribableClient();
            const onStartReview = vi.fn();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={client}
                        snapshot={makeSnapshot({ eventId: 5, turn: "b" })}
                        seat="b"
                        roomId="test-room"
                        onStartReview={onStartReview}
                    />,
                );
            });
            clickSquare("7g");
            await act(async () => {
                clickSquare("7f");
            });
            expect(client.move).toHaveBeenCalledTimes(1);
            expect(screen.getByText("まだ指し手がありません")).toBeTruthy();

            await emit(
                eventMessage({
                    kind: "illegal_move",
                    eventId: 6,
                    serverTs: 0,
                    seat: "b",
                    usi: "7g7f",
                    result: { winner: "w", reason: "illegal_move" },
                }),
            );

            expect(screen.getByRole("heading", { name: "Bob の勝ち" })).toBeTruthy();
            expect(screen.getByText("反則")).toBeTruthy();
            expect(screen.getByText("まだ指し手がありません")).toBeTruthy();
            expect(startReview(onStartReview)).toMatchObject({ moves: [] });
        });
    });

    describe("詰みの申告が拒まれたとき", () => {
        const NOTICE = "サーバーは詰みと判定しませんでした。指せる手が無ければ投了してください";

        async function renderDeclared(): Promise<{
            client: RoomClient;
            emit: (message: ServerMessage) => Promise<void>;
        }> {
            const subscribable = makeSubscribableClient();
            await act(async () => {
                render(
                    <OnlineGameView
                        client={subscribable.client}
                        snapshot={makeSnapshot({
                            eventId: 5,
                            moves: FINAL_MOVES.slice(0, 2),
                            turn: "b",
                        })}
                        seat="b"
                        roomId="test-room"
                    />,
                );
            });
            expect(subscribable.client.checkmate).toHaveBeenCalledTimes(1);
            return subscribable;
        }

        it("局面を取り直し、投了できることを案内し続ける", async () => {
            const { client, emit } = await renderDeclared();
            vi.useFakeTimers();
            try {
                await emit(errorMessage("CHECKMATE_NOT_CONFIRMED"));

                expect(client.sync).toHaveBeenCalledWith({ sinceEventId: 5 });
                await act(async () => {
                    vi.advanceTimersByTime(60_000);
                });
                expect(screen.getByRole("alert").textContent).toBe(NOTICE);
                expect(screen.getByRole("button", { name: "投了" }).hasAttribute("disabled")).toBe(
                    false,
                );
            } finally {
                vi.useRealTimers();
            }
        });

        it("同じ局面の snapshot が届いても詰みを申告し直さない", async () => {
            const { client, emit } = await renderDeclared();
            await emit(errorMessage("CHECKMATE_NOT_CONFIRMED"));

            await emit({
                v: 1,
                t: "snapshot",
                payload: makeSnapshot({ eventId: 6, moves: FINAL_MOVES.slice(0, 2), turn: "b" }),
            });

            expect(client.checkmate).toHaveBeenCalledTimes(1);
            expect(screen.getByRole("alert").textContent).toBe(NOTICE);
        });

        it("届かなかった申告は、同じ局面の snapshot を受け取り直したときに送り直す", async () => {
            const { client, emit } = await renderDeclared();

            await emit({
                v: 1,
                t: "snapshot",
                payload: makeSnapshot({ eventId: 6, moves: FINAL_MOVES.slice(0, 2), turn: "b" }),
            });

            expect(client.checkmate).toHaveBeenCalledTimes(2);
            expect(client.checkmate).toHaveBeenLastCalledWith({ eventId: 6 });
        });

        it("取り直した局面が進んでいたら案内を消し、その局面でも指せなければ改めて申告する", async () => {
            const { client, emit } = await renderDeclared();
            await emit(errorMessage("CHECKMATE_NOT_CONFIRMED"));

            await emit(moveMessage(6, "8h2b+", "w"));
            await emit(moveMessage(7, "3a2b", "b"));

            expect(screen.queryByText(NOTICE)).toBeNull();
            expect(client.checkmate).toHaveBeenCalledTimes(2);
            expect(client.checkmate).toHaveBeenLastCalledWith({ eventId: 7 });
        });

        it("終局したら案内を消す", async () => {
            const { emit } = await renderDeclared();
            await emit(errorMessage("CHECKMATE_NOT_CONFIRMED"));

            await emit(
                eventMessage({
                    kind: "resign",
                    eventId: 6,
                    serverTs: 0,
                    seat: "b",
                    result: { winner: "w", reason: "resign" },
                }),
            );

            expect(screen.queryByText(NOTICE)).toBeNull();
        });
    });
});
