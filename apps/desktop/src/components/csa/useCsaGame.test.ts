import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, expectTypeOf, it, vi } from "vitest";
import { sessionEvents } from "../../../src-tauri/tests/fixtures/csaSessionEvents";
import { type CsaConfig, type CsaSearchInfo, type CsaSessionEvent, useCsaGame } from "./useCsaGame";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));

const config: CsaConfig = {
    server: {
        host: "localhost",
        port: 4081,
        user_id: "test",
        password: "test",
        floodgate: false,
        tcp_keepalive: true,
    },
    engine: {
        type: "builtin",
        registration_id: null,
        options: {},
        ponder: false,
        startup_timeout_sec: 30,
    },
    time: { margin_ms: 2500 },
    game: { max_games: 1, restart_engine_every_game: false },
    record: { save_dir: "" },
    reconnect: null,
};

function deferred(): { promise: Promise<void>; resolve: () => void } {
    let resolve: () => void = () => {};
    const promise = new Promise<void>((resolvePromise) => {
        resolve = resolvePromise;
    });
    return { promise, resolve };
}

it("matches the Rust session event tags and payload types", () => {
    type Sample = (typeof sessionEvents)[number];
    type Resumed = Extract<CsaSessionEvent, { type: "resumed" }>;
    expectTypeOf<CsaSessionEvent["type"]>().toEqualTypeOf<Sample["type"]>();
    expectTypeOf<Extract<CsaSessionEvent, { type: "game_ended" }>["result"]>().toEqualTypeOf<
        Extract<Sample, { type: "game_ended" }>["result"]
    >();
    expectTypeOf<Resumed["remaining_time_sec_self"]>().toEqualTypeOf<number | null>();
    expectTypeOf<Resumed["remaining_time_sec_opp"]>().toEqualTypeOf<number | null>();
    expectTypeOf<
        Extract<CsaSessionEvent, { type: "move" }>["search"]
    >().toEqualTypeOf<CsaSearchInfo | null>();
});

describe("useCsaGame start", () => {
    beforeEach(() => {
        vi.resetAllMocks();
        vi.mocked(listen).mockResolvedValue(() => {});
    });

    it("ignores unknown notifications from newer senders", () => {
        const { result } = renderHook(useCsaGame);
        const initial = result.current.state;
        const onSession = vi.mocked(listen).mock.calls[0]?.[1];
        act(() =>
            onSession?.({ event: "csa://session", id: 1, payload: { type: "future_event" } }),
        );
        expect(result.current.state).toBe(initial);
    });

    it("keeps the board unchanged until a move is confirmed", () => {
        const { result } = renderHook(useCsaGame);
        const onSession = vi.mocked(listen).mock.calls[0]?.[1];
        expect(vi.mocked(listen).mock.calls[0]?.[0]).toBe("csa://session");
        const initial = result.current.state;
        for (const payload of sessionEvents) {
            if (payload.type === "best_move_selected" || payload.type === "move_sent") {
                act(() => onSession?.({ event: "csa://session", id: 1, payload }));
                expect(result.current.state).toBe(initial);
            }
        }
        const move = sessionEvents.find((event) => event.type === "move" && event.search !== null);
        act(() => onSession?.({ event: "csa://session", id: 1, payload: move }));
        expect(result.current.state).toMatchObject({
            moves: ["7g7f"],
            sfen: "after",
            searchInfo: { depth: 10 },
        });
    });

    it("only invokes one start while the command is pending", async () => {
        const pending = deferred();
        vi.mocked(invoke).mockReturnValue(pending.promise);
        const { result } = renderHook(useCsaGame);

        act(() => {
            void result.current.start(config);
            void result.current.start(config);
        });

        expect(invoke).toHaveBeenCalledExactlyOnceWith("csa_start", { config });
        expect(result.current.state.status).toBe("starting");

        await act(async () => pending.resolve());

        expect(result.current.state.status).toBe("connecting");
    });

    it("keeps session events received before the start response", async () => {
        const pending = deferred();
        vi.mocked(invoke).mockReturnValue(pending.promise);
        const { result } = renderHook(useCsaGame);
        const onSession = vi.mocked(listen).mock.calls[0]?.[1];

        act(() => {
            void result.current.start(config);
            onSession?.({ event: "csa://session", id: 1, payload: { type: "game_started" } });
        });

        expect(result.current.state.status).toBe("playing");

        await act(async () => pending.resolve());

        expect(result.current.state.status).toBe("playing");
    });

    it("shows a command failure and allows a retry after reset", async () => {
        vi.mocked(invoke).mockRejectedValueOnce("engine busy").mockResolvedValueOnce(undefined);
        const { result } = renderHook(useCsaGame);

        await act(() => result.current.start(config));

        expect(result.current.state).toMatchObject({
            status: "error",
            error: "engine busy",
        });

        act(() => result.current.reset());
        await act(() => result.current.start(config));

        expect(invoke).toHaveBeenCalledTimes(2);
        expect(result.current.state).toMatchObject({ status: "connecting", error: null });
    });
    it("shows coded failures in the display language", async () => {
        vi.mocked(invoke).mockRejectedValueOnce({
            code: "csaSessionAlreadyRunning",
            message: "CSA session is already running",
        });
        const { result } = renderHook(useCsaGame);

        await act(() => result.current.start(config));
        expect(result.current.state.error).toBe("CSA 対局セッションが既に実行中です");

        act(() => result.current.reset());
        const onSession = vi.mocked(listen).mock.calls[0]?.[1];
        act(() => {
            onSession?.({
                event: "csa://session",
                id: 2,
                payload: {
                    type: "error",
                    kind: "session",
                    message: "failed to connect: refused",
                    code: "csaConnectFailed",
                    detail: "refused",
                },
            });
        });
        expect(result.current.state.error).toBe("サーバーに接続できませんでした: refused");
    });
});
