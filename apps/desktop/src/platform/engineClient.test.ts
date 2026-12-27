import { createEngineController } from "@shogi/app-controller";
import { expect, it, vi } from "vitest";
import { builtinEngineOption } from "./engineClient";

type Search = { onmessage: (event: { type: "bestmove"; move: string }) => void };

const { invoke, searches } = vi.hoisted(() => ({
    invoke: vi.fn(),
    searches: [] as Search[],
}));

vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
    invoke,
    Channel: vi.fn(function (this: Search, onmessage: Search["onmessage"]) {
        this.onmessage = onmessage;
    }),
}));

it("解析中に指しても、解析の最善手を AI の手として指さない", async () => {
    // 内蔵エンジンは 1 つなので、新しい検索は前の検索を止め、止まった検索は最善手を返す。
    invoke.mockImplementation(async (command: string, args?: { events: Search }) => {
        if (command !== "engine_search" || !args) return;
        searches.push(args.events);
        searches.at(-2)?.onmessage({ type: "bestmove", move: "2g2f" });
    });
    const native = builtinEngineOption(1);
    const onMoveFromEngine = vi.fn();
    const clock = { mainMs: 0, byoyomiMs: 1000 };
    const controller = createEngineController({
        createClient: native.createClient,
        getClockState: () => ({ sente: clock, gote: clock, lastUpdatedAt: 0 }),
        now: () => 0,
        resolveNnue: async () => null,
        allowAnalysisDuringMatch: true,
        callbacks: { onMoveFromEngine, onMatchEnd: async () => undefined },
    });
    const position = { startSfen: "startpos", moves: [], turn: "sente", ready: true } as const;
    controller.command.syncContext({
        sides: { sente: { role: "human" }, gote: { role: "engine", engineId: native.id } },
        position: { ...position, moves: [] },
        matchRunning: true,
    });
    await controller.command.startAnalysis({ sfen: "startpos", moves: [], ply: 0 });
    expect(controller.getState().isAnalyzing).toBe(true);

    controller.command.setPosition({ ...position, moves: ["7g7f"], turn: "gote" });
    await vi.waitFor(() => expect(searches).toHaveLength(2));
    expect(controller.getState().isAnalyzing).toBe(false);
    expect(onMoveFromEngine).not.toHaveBeenCalled();

    searches[1].onmessage({ type: "bestmove", move: "3c3d" });
    expect(onMoveFromEngine.mock.calls).toEqual([["3c3d"]]);
    await controller.command.disposeAll();
});
