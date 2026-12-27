import type { NnueSelection } from "@shogi/app-core";
import type { EngineOption } from "@shogi/ui/components/shogi-match/types";
import { act, renderHook, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { deferred, HIRATE } from "../book-test-support";
import type { useEvaluator } from "./useEvaluator";

type Obtained = Awaited<ReturnType<ReturnType<typeof useEvaluator>["ensure"]>>;

const COCO: NnueSelection = { presetKey: "coco", nnueId: null };
const evaluator = vi.hoisted(() => ({
    current: null as NnueSelection | null,
    ensure: vi.fn<(signal: AbortSignal) => Promise<Obtained>>(),
}));
vi.mock("./useEvaluator", () => ({
    useEvaluator: () => ({ ...evaluator, manager: {}, listed: true, dialog: null }),
}));
const read = vi.hoisted(() => vi.fn());
vi.mock("./reader", async (original) => ({
    ...(await original<object>()),
    createBookReader: () => ({ read, pause: vi.fn(), dispose: vi.fn() }),
}));

const { useBookReader } = await import("./useBookReader");

const engine = { createClient: vi.fn(), maxThreads: 1 } as unknown as EngineOption;
const target = { line: { start: HIRATE, startPly: 0, moves: [] }, ply: 0, sfen: "s", wants: [] };

/** 検討を始めた後の、読みの状態と、始める・止める。 */
const start = (onUndecided = vi.fn()) =>
    renderHook(() => {
        const [reading, setReading] = useState(true);
        const [failed, setFailed] = useState(false);
        const analysis = {
            reading,
            start: () => setReading(true),
            stop: () => setReading(false),
            fail: () => {
                setReading(false);
                setFailed(true);
            },
        };
        return { ...useBookReader({ engine, target, analysis, onUndecided }), ...analysis, failed };
    });

const setHidden = (hidden: boolean) =>
    act(async () => {
        vi.spyOn(document, "hidden", "get").mockReturnValue(hidden);
        document.dispatchEvent(new Event("visibilitychange"));
    });

beforeEach(() => {
    evaluator.current = null;
    read.mockReset();
});
afterEach(() => vi.restoreAllMocks());

it("評価関数がそろったら、続けて読み始める", async () => {
    const { promise, resolve } = deferred<Obtained>();
    evaluator.ensure.mockReturnValueOnce(promise);
    start();
    expect(read).not.toHaveBeenCalled();
    evaluator.current = COCO;
    await act(async () => resolve(COCO));
    expect(read).toHaveBeenCalledWith(target);
});

it("ダウンロードを断ったら、失敗とは言わずに止める", async () => {
    evaluator.ensure.mockResolvedValueOnce("declined");
    const { result } = start();
    await waitFor(() => expect(result.current.reading).toBe(false));
    expect(result.current).toMatchObject({ failed: false, trouble: null });
    expect(read).not.toHaveBeenCalled();
});

it("どの AI で読むかをまだ選んでいなければ、失敗とは言わずに止めて、選んでもらう", async () => {
    evaluator.ensure.mockResolvedValueOnce("undecided");
    const onUndecided = vi.fn();
    const { result } = start(onUndecided);
    await waitFor(() => expect(onUndecided).toHaveBeenCalledOnce());
    expect(result.current).toMatchObject({ reading: false, failed: false, trouble: null });
    expect(read).not.toHaveBeenCalled();
});

it("取りに行けなければ、理由を残して止める", async () => {
    evaluator.ensure.mockResolvedValueOnce("failed");
    const { result } = start();
    await waitFor(() => expect(result.current.failed).toBe(true));
    expect(result.current).toMatchObject({ reading: false, trouble: "noEvaluator" });
});

it("ダウンロードの間に画面を離れても続け、戻ってから読み始める", async () => {
    const { promise, resolve } = deferred<Obtained>();
    evaluator.ensure.mockReturnValueOnce(promise);
    const { result } = start();
    await setHidden(true);
    // 画面を離れると、検討は止まる。
    act(() => result.current.stop());
    expect(evaluator.ensure.mock.lastCall?.[0].aborted).toBe(false);
    evaluator.current = COCO;
    await act(async () => resolve(COCO));
    expect(read).not.toHaveBeenCalled();
    await setHidden(false);
    expect(read).toHaveBeenCalledWith(target);
});
