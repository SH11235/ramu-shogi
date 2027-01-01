import { isCheckmate, parseCsaGameRecord, replayMoves } from "@shogi/app-core";
import { createTranslator, loadCatalog, setActiveTranslator, t } from "@shogi/i18n";
import { installSourceTranslatorForTests } from "@shogi/i18n/testing";
import type {
    RshogiGameMeta,
    RshogiLiveMove,
    RshogiLiveSnapshot,
    RshogiTimeControl,
} from "@shogi/match-client";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, Profiler, type ReactNode, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    appendMoveEval,
    applyMoveToClocks,
    computeRemaining,
    deriveInByoyomi,
    deriveLiveCheckmatedSide,
    formatByoyomiClock,
    formatLiveTimeControl,
    type LiveClocks,
    moveDetailsToEvals,
    RshogiCsaLiveViewer,
    RshogiLiveMetaPanel,
    RshogiLiveMobileHeader,
    RshogiLiveScoreboard,
    resyncClockAnchor,
    setMoveEvalAtPly,
    summarizeMoveDetails,
} from "./rshogi-csa-live-viewer";
import { formatEval, MATE_WITHOUT_PLY } from "./shogi-match/utils/kifFormat";

let mountedMatches = 0;
/** ShogiMatch に最後に渡された、スマホの盤の上の表示。 */
let mobileHeader: ReactNode;
/** ShogiMatch に最後に渡された、棋譜を丸ごと受け取るたびに替わる印。 */
let reviewSource: object | undefined;
vi.mock("./shogi-match", () => ({
    ShogiMatch: ({
        initialReview,
        mobileHeaderContent,
        mobileReviewActions,
        reviewEmptyNote,
        reviewLeftContent,
        reviewTopContent,
    }: {
        initialReview?: {
            sfen?: string;
            moves?: string[];
            moveData?: unknown[];
            source?: object;
        };
        mobileHeaderContent?: ReactNode;
        mobileReviewActions?: ReactNode;
        reviewEmptyNote?: ReactNode;
        reviewLeftContent?: ReactNode;
        reviewTopContent?: ReactNode;
    }) => {
        mobileHeader = mobileHeaderContent;
        reviewSource = initialReview?.source;
        return (
            <div
                data-testid="shogi-match"
                // 盤の部品が作り直された数。作り直すと、見ていた手・反転・開いていた窓が消える。
                data-mount={useState(() => ++mountedMatches)[0]}
                data-move-count={initialReview?.moves?.length ?? 0}
                data-sfen={initialReview?.sfen ?? ""}
                data-move-data={JSON.stringify(initialReview?.moveData ?? null)}
            >
                {reviewTopContent}
                {reviewLeftContent}
                {reviewEmptyNote}
                {mobileReviewActions}
            </div>
        );
    },
}));

const META: RshogiGameMeta = { gameId: "game-1", senteName: "alice", goteName: "bob" };

/** 保存済み棋譜に切り替えたか。"ended" は開始前の部屋 (not-started) 以外の理由。 */
function savedRecordShown(reason?: "not-started" | "ended"): boolean {
    const element = document.querySelector<HTMLElement>("[data-static-fallback]");
    if (!element) return false;
    if (reason === undefined) return true;
    const isNotStarted = element.dataset.staticFallback === "not-started";
    return reason === "not-started" ? isNotStarted : !isNotStarted;
}

/** テスト用の clock 生成ヘルパ (秒読みフラグは既定 false)。 */
const mkClocks = (over: Partial<LiveClocks> & Pick<LiveClocks, "sideToMove">): LiveClocks => ({
    sente: 60_000,
    gote: 60_000,
    senteInByoyomi: false,
    goteInByoyomi: false,
    ...over,
});

const FISCHER: RshogiTimeControl = {
    kind: "fischer",
    mainSeconds: 60,
    byoyomiSeconds: 0,
    incrementSeconds: 5,
};
const COUNTDOWN: RshogiTimeControl = {
    kind: "countdown",
    mainSeconds: 600,
    byoyomiSeconds: 10,
};
const COUNTDOWN_MSEC: RshogiTimeControl = {
    kind: "countdown_msec",
    mainSeconds: 10,
    byoyomiSeconds: 0,
    byoyomiMilliseconds: 500,
};
const STOPWATCH: RshogiTimeControl = {
    kind: "stopwatch",
    mainSeconds: 900,
    byoyomiSeconds: 60,
};
const SUDDEN_DEATH: RshogiTimeControl = {
    kind: "countdown",
    mainSeconds: 300,
    byoyomiSeconds: 0,
};

class MockWebSocket {
    static instances: MockWebSocket[] = [];
    readyState = 0;
    sent: string[] = [];
    closeArgs?: { code: number; reason: string };
    onopen: (() => void) | null = null;
    onmessage: ((ev: { data: string }) => void) | null = null;
    onclose: ((ev: { code: number; reason: string; wasClean: boolean }) => void) | null = null;
    onerror: ((ev: Event) => void) | null = null;

    constructor(public readonly url: string) {
        MockWebSocket.instances.push(this);
    }

    send(data: string): void {
        this.sent.push(data);
    }

    close(code?: number, reason?: string): void {
        this.closeArgs = { code: code ?? 1000, reason: reason ?? "" };
    }

    fireOpen(): void {
        this.readyState = 1;
        this.onopen?.();
    }

    fireLines(lines: string[]): void {
        this.onmessage?.({ data: `${lines.join("\n")}\n` });
    }

    fireClose(code: number, reason = ""): void {
        this.readyState = 3;
        this.onclose?.({ code, reason, wasClean: code === 1000 });
    }
}

const LIVE_SNAPSHOT_LINES = [
    "##[MONITOR2] BEGIN game-1",
    "BEGIN Game_Summary",
    "Game_ID:game-1",
    "Name+:alice",
    "Name-:bob",
    "To_Move:+",
    "Black_Time_Remaining_Ms:600000",
    "White_Time_Remaining_Ms:600000",
    "END Game_Summary",
];

const buildLiveSnapshot = (moves: string[] = [], finalCode?: string): string[] => {
    const lines = [...LIVE_SNAPSHOT_LINES, ...moves];
    if (finalCode) lines.push(finalCode);
    lines.push("##[MONITOR2] END");
    return lines;
};

const buildTimedLiveSnapshot = (moves: string[] = []): string[] => {
    const lines = LIVE_SNAPSHOT_LINES.flatMap((line) =>
        line === "Black_Time_Remaining_Ms:600000"
            ? ["BEGIN Time", "Time_Unit:1sec", "Total_Time:600", "Byoyomi:10", "END Time", line]
            : [line],
    );
    return [...lines, ...moves, "##[MONITOR2] END"];
};

const createStaticGameFetch = (
    csa = "V2.2\nN+alice\nN-bob\nPI\n+\n+7776FU\n%TORYO\n",
    resultKind = "WIN_WHITE",
) =>
    vi.fn(
        async () =>
            new Response(
                JSON.stringify({
                    game_id: "game-1",
                    csa,
                    meta: {
                        game_id: "game-1",
                        black_handle: "alice",
                        white_handle: "bob",
                        result_kind: resultKind,
                        end_reason: "RESIGN",
                    },
                }),
                { status: 200, headers: { "content-type": "application/json" } },
            ),
    ) as unknown as typeof fetch;

const createStaticGameNotFoundFetch = () =>
    vi.fn(async () => new Response("not found", { status: 404 })) as unknown as typeof fetch;

const createStaticGameFailureFetch = () =>
    vi.fn(async () => {
        throw new Error("fallback exploded");
    }) as unknown as typeof fetch;

const createInvalidStaticGameFetch = () =>
    vi.fn(
        async () =>
            new Response(
                JSON.stringify({
                    game_id: "game-1",
                    csa: "not csa",
                    meta: {
                        game_id: "game-1",
                        black_handle: "alice",
                        white_handle: "bob",
                        result_kind: "WIN_WHITE",
                        end_reason: "RESIGN",
                    },
                }),
                { status: 200, headers: { "content-type": "application/json" } },
            ),
    ) as unknown as typeof fetch;

describe("RshogiCsaLiveViewer: static fallback", () => {
    beforeEach(() => {
        MockWebSocket.instances = [];
        vi.stubGlobal("WebSocket", MockWebSocket);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it.each(["ライブ", "保存済み"] as const)(
        "%sの観戦情報をモバイルの操作欄から開ける",
        async (source) => {
            const onPlayFromPosition = vi.fn();
            render(
                <RshogiCsaLiveViewer
                    gameId="game-1"
                    engineOptions={[]}
                    manifestUrl="/nnue/manifest.json"
                    apiBaseUrl="https://example.com/api/v1"
                    fetchOverride={createStaticGameFetch()}
                    onPlayFromPosition={onPlayFromPosition}
                />,
            );
            act(() => {
                const ws = MockWebSocket.instances[0];
                ws.fireOpen();
                ws.fireLines(
                    source === "ライブ"
                        ? buildLiveSnapshot(["+7776FU,T4", "'** 42 -3334FU"])
                        : ["##[MONITOR2] BEGIN game-1", "##[MONITOR2] END"],
                );
            });
            if (source === "保存済み") await waitFor(() => expect(savedRecordShown()).toBe(true));
            fireEvent.click(await screen.findByRole("button", { name: "対局情報" }));
            const sheet = within(await screen.findByRole("dialog", { name: "対局情報" }));
            expect(sheet.queryByText("game-1")).toBeNull();
            if (source === "ライブ") expect(sheet.getByText("☖3四歩(33)")).toBeTruthy();
            fireEvent.click(sheet.getByRole("button", { name: "この局面から対局" }));
            expect(onPlayFromPosition).toHaveBeenCalledOnce();
        },
    );

    it("対局が始まっていない部屋で、同じ ID の保存済み棋譜があれば、それを出す", async () => {
        const csa = ["PI", "+", "+7776FU", "-3334FU", "%TORYO"].join("\n");
        const fetchOverride = createStaticGameFetch(csa, "WIN_BLACK");
        render(
            <RshogiCsaLiveViewer
                gameId="archived-1"
                engineOptions={[]}
                manifestUrl="/nnue/manifest.json"
                apiBaseUrl="https://example.com/api/v1"
                fetchOverride={fetchOverride}
            />,
        );
        act(() => {
            const ws = MockWebSocket.instances[0];
            ws.fireOpen();
            ws.fireLines(["##[MONITOR2] BEGIN archived-1", "##[MONITOR2] END"]);
        });
        await waitFor(() => expect(savedRecordShown("not-started")).toBe(true));
        // 確かめたときに取った棋譜をそのまま使い、2 度は取りに行かない。
        expect(fetchOverride).toHaveBeenCalledTimes(1);
    });

    it("保存済み棋譜を確かめている間にライブの対局が始まったら、ライブのまま表示する", async () => {
        const csa = ["PI", "+", "+7776FU", "-3334FU", "%TORYO"].join("\n");
        let respond: (response: Response) => void = () => {};
        const fetchOverride = vi.fn(
            () =>
                new Promise<Response>((resolve) => {
                    respond = resolve;
                }),
        ) as unknown as typeof fetch;
        render(
            <RshogiCsaLiveViewer
                gameId="room-1"
                engineOptions={[]}
                manifestUrl="/nnue/manifest.json"
                apiBaseUrl="https://example.com/api/v1"
                fetchOverride={fetchOverride}
            />,
        );
        const ws = MockWebSocket.instances[0];
        act(() => {
            ws.fireOpen();
            ws.fireLines(["##[MONITOR2] BEGIN room-1", "##[MONITOR2] END"]);
        });
        await waitFor(() => expect(fetchOverride).toHaveBeenCalled());
        // 対局が始まり、局面が届く。
        act(() => {
            ws.fireLines(buildLiveSnapshot(["+7776FU"]));
        });
        const staticResponse = await createStaticGameFetch(csa, "WIN_BLACK")("");
        await act(async () => {
            respond(staticResponse);
        });
        expect(savedRecordShown()).toBe(false);
        expect(screen.queryByText("開始待ち")).toBeNull();
    });

    it("開始待ちは時計で再描画せず、対局が始まれば更新し、終局で止める", async () => {
        vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
        const onRender = vi.fn();
        const fetchOverride = createStaticGameNotFoundFetch();
        const { unmount } = render(
            <Profiler id="live-viewer" onRender={onRender}>
                <RshogiCsaLiveViewer
                    gameId="game-1"
                    engineOptions={[]}
                    manifestUrl="/nnue/manifest.json"
                    apiBaseUrl="https://example.com/api/v1"
                    fetchOverride={fetchOverride}
                />
            </Profiler>,
        );
        try {
            const ws = MockWebSocket.instances[0];
            await act(async () => {
                ws.fireOpen();
                ws.fireLines(["##[MONITOR2] BEGIN game-1", "##[MONITOR2] END"]);
            });
            expect(screen.getByText("開始待ち")).toBeTruthy();
            onRender.mockClear();

            act(() => vi.advanceTimersByTime(500));
            act(() => vi.advanceTimersByTime(500));
            expect(onRender).not.toHaveBeenCalled();

            act(() => ws.fireLines(buildTimedLiveSnapshot()));
            const scoreboard = within(screen.getByRole("region", { name: "対局スコアボード" }));
            expect(scoreboard.getAllByText("10:00")).toHaveLength(2);
            act(() => vi.advanceTimersByTime(1000));
            expect(scoreboard.getByText("09:59")).toBeTruthy();
            expect(scoreboard.getByText("10:00")).toBeTruthy();

            act(() => ws.fireLines(["+7776FU,T2"]));
            expect(scoreboard.getByText("09:58")).toBeTruthy();
            expect(scoreboard.getByText("10:00")).toBeTruthy();
            act(() => vi.advanceTimersByTime(1000));
            expect(scoreboard.getByText("09:58")).toBeTruthy();
            expect(scoreboard.getByText("09:59")).toBeTruthy();

            act(() => ws.fireLines(["#RESIGN"]));
            onRender.mockClear();
            act(() => vi.advanceTimersByTime(1000));
            expect(onRender).not.toHaveBeenCalled();
        } finally {
            unmount();
            vi.useRealTimers();
        }
    });

    it("考慮時間は届いた手から数え、つながり直しても手が進んでいなければ続ける", async () => {
        vi.useFakeTimers();
        const { unmount } = render(
            <RshogiCsaLiveViewer
                gameId="game-1"
                engineOptions={[]}
                manifestUrl="/nnue/manifest.json"
                apiBaseUrl="https://example.com/api/v1"
                fetchOverride={createStaticGameNotFoundFetch()}
            />,
        );
        const thinkingTime = () => {
            const board = screen.getByRole("region", { name: "対局スコアボード" });
            return within(board).queryByText(/^\d:\d\d$/)?.textContent;
        };
        const reconnectWith = async (moves: string[]) => {
            const index = MockWebSocket.instances.length;
            act(() => MockWebSocket.instances[index - 1].fireClose(1006, "flap"));
            await act(async () => {
                vi.advanceTimersByTime(2000);
            });
            act(() => {
                MockWebSocket.instances[index].fireOpen();
                MockWebSocket.instances[index].fireLines(buildLiveSnapshot(moves));
            });
        };
        try {
            act(() => {
                MockWebSocket.instances[0].fireOpen();
                MockWebSocket.instances[0].fireLines(buildLiveSnapshot(["+7776FU,T8"]));
            });
            act(() => vi.advanceTimersByTime(2000));
            expect(thinkingTime()).toBeUndefined();

            act(() => MockWebSocket.instances[0].fireLines(["-3334FU,T5"]));
            act(() => vi.advanceTimersByTime(2000));
            expect(thinkingTime()).toBe("0:02");

            await reconnectWith(["+7776FU,T8", "-3334FU,T5"]);
            act(() => vi.advanceTimersByTime(500));
            expect(thinkingTime()).toBe("0:04");

            await reconnectWith(["+7776FU,T8", "-3334FU,T5", "+2726FU,T1"]);
            expect(thinkingTime()).toBeUndefined();
        } finally {
            unmount();
            vi.useRealTimers();
        }
    });

    describe("持ち時間が秒読みだけの対局", () => {
        const byoyomiOnlySnapshot = (moves: string[] = []) =>
            buildTimedLiveSnapshot(moves).map((line) =>
                line
                    .replace("Total_Time:600", "Total_Time:0")
                    .replace(/_Remaining_Ms:\d+/, "_Remaining_Ms:0"),
            );
        const openWaitingRoom = async () => {
            render(
                <RshogiCsaLiveViewer
                    gameId="game-1"
                    engineOptions={[]}
                    manifestUrl="/nnue/manifest.json"
                    apiBaseUrl="https://example.com/api/v1"
                    fetchOverride={createStaticGameNotFoundFetch()}
                />,
            );
            const ws = MockWebSocket.instances[0];
            await act(async () => {
                ws.fireOpen();
                ws.fireLines(["##[MONITOR2] BEGIN game-1", "##[MONITOR2] END"]);
            });
            act(() => vi.advanceTimersByTime(7000));
            return ws;
        };
        const scoreboard = () => within(screen.getByRole("region", { name: "対局スコアボード" }));

        beforeEach(() => {
            vi.useFakeTimers();
        });
        afterEach(() => {
            cleanup();
            vi.useRealTimers();
        });

        it("開始を待っていた時間を引かずに始める", async () => {
            const ws = await openWaitingRoom();
            act(() => ws.fireLines(byoyomiOnlySnapshot()));
            expect(scoreboard().getAllByText("0:10")).toHaveLength(2);
        });

        it("初手のあとに局面を受け取り直しても、秒読みを満量に戻さない", async () => {
            const ws = await openWaitingRoom();
            act(() => ws.fireLines(["+7776FU,T2"]));
            act(() => vi.advanceTimersByTime(3000));
            act(() => ws.fireLines(byoyomiOnlySnapshot(["+7776FU,T2"])));
            expect(scoreboard().getByText("0:07")).toBeTruthy();
            expect(scoreboard().getByText("0:10")).toBeTruthy();
        });
    });

    it("対局が始まっていない部屋で、保存済み棋譜も無ければ、LIVE ではなく開始待ちと出す", async () => {
        const fetchOverride = createStaticGameNotFoundFetch();
        render(
            <RshogiCsaLiveViewer
                gameId="room-1"
                engineOptions={[]}
                manifestUrl="/nnue/manifest.json"
                apiBaseUrl="https://example.com/api/v1"
                fetchOverride={fetchOverride}
            />,
        );
        act(() => {
            const ws = MockWebSocket.instances[0];
            ws.fireOpen();
            ws.fireLines(["##[MONITOR2] BEGIN room-1", "##[MONITOR2] END"]);
        });
        await waitFor(() => expect(fetchOverride).toHaveBeenCalled());
        expect((await screen.findAllByText("開始待ち")).length).toBeGreaterThan(0);
        expect(screen.queryByText("LIVE")).toBeNull();
        // 時計の値が無いので、スコアボードの時計は見せない（場所は取ったまま）。
        const clocks = screen
            .getByRole("region", { name: "対局スコアボード" })
            .querySelectorAll(".text-2xl");
        expect(clocks.length).toBe(2);
        for (const clock of clocks) expect(clock.closest(".invisible")).toBeTruthy();
        // 見つからなくても、誤りとしては出さない（対局者が入る前の部屋を先に開いている場合がある）。
        expect(screen.queryByText(/見つかりませんでした/)).toBeNull();
    });

    // 後手の金を一枚取り、もう一枚を 7 二へ動かして、5 三の馬で支えた頭金で詰ます。
    const checkmateMoves = [
        "+7776FU",
        "-3334FU",
        "+8822UM",
        "-9394FU",
        "+2233UM",
        "-5152OU",
        "+3343UM",
        "-5251OU",
        "+2726FU",
        "-4132KI",
        "+4332UM",
        "-6152KI",
        "+3243UM",
        "-5262KI",
        "+4353UM",
        "-6272KI",
        "+0052KI",
    ];

    it.each([false, true])("終局理由を表示する (保存済み棋譜: %s)", async (saved) => {
        const csa = ["PI", "+", ...checkmateMoves, "%TORYO"].join("\n");
        // 厳密な CSA 検証を通し、平手からの USI 再生でも同じ詰みになることを確認する。
        const record = parseCsaGameRecord(csa);
        expect(record.checkmatedSide).toBe("gote");
        const replay = replayMoves(record.moves, { validateTurn: true });
        expect(replay.errors).toEqual([]);
        expect(isCheckmate(replay.state)).toBe(true);
        const fetchOverride = saved
            ? createStaticGameFetch(csa, "WIN_BLACK")
            : createStaticGameNotFoundFetch();
        render(
            <RshogiCsaLiveViewer
                gameId="game-1"
                engineOptions={[]}
                manifestUrl="/nnue/manifest.json"
                apiBaseUrl="https://example.com/api/v1"
                fetchOverride={fetchOverride}
            />,
        );
        act(() => {
            const ws = MockWebSocket.instances[0];
            ws.fireOpen();
            ws.fireLines(buildLiveSnapshot(checkmateMoves, "#RESIGN"));
        });
        await waitFor(() => expect(fetchOverride).toHaveBeenCalled());
        if (saved) await waitFor(() => expect(savedRecordShown("ended")).toBe(true));
        expect(
            await screen.findByText(`先手 (alice) 勝ち (${saved ? "投了" : "詰み"})`),
        ).toBeTruthy();
    });

    it.each([false, true])(
        "後手番開始の詰みを表示する (terminal snapshot: %s)",
        async (terminalSnapshot) => {
            // 先後と盤を反転し、後手番開始で先手玉を詰ます手順にする。
            const moves = checkmateMoves.map(
                (move) =>
                    `${move[0] === "+" ? "-" : "+"}${move
                        .slice(1, 5)
                        .replace(/[1-9]/g, (digit) => String(10 - Number(digit)))}${move.slice(5)}`,
            );
            expect(
                parseCsaGameRecord(["PI", "-", ...moves, "%TORYO"].join("\n")).checkmatedSide,
            ).toBe("sente");
            const fetchOverride = createStaticGameNotFoundFetch();
            const view = render(
                <RshogiCsaLiveViewer
                    gameId="game-1"
                    engineOptions={[]}
                    manifestUrl="/nnue/manifest.json"
                    apiBaseUrl="https://example.com/api/v1"
                    fetchOverride={fetchOverride}
                />,
            );
            const ws = MockWebSocket.instances[0];
            act(() => {
                ws.fireOpen();
                ws.fireLines(
                    buildLiveSnapshot(
                        terminalSnapshot ? moves : moves.slice(0, -1),
                        terminalSnapshot ? "#RESIGN" : undefined,
                    ).map((line) => (line === "To_Move:+" ? "To_Move:-" : line)),
                );
            });
            if (terminalSnapshot) {
                await waitFor(() => expect(fetchOverride).toHaveBeenCalled());
            } else {
                expect(screen.queryByText(/勝ち/)).toBeNull();
                // 盤は平手・先手番からではなく、snapshot の開始局面（後手番）から再生する。
                expect(screen.getByTestId("shogi-match").getAttribute("data-sfen")).toMatch(
                    / w - 1$/,
                );
                act(() => ws.fireLines([moves[moves.length - 1]]));
                expect(screen.queryByText(/勝ち/)).toBeNull();
                act(() => ws.fireLines(["#RESIGN"]));
            }
            expect(await screen.findByText("後手 (bob) 勝ち (詰み)")).toBeTruthy();

            // 別の対局への切り替えで、以前の終局結果を残さない。
            view.rerender(
                <RshogiCsaLiveViewer
                    gameId="game-2"
                    engineOptions={[]}
                    manifestUrl="/nnue/manifest.json"
                    apiBaseUrl="https://example.com/api/v1"
                    fetchOverride={fetchOverride}
                />,
            );
            expect(screen.queryByText(/勝ち/)).toBeNull();
            act(() => {
                const nextWs = MockWebSocket.instances[1];
                nextWs.fireOpen();
                nextWs.fireLines(
                    buildLiveSnapshot([], "#RESIGN").map((line) =>
                        line.replace("game-1", "game-2"),
                    ),
                );
            });
            expect(await screen.findByText("後手 (bob) 勝ち (投了)")).toBeTruthy();
        },
    );

    it("deriveLiveCheckmatedSide は snapshot なし・再生エラー・非詰みで undefined を返す", () => {
        const moves = parseCsaGameRecord(["PI", "+", ...checkmateMoves].join("\n")).moves;
        const snapshot: RshogiLiveSnapshot = {
            meta: META,
            startSfen: "startpos",
            moves,
            moveDetails: [],
            state: replayMoves(moves, { validateTurn: true }).state,
            clocks: { sente: 0, gote: 0, sideToMove: "gote" },
        };
        const before = structuredClone(snapshot);
        expect(deriveLiveCheckmatedSide(snapshot, moves)).toBe("gote");
        expect(deriveLiveCheckmatedSide(null, moves)).toBeUndefined();
        expect(deriveLiveCheckmatedSide(snapshot, [...moves, "invalid"])).toBeUndefined();
        expect(
            deriveLiveCheckmatedSide({ ...snapshot, moves: [], state: replayMoves([]).state }, []),
        ).toBeUndefined();
        expect(snapshot).toEqual(before);
    });

    it("terminal snapshot を受けたら GET /games/<id> の静的終局表示へ切り替える", async () => {
        const fetchOverride = createStaticGameFetch();

        render(
            <RshogiCsaLiveViewer
                gameId="game-1"
                savedRecordLink={<a href="/rshogi-viewer/game-1">棋譜を見る</a>}
                engineOptions={[]}
                manifestUrl="/nnue/manifest.json"
                apiBaseUrl="https://example.com/api/v1"
                fetchOverride={fetchOverride}
            />,
        );

        expect(screen.queryByText(/game-1/)).toBeNull();
        expect(screen.queryByRole("link", { name: "棋譜を見る" })).toBeNull();
        const ws = MockWebSocket.instances[0];
        act(() => {
            ws.fireOpen();
            ws.fireLines(buildLiveSnapshot(["+7776FU,T8"], "#RESIGN"));
        });

        await waitFor(() => {
            expect(fetchOverride).toHaveBeenCalledWith(
                "https://example.com/api/v1/games/game-1",
                expect.objectContaining({ signal: expect.any(AbortSignal) }),
            );
        });
        await waitFor(() => {
            expect(savedRecordShown("ended")).toBe(true);
        });
        expect(screen.getByTestId("shogi-match").getAttribute("data-move-count")).toBe("1");
        expect(screen.getByText("後手 (bob) 勝ち (投了)")).toBeTruthy();
        const end = screen.getByTestId("shogi-match");
        const link = within(end).getByRole("link", { name: "棋譜を見る" });
        expect(link.getAttribute("href")).toBe("/rshogi-viewer/game-1");
        link.focus();
        expect(document.activeElement).toBe(link);
    });

    it.each([true, false])(
        "ライブ終局後に保存を確認しても閲覧中の盤を維持する (%s)",
        async (published) => {
            const archived = createStaticGameFetch();
            const fetchOverride = vi
                .fn<typeof fetch>()
                .mockResolvedValueOnce(new Response("not found", { status: 404 }))
                .mockImplementation(published ? archived : createStaticGameNotFoundFetch());
            const { unmount } = render(
                <RshogiCsaLiveViewer
                    gameId="game-1"
                    savedRecordLink={<a href="/rshogi-viewer/game-1">棋譜を見る</a>}
                    engineOptions={[]}
                    manifestUrl="/nnue/manifest.json"
                    apiBaseUrl="https://example.com/api/v1"
                    fetchOverride={fetchOverride}
                />,
            );
            const ws = MockWebSocket.instances[0];
            act(() => {
                ws.fireOpen();
                ws.fireLines(buildLiveSnapshot(["+7776FU,T8"]));
            });
            const board = await screen.findByTestId("shogi-match");
            expect(fetchOverride).not.toHaveBeenCalled();
            expect(screen.queryByRole("link", { name: "棋譜を見る" })).toBeNull();

            vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
            try {
                await act(async () => {
                    ws.fireLines(["#RESIGN"]);
                });
                expect(fetchOverride).toHaveBeenCalledTimes(1);
                expect(screen.queryByRole("link", { name: "棋譜を見る" })).toBeNull();
                await act(() => vi.advanceTimersByTimeAsync(1500));
                expect(fetchOverride).toHaveBeenCalledTimes(2);
                expect(
                    screen.queryByRole("link", { name: "棋譜を見る" })?.getAttribute("href"),
                ).toBe(published ? "/rshogi-viewer/game-1" : undefined);
                expect(savedRecordShown()).toBe(false);
                expect(screen.getByTestId("shogi-match")).toBe(board);
                await act(() => vi.advanceTimersByTimeAsync(6000));
                expect(fetchOverride).toHaveBeenCalledTimes(2);
            } finally {
                unmount();
                vi.useRealTimers();
            }
        },
    );

    it("静的終局表示へ切り替えても評価値・消費時間を落とさない", async () => {
        const fetchOverride = createStaticGameFetch(
            [
                "V2.2",
                "N+alice",
                "N-bob",
                "PI",
                "+",
                "+7776FU,T8",
                "'** 45 -3334FU",
                "-3334FU,T3",
                "'** -120",
                "%TORYO",
            ].join("\n"),
        );

        render(
            <RshogiCsaLiveViewer
                gameId="game-1"
                engineOptions={[]}
                manifestUrl="/nnue/manifest.json"
                apiBaseUrl="https://example.com/api/v1"
                fetchOverride={fetchOverride}
            />,
        );

        const ws = MockWebSocket.instances[0];
        act(() => {
            ws.fireOpen();
            ws.fireLines(buildLiveSnapshot(["+7776FU,T8"], "#RESIGN"));
        });

        await waitFor(() => {
            expect(savedRecordShown("ended")).toBe(true);
        });
        const match = screen.getByTestId("shogi-match");
        expect(match.getAttribute("data-sfen")).toBe("startpos");
        expect(match.getAttribute("data-move-count")).toBe("2");
        expect(JSON.parse(match.getAttribute("data-move-data") ?? "null")).toEqual([
            { elapsedMs: 8000, evalCp: 45, pv: ["3c3d"] },
            { elapsedMs: 3000, evalCp: -120 },
        ]);
    });

    it("棋譜の印は、着手とコメントでは替わらず、つなぎ直しと保存済みの棋譜で替わる", async () => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
        const { unmount } = render(
            <RshogiCsaLiveViewer
                gameId="game-1"
                engineOptions={[]}
                manifestUrl="/nnue/manifest.json"
                apiBaseUrl="https://example.com/api/v1"
                fetchOverride={createStaticGameFetch()}
            />,
        );
        try {
            const first = MockWebSocket.instances[0];
            act(() => {
                first.fireOpen();
                first.fireLines(buildLiveSnapshot());
            });
            const opened = reviewSource;
            expect(opened).toBeDefined();
            act(() => first.fireLines(["+7776FU,T8", "'* 45 -3334FU"]));
            expect(screen.getByTestId("shogi-match").dataset.moveData).toContain("45");
            expect(reviewSource).toBe(opened);

            act(() => first.fireClose(1006, "flap"));
            await act(() => vi.advanceTimersByTimeAsync(2000));
            const second = MockWebSocket.instances[1];
            act(() => {
                second.fireOpen();
                second.fireLines(buildLiveSnapshot(["+7776FU,T8"]));
            });
            const reconnected = reviewSource;
            expect(reconnected).toBeDefined();
            expect(reconnected).not.toBe(opened);

            act(() => second.fireClose(1006, "flap"));
            await act(() => vi.advanceTimersByTimeAsync(4000));
            const third = MockWebSocket.instances[2];
            await act(async () => {
                third.fireOpen();
                third.fireLines(buildLiveSnapshot(["+7776FU,T8"], "#RESIGN"));
            });
            expect(savedRecordShown("ended")).toBe(true);
            // 観戦中の通知ではなく、保存済みの棋譜を指す。
            expect(reviewSource).toHaveProperty("csa");
        } finally {
            unmount();
            vi.useRealTimers();
        }
    });

    it("静的終局表示は保存済み棋譜の開始局面 (途中局面・後手番開始) から再生する", async () => {
        const fetchOverride = createStaticGameFetch(
            [
                "V2.2",
                "N+alice",
                "N-bob",
                "P1-KY-KE * -KI-OU * -GI-KE-KY",
                "P2 * -HI *  *  *  * -KI *  * ",
                "P3-FU * -FU-FU-FU-FU-GI-FU-FU",
                "P4 *  *  *  *  *  * -FU *  * ",
                "P5 * -FU *  *  *  *  * +FU * ",
                "P6 *  * +FU *  *  *  *  *  * ",
                "P7+FU+FU+GI+FU+FU+FU+FU * +FU",
                "P8 *  * +KI *  *  *  * +HI * ",
                "P9+KY+KE *  * +OU+KI+GI+KE+KY",
                "P+00KA",
                "P-00KA",
                "-",
                "-0055KA,T3",
                "'** -35 +2524FU",
                "%TORYO",
            ].join("\n"),
        );

        render(
            <RshogiCsaLiveViewer
                gameId="game-1"
                engineOptions={[]}
                manifestUrl="/nnue/manifest.json"
                apiBaseUrl="https://example.com/api/v1"
                fetchOverride={fetchOverride}
            />,
        );

        const ws = MockWebSocket.instances[0];
        act(() => {
            ws.fireOpen();
            ws.fireLines(buildLiveSnapshot(["+7776FU,T8"], "#RESIGN"));
        });

        await waitFor(() => {
            expect(savedRecordShown("ended")).toBe(true);
        });
        const match = screen.getByTestId("shogi-match");
        expect(match.getAttribute("data-sfen")).toBe(
            "ln1gk1snl/1r4g2/p1ppppspp/6p2/1p5P1/2P6/PPSPPPP1P/2G4R1/LN2KGSNL w Bb 1",
        );
        expect(JSON.parse(match.getAttribute("data-move-data") ?? "null")).toEqual([
            { elapsedMs: 3000, evalCp: -35, pv: ["2e2d"] },
        ]);
    });

    it("無い対局を開くと、通信の内部の文を出さず、対局が見つからないと案内する", async () => {
        const fetchOverride = createStaticGameNotFoundFetch();

        render(
            <RshogiCsaLiveViewer
                gameId="game-1"
                engineOptions={[]}
                manifestUrl="/nnue/manifest.json"
                apiBaseUrl="https://example.com/api/v1"
                fetchOverride={fetchOverride}
                listLink={<a href="/rshogi-viewer">観戦の一覧へ</a>}
            />,
        );

        act(() => {
            MockWebSocket.instances[0].fireOpen();
            MockWebSocket.instances[0].fireLines(["##[MONITOR2] NOT_FOUND game-1"]);
        });

        await waitFor(() => {
            expect(
                screen.getByText(/この対局が見つかりません。URL を確かめてください/),
            ).toBeTruthy();
        });
        expect(document.body.textContent).not.toMatch(
            /MONITOR2|spectate target|エラー|切断|再接続/,
        );
        expect(screen.getByRole("link", { name: "観戦の一覧へ" })).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "再試行" }));
        await waitFor(() => expect(MockWebSocket.instances).toHaveLength(2));
    });

    it("terminal snapshot 0手後の fallback 404 は再読み込み誘導ではなく未保存表示にする", async () => {
        const fetchOverride = createStaticGameNotFoundFetch();

        render(
            <RshogiCsaLiveViewer
                gameId="game-1"
                savedRecordLink={<a href="/rshogi-viewer/game-1">棋譜を見る</a>}
                engineOptions={[]}
                manifestUrl="/nnue/manifest.json"
                apiBaseUrl="https://example.com/api/v1"
                fetchOverride={fetchOverride}
            />,
        );

        act(() => {
            MockWebSocket.instances[0].fireOpen();
            MockWebSocket.instances[0].fireLines(buildLiveSnapshot([], "#ABNORMAL"));
        });

        await waitFor(() => expect(fetchOverride).toHaveBeenCalled());
        await waitFor(() => {
            expect(screen.getByText(/この対局の棋譜データは保存されていません/)).toBeTruthy();
        });
        expect(screen.queryByText(/少し時間をおいて再読み込みしてください/)).toBeNull();
        expect(screen.queryByRole("link", { name: "棋譜を見る" })).toBeNull();
        expect(screen.getByText(/この対局は終局 \(異常終了\)として終了済みです/)).toBeTruthy();
        expect(screen.getByTestId("shogi-match").getAttribute("data-move-count")).toBe("0");
    });

    it.each([
        [
            "500",
            async () => new Response("x", { status: 500, statusText: "Internal Server Error" }),
        ],
        ["通信の中断", () => Promise.reject(new TypeError("Failed to fetch"))],
    ])(
        "保存済みの棋譜を読めないとき（%s）は、内部の文を出さず、理由を console に残す",
        async (_name, respond) => {
            const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
            vi.useFakeTimers();
            try {
                render(
                    <RshogiCsaLiveViewer
                        gameId="game-1"
                        engineOptions={[]}
                        manifestUrl="/nnue/manifest.json"
                        apiBaseUrl="https://example.com/api/v1"
                        fetchOverride={vi.fn(respond) as unknown as typeof fetch}
                    />,
                );
                act(() => MockWebSocket.instances[0].fireOpen());
                await dropUntilLimit(MockWebSocket.instances[0]);
                expect(screen.getByText("この対局の棋譜を読み込めませんでした")).toBeTruthy();
                expect(screen.getByRole("button", { name: "再接続" })).toBeTruthy();
                expect(document.body.textContent).not.toMatch(/[a-z]{3,}/i);
                expect(consoleError).toHaveBeenCalledWith(expect.any(String), expect.any(Error));
            } finally {
                vi.useRealTimers();
                consoleError.mockRestore();
            }
        },
    );

    it.each([
        ["つながらない", "https://example.com/api/v1"],
        ["接続先が無い", undefined],
        ["接続先の書き方の誤り", "/api/v1"],
    ])("ライブ観戦の情報を受け取れないとき（%s）は、内部の文を出さない", (_name, apiBaseUrl) => {
        const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
        render(
            <RshogiCsaLiveViewer
                gameId="game-1"
                engineOptions={[]}
                manifestUrl="/nnue/manifest.json"
                apiBaseUrl={apiBaseUrl}
            />,
        );
        act(() => MockWebSocket.instances[0]?.onerror?.(new Event("error")));
        expect(screen.getByText("エラー: ライブ観戦の情報を受け取れませんでした")).toBeTruthy();
        expect(document.body.textContent).not.toMatch(/WebSocket|apiBaseUrl/);
        expect(consoleError).toHaveBeenCalledWith(expect.any(String), expect.any(Error));
        consoleError.mockRestore();
    });

    it("terminal snapshot 後の parseCsaMoves 例外は snapshot を保持して抑制する", async () => {
        const fetchOverride = createInvalidStaticGameFetch();

        render(
            <RshogiCsaLiveViewer
                gameId="game-1"
                engineOptions={[]}
                manifestUrl="/nnue/manifest.json"
                apiBaseUrl="https://example.com/api/v1"
                fetchOverride={fetchOverride}
            />,
        );

        act(() => {
            MockWebSocket.instances[0].fireOpen();
            MockWebSocket.instances[0].fireLines(buildLiveSnapshot(["+7776FU,T8"], "#RESIGN"));
        });

        await waitFor(() => expect(fetchOverride).toHaveBeenCalled());
        expect(screen.queryByText(/終局済み棋譜の解析に失敗しました/)).toBeNull();
        expect(screen.getByTestId("shogi-match")).toBeTruthy();
    });

    it("reconnect 上限到達時に静的終局表示へ切り替え、上限エラーを二重表示しない", async () => {
        vi.useFakeTimers();
        try {
            const fetchOverride = createStaticGameFetch();
            render(
                <RshogiCsaLiveViewer
                    gameId="game-1"
                    engineOptions={[]}
                    manifestUrl="/nnue/manifest.json"
                    apiBaseUrl="https://example.com/api/v1"
                    fetchOverride={fetchOverride}
                />,
            );

            const backoff = [1000, 2000, 4000, 8000, 16000, 30000];
            act(() => {
                MockWebSocket.instances[0].fireOpen();
                MockWebSocket.instances[0].fireClose(1006, "flap");
            });
            for (let i = 0; i < backoff.length; i++) {
                await act(async () => {
                    vi.advanceTimersByTime(backoff[i]);
                });
                act(() => {
                    MockWebSocket.instances[i + 1].fireOpen();
                    MockWebSocket.instances[i + 1].fireClose(1006, "flap");
                });
            }

            await act(async () => {});
            await act(async () => {});
            expect(fetchOverride).toHaveBeenCalled();
            expect(savedRecordShown("ended")).toBe(true);
            expect(screen.queryByText(/再接続の上限/)).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    /** つなぎ直しの上限まで切り続ける。返り値は最後の接続。 */
    const dropUntilLimit = async (first: MockWebSocket) => {
        act(() => first.fireClose(1006, "flap"));
        for (const delay of [1000, 2000, 4000, 8000, 16000, 30000]) {
            await act(async () => {
                vi.advanceTimersByTime(delay);
            });
            act(() => {
                const ws = MockWebSocket.instances.at(-1);
                ws?.fireOpen();
                ws?.fireClose(1006, "flap");
            });
        }
        await act(async () => {});
        await act(async () => {});
    };
    const mountOf = () => screen.getByTestId("shogi-match").dataset.mount;

    it.each([
        ["保存済み棋譜が無い", createStaticGameNotFoundFetch],
        ["保存済み棋譜を読めない", createStaticGameFailureFetch],
    ])(
        "つなぎ直しの上限では、%s ときも局面を残して再接続を出し、終局とは言わない",
        async (_, createFetch) => {
            vi.useFakeTimers();
            try {
                render(
                    <RshogiCsaLiveViewer
                        gameId="game-1"
                        engineOptions={[]}
                        manifestUrl="/nnue/manifest.json"
                        apiBaseUrl="https://example.com/api/v1"
                        fetchOverride={createFetch()}
                    />,
                );
                const first = MockWebSocket.instances[0];
                act(() => {
                    first.fireOpen();
                    first.fireLines(buildLiveSnapshot(["+7776FU,T8"]));
                });
                const mount = mountOf();
                await dropUntilLimit(first);

                const board = within(screen.getByRole("region", { name: "対局スコアボード" }));
                expect(board.getByText("切断済み")).toBeTruthy();
                expect(board.getByText(/再接続の上限/)).toBeTruthy();
                expect(screen.queryByText(/終局|fallback exploded/)).toBeNull();
                expect(screen.getByTestId("shogi-match").dataset.moveCount).toBe("1");
                expect(mountOf()).toBe(mount);

                const opened = MockWebSocket.instances.length;
                fireEvent.click(board.getByRole("button", { name: "再接続" }));
                expect(MockWebSocket.instances.length).toBe(opened + 1);
                expect(MockWebSocket.instances.at(-1)?.url).toBe(first.url);
                expect(screen.queryByText(/再接続の上限/)).toBeNull();
                act(() => {
                    const ws = MockWebSocket.instances.at(-1);
                    ws?.fireOpen();
                    ws?.fireLines(buildLiveSnapshot(["+7776FU,T8", "-3334FU,T3"]));
                });
                expect(screen.getByText("LIVE")).toBeTruthy();
                expect(screen.getByTestId("shogi-match").dataset.moveCount).toBe("2");
                expect(mountOf()).toBe(mount);
            } finally {
                vi.useRealTimers();
            }
        },
    );

    it("スマホでは、終局したら止まった時計を消して名前に幅を譲る", () => {
        render(
            <RshogiCsaLiveViewer
                gameId="game-1"
                engineOptions={[]}
                manifestUrl="/nnue/manifest.json"
                apiBaseUrl="https://example.com/api/v1"
                fetchOverride={createStaticGameNotFoundFetch()}
            />,
        );
        act(() => {
            MockWebSocket.instances[0].fireOpen();
            MockWebSocket.instances[0].fireLines(buildTimedLiveSnapshot(["+7776FU,T1"]));
        });
        expect(render(mobileHeader).container.textContent).toContain("10:00");
        act(() => MockWebSocket.instances[0].fireLines(["#RESIGN"]));
        const ended = render(mobileHeader).container.textContent;
        expect(ended).not.toMatch(/\d:\d\d/);
        expect(ended).toContain("alice");
        expect(ended).toContain("Win");
    });

    it("局面を受け取る前に上限になっても、終局とは言わずに再接続を出す", async () => {
        vi.useFakeTimers();
        try {
            render(
                <RshogiCsaLiveViewer
                    gameId="game-1"
                    engineOptions={[]}
                    manifestUrl="/nnue/manifest.json"
                    apiBaseUrl="https://example.com/api/v1"
                    fetchOverride={createStaticGameNotFoundFetch()}
                />,
            );
            act(() => MockWebSocket.instances[0].fireOpen());
            await dropUntilLimit(MockWebSocket.instances[0]);
            expect(screen.getByRole("button", { name: "再接続" })).toBeTruthy();
            expect(screen.queryByText(/終局済み棋譜/)).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    it("つなぎ直しても盤を作り直さず、開いていた対局情報も閉じない", async () => {
        vi.useFakeTimers();
        try {
            render(
                <RshogiCsaLiveViewer
                    gameId="game-1"
                    engineOptions={[]}
                    manifestUrl="/nnue/manifest.json"
                    apiBaseUrl="https://example.com/api/v1"
                />,
            );
            act(() => {
                MockWebSocket.instances[0].fireOpen();
                MockWebSocket.instances[0].fireLines(buildLiveSnapshot(["+7776FU,T8"]));
            });
            const mount = mountOf();
            fireEvent.click(screen.getByRole("button", { name: "対局情報" }));
            act(() => MockWebSocket.instances[0].fireClose(1006, "flap"));
            await act(async () => {
                vi.advanceTimersByTime(1000);
            });
            act(() => {
                MockWebSocket.instances[1].fireOpen();
                MockWebSocket.instances[1].fireLines(
                    buildLiveSnapshot(["+7776FU,T8", "-3334FU,T3"]),
                );
            });
            expect(screen.getByTestId("shogi-match").dataset.moveCount).toBe("2");
            expect(mountOf()).toBe(mount);
            expect(screen.getByRole("dialog", { name: "対局情報" })).toBeTruthy();
        } finally {
            vi.useRealTimers();
        }
    });

    it("開始待ちでは、始まらないときの確かめ方と一覧へのリンクを出し、始まれば消す", async () => {
        render(
            <RshogiCsaLiveViewer
                gameId="room-1"
                listLink={<a href="/rshogi-viewer">観戦の一覧へ</a>}
                engineOptions={[]}
                manifestUrl="/nnue/manifest.json"
                apiBaseUrl="https://example.com/api/v1"
                fetchOverride={createStaticGameNotFoundFetch()}
            />,
        );
        act(() => {
            MockWebSocket.instances[0].fireOpen();
            MockWebSocket.instances[0].fireLines(["##[MONITOR2] BEGIN room-1", "##[MONITOR2] END"]);
        });
        const board = within(screen.getByRole("region", { name: "対局スコアボード" }));
        expect(board.getByText(/URL を確かめてください/)).toBeTruthy();
        expect(board.getByRole("link", { name: "観戦の一覧へ" })).toBeTruthy();
        act(() => MockWebSocket.instances[0].fireLines(buildLiveSnapshot(["+7776FU,T1"])));
        expect(screen.queryByText(/URL を確かめてください/)).toBeNull();
    });

    it("満席で切断した場合は待機を終え、手動で再接続すると同じ対局を開く", async () => {
        vi.useFakeTimers();
        try {
            render(
                <RshogiCsaLiveViewer
                    gameId="game-1"
                    engineOptions={[]}
                    manifestUrl="/nnue/manifest.json"
                    apiBaseUrl="https://example.com/api/v1"
                />,
            );

            act(() => {
                MockWebSocket.instances[0].fireOpen();
                MockWebSocket.instances[0].fireClose(1013, "room full");
                vi.advanceTimersByTime(60000);
            });

            expect(screen.getByText(/観戦者数が上限/)).toBeTruthy();
            expect(MockWebSocket.instances.length).toBe(1);
            expect(screen.queryByText(/局面を待っています/)).toBeNull();
            fireEvent.click(screen.getByRole("button", { name: "再接続" }));
            expect(MockWebSocket.instances.length).toBe(2);
            expect(MockWebSocket.instances[1].url).toBe(MockWebSocket.instances[0].url);
            act(() => {
                MockWebSocket.instances[1].fireOpen();
                MockWebSocket.instances[1].fireLines(buildLiveSnapshot(["+7776FU,T1"]));
            });
            expect(screen.getByTestId("shogi-match").getAttribute("data-move-count")).toBe("1");
            expect(screen.queryByText(/観戦者数が上限/)).toBeNull();
        } finally {
            vi.useRealTimers();
        }
    });

    it("毎手の権威 clock で暫定計算を上書きし、時間ルールも表示する", () => {
        render(
            <RshogiCsaLiveViewer
                gameId="game-1"
                engineOptions={[]}
                manifestUrl="/nnue/manifest.json"
                apiBaseUrl="https://example.com/api/v1"
            />,
        );

        const ws = MockWebSocket.instances[0];
        act(() => {
            ws.fireOpen();
            ws.fireLines(buildTimedLiveSnapshot());
            // T8 の client 暫定値は 592s (09:52) だが、直後の server clock 595.123s
            // (09:55) が権威値として上書きされる。
            ws.fireLines([
                "+7776FU,T8",
                '##[CLOCK] {"black_remaining_ms":595123,"white_remaining_ms":600000,"side_to_move":"gote","ply":1}',
            ]);
        });

        expect(screen.getByText("09:55")).toBeDefined();
        expect(screen.queryByText("09:52")).toBeNull();
        expect(screen.getByText("10分 + 秒読み10秒")).toBeDefined();
    });
});

describe("computeRemaining", () => {
    it("手番側 (sideToMove) のみ経過分を減算し、相手側は据え置く", () => {
        const remaining = computeRemaining(
            mkClocks({ sente: 60_000, gote: 45_000, sideToMove: "sente" }),
            5_000,
        );
        expect(remaining.sente).toEqual({ mainMs: 55_000, inByoyomi: false });
        expect(remaining.gote).toEqual({ mainMs: 45_000, inByoyomi: false });
    });

    it("後手番では後手側のみ減算する", () => {
        const remaining = computeRemaining(
            mkClocks({ sente: 60_000, gote: 45_000, sideToMove: "gote" }),
            5_000,
        );
        expect(remaining.sente.mainMs).toBe(60_000);
        expect(remaining.gote.mainMs).toBe(40_000);
    });

    it("手番側の残時間が経過分を下回っても 0 で止める", () => {
        const remaining = computeRemaining(
            mkClocks({ sente: 3_000, gote: 45_000, sideToMove: "sente" }),
            5_000,
        );
        expect(remaining.sente.mainMs).toBe(0);
        expect(remaining.gote.mainMs).toBe(45_000);
    });

    it("clocks 未取得時は両者 mainMs 0・非秒読みを返す", () => {
        expect(computeRemaining(null, 5_000)).toEqual({
            sente: { mainMs: 0, inByoyomi: false },
            gote: { mainMs: 0, inByoyomi: false },
        });
    });

    it("秒読み中の手番側は本体 0・秒読みを full から補間減算する", () => {
        const remaining = computeRemaining(
            mkClocks({ sente: 0, gote: 45_000, sideToMove: "sente", senteInByoyomi: true }),
            3_000,
            COUNTDOWN,
        );
        // 手番側 (先手): 本体 0、秒読み full 10s から 3s 補間減算 → 7000ms
        expect(remaining.sente).toEqual({ mainMs: 0, byoyomiMs: 7_000, inByoyomi: true });
        // 相手側 (後手): 通常表示
        expect(remaining.gote).toEqual({ mainMs: 45_000, inByoyomi: false });
    });

    it("秒読み中の相手側 (非手番) は full の秒読みを据え置き表示する", () => {
        const remaining = computeRemaining(
            mkClocks({ sente: 30_000, gote: 0, sideToMove: "sente", goteInByoyomi: true }),
            3_000,
            COUNTDOWN,
        );
        // 後手は非手番かつ秒読み → full 10s を減算せず表示
        expect(remaining.gote).toEqual({ mainMs: 0, byoyomiMs: 10_000, inByoyomi: true });
    });

    it("考えている途中で本体を使い切ったら、超えた分だけ秒読みを減らす", () => {
        const clocks = mkClocks({ sente: 3_000, gote: 45_000, sideToMove: "sente" });
        expect(computeRemaining(clocks, 2_999, COUNTDOWN).sente.inByoyomi).toBe(false);
        expect(computeRemaining(clocks, 5_000, COUNTDOWN).sente).toEqual({
            mainMs: 0,
            byoyomiMs: 8_000,
            inByoyomi: true,
        });
        expect(computeRemaining(clocks, 60_000, COUNTDOWN).sente.byoyomiMs).toBe(0);
    });
});

describe("resyncClockAnchor", () => {
    const inByoyomi = mkClocks({ sente: 0, sideToMove: "sente", senteInByoyomi: true });
    const main = mkClocks({ sente: 3_000, sideToMove: "sente" });

    it("同じ手番で本体残が変わっていなければ、数え始めた時刻を引き継ぐ", () => {
        expect(resyncClockAnchor(inByoyomi, 1_000, inByoyomi, 8_000)).toBe(1_000);
        expect(resyncClockAnchor(main, 1_000, main, 8_000)).toBe(1_000);
    });

    it("本体残が 0 に変わっていたら、使い切った時点から秒読みを数える", () => {
        expect(resyncClockAnchor(main, 1_000, inByoyomi, 8_000)).toBe(4_000);
    });

    it("本体残が変わったとき・手番が替わったとき・初めて受け取ったときは今から数える", () => {
        const less = mkClocks({ sente: 2_000, sideToMove: "sente" });
        expect(resyncClockAnchor(main, 1_000, less, 8_000)).toBe(8_000);
        const gote = mkClocks({ sideToMove: "gote" });
        expect(resyncClockAnchor(gote, 1_000, inByoyomi, 8_000)).toBe(8_000);
        expect(resyncClockAnchor(null, null, inByoyomi, 8_000)).toBe(8_000);
    });
});

describe("formatByoyomiClock", () => {
    it("秒読み残時間は ceil で m:ss 表示にする", () => {
        expect(formatByoyomiClock(1)).toBe("0:01");
        expect(formatByoyomiClock(59_999)).toBe("0:59");
        expect(formatByoyomiClock(60_000)).toBe("1:00");
        expect(formatByoyomiClock(119_999)).toBe("1:59");
        expect(formatByoyomiClock(120_000)).toBe("2:00");
        expect(formatByoyomiClock(0)).toBe("0:00");
    });
});

describe("formatLiveTimeControl", () => {
    it("Fischer 加算と秒読みを区別して表示する", () => {
        expect(formatLiveTimeControl(FISCHER)).toBe("1分 + 1手5秒加算");
        expect(formatLiveTimeControl(COUNTDOWN)).toBe("10分 + 秒読み10秒");
        expect(formatLiveTimeControl(COUNTDOWN_MSEC)).toBe("10秒 + 秒読み0.5秒");
        expect(formatLiveTimeControl(SUDDEN_DEATH)).toBe("5分 (切れ負け)");
    });
});

describe("applyMoveToClocks: kind ごとの 1 手適用 (server clock.rs ミラー)", () => {
    it("fischer: mover.main = max(0, main - elapsed) + increment (post-increment)", () => {
        // 先手 65s (=60+5)、10s 消費 → max(0, 65000-10000)+5000 = 60000
        const next = applyMoveToClocks(
            mkClocks({ sente: 65_000, gote: 65_000, sideToMove: "sente" }),
            FISCHER,
            "sente",
            10,
        );
        expect(next.sente).toBe(60_000);
        expect(next.gote).toBe(65_000); // 相手側は不変
        expect(next.sideToMove).toBe("gote"); // 手番が相手へ
        expect(next.senteInByoyomi).toBe(false);
    });

    it("fischer: max(0, main - elapsed) + inc の clamp を固定する (main 0 / elapsed 3s / inc 5s → 5000)", () => {
        // 式の clamp 部分の防御的ケースを固定する。inc>0 の fischer で broadcast
        // される手は必ず elapsed <= main のため、この状態はサーバ上では到達しない
        // (client がドリフトで main を小さく見積もった場合の安全側挙動の確認)。
        const next = applyMoveToClocks(
            mkClocks({ sente: 0, gote: 60_000, sideToMove: "sente" }),
            FISCHER,
            "sente",
            3,
        );
        expect(next.sente).toBe(5_000);
    });

    it("countdown: 本体内なら減算、本体使い切りで秒読みへ移行する", () => {
        // 本体 8s の側が 8s 消費 → 本体 0、秒読み (byoyomi 10s>0) へ
        const next = applyMoveToClocks(
            mkClocks({ sente: 8_000, gote: 60_000, sideToMove: "sente" }),
            COUNTDOWN,
            "sente",
            8,
        );
        expect(next.sente).toBe(0);
        expect(next.senteInByoyomi).toBe(true);
    });

    it("countdown: 本体超過で即秒読みへ (elapsed > main)", () => {
        const next = applyMoveToClocks(
            mkClocks({ sente: 3_000, gote: 60_000, sideToMove: "sente" }),
            COUNTDOWN,
            "sente",
            9,
        );
        expect(next.sente).toBe(0);
        expect(next.senteInByoyomi).toBe(true);
    });

    it("countdown: 秒読みは以降の手でも持続し本体 0 のまま (毎手 full リセット・持続量は保持しない)", () => {
        // 既に秒読み中 (main 0 / inByoyomi) の側がさらに指しても本体 0・秒読み継続。
        const inByoyomi = mkClocks({
            sente: 0,
            gote: 60_000,
            sideToMove: "sente",
            senteInByoyomi: true,
        });
        const next = applyMoveToClocks(inByoyomi, COUNTDOWN, "sente", 7);
        expect(next.sente).toBe(0);
        expect(next.senteInByoyomi).toBe(true);
    });

    it("countdown_msec: byoyomiMilliseconds>0 でも本体使い切りで秒読みへ移行する", () => {
        const next = applyMoveToClocks(
            mkClocks({ sente: 500, gote: 10_000, sideToMove: "sente" }),
            COUNTDOWN_MSEC,
            "sente",
            1,
        );
        expect(next.sente).toBe(0);
        expect(next.senteInByoyomi).toBe(true);
    });

    it("stopwatch: 分単位切り捨て (elapsed 59s → 消費 0)", () => {
        const next = applyMoveToClocks(
            mkClocks({ sente: 900_000, gote: 900_000, sideToMove: "sente" }),
            STOPWATCH,
            "sente",
            59,
        );
        // 59 秒は分単位切り捨てで消費 0
        expect(next.sente).toBe(900_000);
        expect(next.senteInByoyomi).toBe(false);
        // 60 秒ちょうどで 1 分消費
        const after60 = applyMoveToClocks(
            mkClocks({ sente: 900_000, gote: 900_000, sideToMove: "sente" }),
            STOPWATCH,
            "sente",
            60,
        );
        expect(after60.sente).toBe(840_000);
    });

    it("stopwatch: 本体 0 到達後は分単位 byoyomi を秒読みフェーズとして表示対象にする", () => {
        const next = applyMoveToClocks(
            mkClocks({ sente: 60_000, gote: 900_000, sideToMove: "sente" }),
            STOPWATCH,
            "sente",
            60,
        );
        expect(next.sente).toBe(0);
        expect(next.senteInByoyomi).toBe(true);

        const alreadyInByoyomi = applyMoveToClocks(
            mkClocks({
                sente: 0,
                gote: 900_000,
                sideToMove: "sente",
                senteInByoyomi: true,
            }),
            STOPWATCH,
            "sente",
            120,
        );
        expect(alreadyInByoyomi.sente).toBe(0);
        expect(alreadyInByoyomi.senteInByoyomi).toBe(true);
    });

    it("sudden-death (byoyomi 0): 0 でクランプし秒読みには入らない", () => {
        const next = applyMoveToClocks(
            mkClocks({ sente: 3_000, gote: 300_000, sideToMove: "sente" }),
            SUDDEN_DEATH,
            "sente",
            9,
        );
        expect(next.sente).toBe(0);
        expect(next.senteInByoyomi).toBe(false); // byoyomi 0 → 秒読みに入らない
    });

    it("後手番の move は後手側だけを更新し先手を据え置く", () => {
        const next = applyMoveToClocks(
            mkClocks({ sente: 60_000, gote: 40_000, sideToMove: "gote" }),
            COUNTDOWN,
            "gote",
            5,
        );
        expect(next.gote).toBe(35_000);
        expect(next.sente).toBe(60_000);
        expect(next.sideToMove).toBe("sente");
    });
});

describe("deriveInByoyomi: snapshot / onClock resync の秒読み派生", () => {
    it("本体 0 + countdown + byoyomi>0 → true", () => {
        expect(deriveInByoyomi(0, COUNTDOWN)).toBe(true);
    });
    it("本体残あり → false", () => {
        expect(deriveInByoyomi(5_000, COUNTDOWN)).toBe(false);
    });
    it("countdown_msec も byoyomiMilliseconds>0 なら true", () => {
        expect(deriveInByoyomi(0, COUNTDOWN_MSEC)).toBe(true);
    });
    it("sudden-death (byoyomi 0) → false", () => {
        expect(deriveInByoyomi(0, SUDDEN_DEATH)).toBe(false);
    });
    it("fischer は秒読み方式でないため false", () => {
        expect(deriveInByoyomi(0, FISCHER)).toBe(false);
    });
    it("stopwatch は byoyomi>0 なら本体 0 で秒読み扱い", () => {
        expect(deriveInByoyomi(0, STOPWATCH)).toBe(true);
    });
    it("timeControl 未取得なら false", () => {
        expect(deriveInByoyomi(0, undefined)).toBe(false);
    });
});

describe("summarizeMoveDetails", () => {
    const move = (
        csaMove: string,
        elapsedSec: number,
        comment?: RshogiLiveMove["comment"],
    ): RshogiLiveMove => ({ csaMove, elapsedSec, comment });

    it("最新の eval と直近消費秒を導出する", () => {
        const details = [
            move("7g7f", 8, { raw: "* 30 -3334FU", evalCp: 30, pv: ["-3334FU"] }),
            move("3c3d", 7, { raw: "* -20 +2726FU", evalCp: -20, pv: ["+2726FU"] }),
            move("2g2f", 5, { raw: "* 45", evalCp: 45 }),
        ];
        expect(summarizeMoveDetails(details)).toEqual({
            latestEvalCp: 45,
            lastMoveElapsedSec: 5,
        });
    });
    it("コメントの無い (旧サーバ) moveDetails は eval undefined・消費秒のみ", () => {
        const details = [move("7g7f", 0), move("3c3d", 0)];
        expect(summarizeMoveDetails(details)).toEqual({
            latestEvalCp: undefined,
            lastMoveElapsedSec: 0,
        });
    });
    it("空配列では全て undefined", () => {
        expect(summarizeMoveDetails([])).toEqual({
            latestEvalCp: undefined,
            lastMoveElapsedSec: undefined,
        });
    });
});

describe("moveEvals accumulation (initialReview.moveData の材料)", () => {
    const move = (
        csaMove: string,
        elapsedSec: number,
        comment?: RshogiLiveMove["comment"],
    ): RshogiLiveMove => ({ csaMove, elapsedSec, comment });

    it("moveDetailsToEvals: snapshot を moves と同順・同長の付随情報に変換する", () => {
        const details = [
            // 先手 (奇数 ply): 先手視点 +30
            move("7g7f", 3, { raw: "* 30 -3334FU", evalCp: 30, pv: ["-3334FU"], usiPv: ["3c3d"] }),
            // 後手 (偶数 ply): 先手視点 -20 (符号そのまま = 反転しない)
            move("3c3d", 5, { raw: "* -20", evalCp: -20 }),
            // 消費秒のみ (コメント無し)
            move("2g2f", 4),
            // eval も T も無い (旧サーバ) → undefined
            move("8c8d", 0),
        ];
        expect(moveDetailsToEvals(details)).toEqual([
            { elapsedMs: 3000, evalCp: 30, pv: ["3c3d"] },
            { elapsedMs: 5000, evalCp: -20 },
            { elapsedMs: 4000, evalCp: undefined },
            undefined,
        ]);
    });

    it("moveDetailsToEvals: 詰みセンチネル ±100000 は手数不明の詰みとして表示できる形にする", () => {
        const details = [
            move("3f3e", 3, { raw: "* 100000", evalCp: 100000 }),
            move("5a4b", 2, { raw: "* -100000", evalCp: -100000 }),
        ];
        expect(moveDetailsToEvals(details)).toEqual([
            { elapsedMs: 3000, evalMate: MATE_WITHOUT_PLY },
            { elapsedMs: 2000, evalMate: -MATE_WITHOUT_PLY },
        ]);
        expect(formatEval(undefined, moveDetailsToEvals(details)[0]?.evalMate)).toBe("☗詰み");
        expect(formatEval(undefined, moveDetailsToEvals(details)[1]?.evalMate)).toBe("☖詰み");
    });

    it("setMoveEvalAtPly: 後追いコメントの詰みセンチネルも手数不明の詰みとして表示できる形にする", () => {
        const prev = [{ elapsedMs: 3000, evalCp: 30 }, { elapsedMs: 6000 }];
        const next = setMoveEvalAtPly(prev, 2, { evalCp: -100000 });
        expect(next).toEqual([
            { elapsedMs: 3000, evalCp: 30 },
            { elapsedMs: 6000, evalCp: undefined, evalMate: -MATE_WITHOUT_PLY },
        ]);
        expect(formatEval(next[1]?.evalCp, next[1]?.evalMate)).toBe("☖詰み");
    });

    it("appendMoveEval: broadcast move は消費秒のみで追加し eval は後追い", () => {
        const prev = [{ elapsedMs: 3000, evalCp: 30 }];
        // T 付きの新規手 → elapsedMs のみ (eval 未確定)
        expect(appendMoveEval(prev, 6)).toEqual([
            { elapsedMs: 3000, evalCp: 30 },
            { elapsedMs: 6000 },
        ]);
        // T 無し (旧サーバ) → undefined を追加
        expect(appendMoveEval(prev, 0)).toEqual([{ elapsedMs: 3000, evalCp: 30 }, undefined]);
    });

    it("setMoveEvalAtPly: 該当 ply に eval を後追いし、消費秒は保持する", () => {
        // onMove で消費秒だけ入った状態に、onMoveComment で ply2 の eval を書き込む
        const prev = [{ elapsedMs: 3000, evalCp: 30 }, { elapsedMs: 6000 }];
        const next = setMoveEvalAtPly(prev, 2, { evalCp: -45 });
        expect(next).toEqual([
            { elapsedMs: 3000, evalCp: 30 },
            { elapsedMs: 6000, evalCp: -45 },
        ]);
        // 元配列は不変
        expect(prev[1]).toEqual({ elapsedMs: 6000 });
    });

    it("setMoveEvalAtPly: eval 無しコメント・範囲外 ply は配列を据え置く", () => {
        const prev = [{ elapsedMs: 3000, evalCp: 30 }];
        expect(setMoveEvalAtPly(prev, 1, {})).toBe(prev); // eval 無し
        expect(setMoveEvalAtPly(prev, 5, { evalCp: 10 })).toBe(prev); // 範囲外
    });

    it("snapshot → 増分 move → 増分 comment の一連で moves と整合する", () => {
        // snapshot: 1 手 (eval 付き)
        let evals = moveDetailsToEvals([move("7g7f", 3, { raw: "* 30", evalCp: 30 })]);
        expect(evals).toEqual([{ elapsedMs: 3000, evalCp: 30 }]);
        // broadcast move (ply2): 消費秒のみ
        evals = appendMoveEval(evals, 5);
        expect(evals).toEqual([{ elapsedMs: 3000, evalCp: 30 }, { elapsedMs: 5000 }]);
        // move comment (ply2): 後手視点でも先手視点 -20 のまま
        evals = setMoveEvalAtPly(evals, 2, { evalCp: -20, usiPv: ["2g2f"] });
        expect(evals).toEqual([
            { elapsedMs: 3000, evalCp: 30 },
            { elapsedMs: 5000, evalCp: -20, pv: ["2g2f"] },
        ]);
    });
});

describe("RshogiLiveScoreboard: 形勢・考慮時間・時計", () => {
    const renderScoreboard = (props: Partial<ComponentProps<typeof RshogiLiveScoreboard>> = {}) =>
        render(
            <RshogiLiveScoreboard
                meta={META}
                startSfen="startpos"
                moves={["7g7f", "3c3d"]}
                clocks={mkClocks({ sideToMove: "sente" })}
                elapsedSinceAnchor={0}
                connectionState="connected"
                {...props}
            />,
        );
    const clockOf = (container: HTMLElement, side: "sente" | "gote") => {
        const gauge = container.querySelector<HTMLElement>(
            `[data-side="${side}"] [data-testid="clock-gauge"]`,
        );
        if (!gauge) throw new Error("clock gauge not found");
        return gauge;
    };

    it("評価値は帯と数字 1 つだけで出し、直前の手・消費秒・考慮時間を並べる", () => {
        renderScoreboard({ latestEvalCp: -80, lastMoveElapsedSec: 12, thinkingMs: 35_400 });
        expect(screen.getByRole("img", { name: "評価値 -80" })).toBeDefined();
        expect(screen.getAllByText("-80")).toHaveLength(1);
        expect(screen.getByText("12秒")).toBeDefined();
        expect(screen.getByText("☗ 考慮中")).toBeDefined();
        expect(screen.getByText("0:35")).toBeDefined();
    });

    it("評価値・考慮時間が分からないときは数字を出さない", () => {
        renderScoreboard({ moves: [] });
        expect(screen.queryByText(/^[+-]\d/)).toBeNull();
        expect(screen.getByText("☗ 考慮中")).toBeDefined();
        expect(screen.queryByText(/^\d:\d\d$/)).toBeNull();
    });

    it("終局したら考慮中の代わりに終局と出し、勝った側に印を付ける", () => {
        renderScoreboard({ result: { kind: "resignation", winner: "gote" }, thinkingMs: 5_000 });
        expect(screen.getByText("終局")).toBeDefined();
        expect(screen.queryByText(/考慮中/)).toBeNull();
        expect(screen.getByText("Win").closest("[data-side]")?.getAttribute("data-side")).toBe(
            "gote",
        );
    });

    it("残り時間の割合を帯で出し、1 割を切ったら朱にする", () => {
        const { container } = renderScoreboard({
            meta: { ...META, timeControl: { ...COUNTDOWN, mainSeconds: 600 } },
            clocks: mkClocks({ sente: 300_000, gote: 59_000, sideToMove: "sente" }),
        });
        expect(clockOf(container, "sente").style.width).toBe("50%");
        expect(clockOf(container, "sente").className).toContain("bg-wafuu-sumi");
        expect(clockOf(container, "gote").className).toContain("bg-wafuu-shu");
    });

    it("秒読み中の手番側は 00:00 で固まらず「秒読み」と残秒・その割合を表示する", () => {
        const { container } = renderScoreboard({
            meta: { ...META, timeControl: COUNTDOWN },
            clocks: mkClocks({
                sente: 0,
                gote: 30_000,
                sideToMove: "sente",
                senteInByoyomi: true,
            }),
            elapsedSinceAnchor: 3_000,
        });
        // full 10s から 3s 補間 → ceil(7000/1000)=7
        expect(screen.getByText("秒読み")).toBeDefined();
        expect(screen.getByText("0:07")).toBeDefined();
        expect(clockOf(container, "sente").style.width).toBe("70%");
        // 後手は本体表示のまま (秒読みラベルは 1 件のみ)
        expect(screen.getByText("00:30")).toBeDefined();
    });

    it("終局したら、秒読みのまま止まった時計から朱の印を消す", () => {
        const { container } = renderScoreboard({
            meta: { ...META, timeControl: COUNTDOWN },
            clocks: mkClocks({ sente: 0, sideToMove: "sente", senteInByoyomi: true }),
            elapsedSinceAnchor: 9_500,
            result: { kind: "time_expired", winner: "gote" },
        });
        expect(clockOf(container, "sente").className).not.toContain("bg-wafuu-shu");
        expect(container.querySelector('[data-side="sente"] .bg-wafuu-shu')).toBeNull();
    });

    it("狭い幅では、先後の文字を読み上げ専用にして名前の場所を空ける", () => {
        const { container } = renderScoreboard({
            result: { kind: "resignation", winner: "gote" },
        });
        const hiddenWhenNarrow = (side: string) =>
            [
                ...container.querySelectorAll(`[data-side="${side}"] .max-\\[1279px\\]\\:sr-only`),
            ].map((label) => label.textContent);
        expect(hiddenWhenNarrow("gote")).toEqual(["後手"]);
        expect(hiddenWhenNarrow("sente")).toEqual(["先手"]);
    });
});

describe("RshogiLiveMobileHeader: スマホの盤の上の対局者と残り時間", () => {
    afterEach(() => {
        cleanup();
        installSourceTranslatorForTests();
    });

    it("両対局者の名前と残り時間を出し、観戦中は接続の状態を出さない", () => {
        render(
            <RshogiLiveMobileHeader
                meta={META}
                clocks={mkClocks({ sente: 125_000, gote: 30_000, sideToMove: "gote" })}
                elapsedSinceAnchor={0}
                connectionState="connected"
            />,
        );
        const header = screen.getByRole("region", { name: "対局者と残り時間" });
        expect(header.textContent).toContain(META.senteName);
        expect(header.textContent).toContain(META.goteName);
        expect(screen.getByText("02:05")).toBeDefined();
        // 手番（後手）の時計には、読み上げ用に「手番」を添える。
        expect(screen.getByText("00:30").textContent).toContain("手番");
        expect(screen.queryByText("観戦中")).toBeNull();
    });

    it("手番側の行に考慮時間を出し、つながり直している間は状態に譲る", () => {
        const header = (connectionState: "connected" | "reconnecting") => (
            <RshogiLiveMobileHeader
                meta={META}
                clocks={mkClocks({ sideToMove: "gote" })}
                elapsedSinceAnchor={0}
                connectionState={connectionState}
                latestEvalCp={150}
                thinkingMs={61_000}
            />
        );
        const { rerender } = render(header("connected"));
        expect(screen.getByText("1:01").closest("[data-side]")?.getAttribute("data-side")).toBe(
            "gote",
        );
        expect(screen.getByRole("img", { name: "評価値 +150" })).toBeDefined();
        rerender(header("reconnecting"));
        expect(screen.queryByText("1:01")).toBeNull();
    });

    it("終局したら勝った側に「Win」を付け、状態は出さない", () => {
        render(
            <RshogiLiveMobileHeader
                meta={META}
                clocks={mkClocks({ sideToMove: "sente" })}
                elapsedSinceAnchor={0}
                connectionState="closed"
                result={{ kind: "resignation", winner: "gote" }}
            />,
        );
        expect(screen.getByText("Win").closest("[data-side]")?.getAttribute("data-side")).toBe(
            "gote",
        );
        expect(screen.queryByText("対局終了")).toBeNull();
    });

    it("秒読み中の手番側は「秒読み」と残秒を出す", () => {
        render(
            <RshogiLiveMobileHeader
                meta={{ ...META, timeControl: COUNTDOWN }}
                clocks={mkClocks({
                    sente: 0,
                    gote: 30_000,
                    sideToMove: "sente",
                    senteInByoyomi: true,
                })}
                elapsedSinceAnchor={3_000}
                connectionState="connected"
            />,
        );
        expect(screen.getByText(/秒読み 0:07/)).toBeDefined();
    });

    it.each([
        ["ja", true, false],
        ["en", true, true],
        ["en", false, false],
    ] as const)(
        "%s・秒読み %s のとき、考慮中の文字を隠すか: %s",
        async (locale, inByoyomi, hidden) => {
            setActiveTranslator(createTranslator(locale, await loadCatalog(locale)));
            render(
                <RshogiLiveMobileHeader
                    meta={{ ...META, timeControl: COUNTDOWN }}
                    clocks={mkClocks({
                        sente: inByoyomi ? 0 : 60_000,
                        sideToMove: "sente",
                        senteInByoyomi: inByoyomi,
                    })}
                    elapsedSinceAnchor={3_000}
                    connectionState="connected"
                    thinkingMs={3_000}
                />,
            );
            expect(screen.getByText("0:03")).toBeTruthy();
            const label = screen.getByText(t("viewer.live.thinkingLabel"));
            expect(label.className.includes("sr-only")).toBe(hidden);
        },
    );

    it("時計が無ければ（保存済み棋譜）残り時間を出さず、名前と結果だけにする", () => {
        render(
            <RshogiLiveMobileHeader
                meta={META}
                clocks={null}
                elapsedSinceAnchor={0}
                connectionState="closed"
                result={{ kind: "resignation", winner: "sente" }}
            />,
        );
        const header = screen.getByRole("region", { name: "対局者と残り時間" });
        expect(header.textContent).not.toMatch(/\d\d:\d\d/);
        expect(screen.getByText("Win").closest("[data-side]")?.getAttribute("data-side")).toBe(
            "sente",
        );
    });

    it("つながり直している間は、その状態を出す", () => {
        render(
            <RshogiLiveMobileHeader
                meta={META}
                clocks={mkClocks({ sideToMove: "sente" })}
                elapsedSinceAnchor={0}
                connectionState="reconnecting"
            />,
        );
        expect(screen.getByText("再接続中...")).toBeDefined();
    });
});

describe("RshogiLiveMetaPanel: 読み筋の表示", () => {
    const renderLine = (latestLine: ComponentProps<typeof RshogiLiveMetaPanel>["latestLine"]) =>
        render(<RshogiLiveMetaPanel meta={META} latestLine={latestLine} />);
    afterEach(() => {
        cleanup();
        installSourceTranslatorForTests();
    });

    it("最後に届いた読み筋を、駒の表記と何手目のものかを付けて出す", () => {
        renderLine({
            startSfen: "startpos",
            moves: ["7g7f", "3c3d", "2g2f"],
            moveEvals: [{ pv: ["8c8d"] }, { pv: ["2g2f", "8c8d"] }, { evalCp: 30 }],
        });
        expect(screen.getByText("2手目の読み筋")).toBeDefined();
        expect(screen.getByText("☗2六歩(27)")).toBeDefined();
        expect(screen.getByText("☖8四歩(83)")).toBeDefined();
    });

    it("英語では英語の駒の表記で出す", async () => {
        setActiveTranslator(createTranslator("en", await loadCatalog("en")));
        renderLine({
            startSfen: "startpos",
            moves: ["7g7f"],
            moveEvals: [{ pv: ["3c3d"] }],
        });
        expect(screen.getByText(/^☖\s?P-34$/)).toBeDefined();
        expect(document.body.textContent).not.toMatch(/歩|FU/);
    });

    it("読み筋がまだ無い間も、欄の場所を取っておく", () => {
        renderLine({ startSfen: "startpos", moves: ["7g7f"], moveEvals: [undefined] });
        expect(screen.getByText("読み筋")).toBeDefined();
        expect(screen.getByText("-").parentElement?.className).toContain("h-10");
    });

    it("保存済みの棋譜では読み筋の欄を出さない", () => {
        renderLine(undefined);
        expect(screen.queryByText(/読み筋/)).toBeNull();
    });

    it("#MAX_MOVES は勝者不明でも引き分けとして表示する", () => {
        render(
            <RshogiLiveMetaPanel
                meta={META}
                result={{ kind: "max_moves", endReason: "MAX_MOVES" }}
            />,
        );
        expect(screen.getByText("引き分け (最大手数)")).toBeDefined();
    });

    it("終局直後に勝者が届いていない反則を中断と区別する", () => {
        render(
            <RshogiLiveMetaPanel meta={META} result={{ kind: "abort", endReason: "ILLEGAL" }} />,
        );
        expect(screen.getByText("終局 (反則)")).toBeDefined();
    });
});
