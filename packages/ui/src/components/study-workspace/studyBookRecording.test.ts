import { createStudyLayerRef, type StudyBookReading } from "@shogi/app-core";
import { createMockEngineClient } from "@shogi/engine-client";
import { afterEach, expect, it, vi } from "vitest";
import { TEST_LAYER_SPEC } from "./study-test-support";
import { STUDY_BOOK_ENABLED, studyBookRecorder, trackStudyEngine } from "./studyBookRecording";

afterEach(() => localStorage.removeItem(STUDY_BOOK_ENABLED));

it.each(["1", undefined])(
    "MultiPV の設定に失敗したら確認できた既定値 %s だけを使う",
    async (defaultPv) => {
        localStorage.setItem(STUDY_BOOK_ENABLED, "true");
        const defaults: Record<string, string> = {
            Threads: "1",
            USI_Hash: "64",
            DrawValueBlack: "-2",
            DrawValueWhite: "-2",
        };
        if (defaultPv) defaults.MultiPV = defaultPv;
        const client = trackStudyEngine({
            ...createMockEngineClient(),
            setOption: vi.fn().mockRejectedValue(new Error("unsupported")),
            getBookEngineInfo: async () => ({ sha256: "1".repeat(64), defaults }),
        });
        const save = vi.fn(async (_reading: StudyBookReading) => {});
        const error = vi.fn();
        const writes: Promise<void>[] = [];
        const start = studyBookRecorder(save, error, (write) => writes.push(write));
        const layer = createStudyLayerRef(
            { ...TEST_LAYER_SPEC, multiPv: 3 },
            { label: "試験" },
            "read",
        );
        await expect(client.setOption("MultiPV", 3)).rejects.toThrow("unsupported");
        start(client, layer, "n", "sente", null)?.finish("completed", "2g2f");
        await Promise.all(writes);
        if (defaultPv) {
            expect(save.mock.calls[0][0].condition.multipv).toBe(1);
            expect(error).not.toHaveBeenCalled();
        } else {
            expect(save).not.toHaveBeenCalled();
            expect(error).toHaveBeenCalledTimes(1);
        }
    },
);

it.each(["off", "mate0", "mate-0"])("%s の読み全体を保存しない", async (reason) => {
    localStorage.setItem(STUDY_BOOK_ENABLED, "true");
    const client = trackStudyEngine({
        ...createMockEngineClient(),
        getBookEngineInfo: async () => ({
            sha256: "1".repeat(64),
            defaults: {
                Threads: "1",
                MultiPV: "2",
                USI_Hash: "64",
                DrawValueBlack: "-2",
                DrawValueWhite: "-2",
            },
        }),
    });
    const save = vi.fn(async () => {});
    const writes: Promise<void>[] = [];
    const start = studyBookRecorder(save, vi.fn(), (write) => writes.push(write));
    const layer = createStudyLayerRef(TEST_LAYER_SPEC, { label: "試験" }, "read");
    const run = start(client, layer, "n", "sente", null);
    run?.push({ type: "info", depth: 1, pv: ["2g2f"], scoreCp: 100 });
    if (reason === "off") localStorage.setItem(STUDY_BOOK_ENABLED, "false");
    else
        run?.push({
            type: "info",
            depth: 1,
            multipv: 2,
            pv: ["7g7f"],
            scoreMate: reason === "mate0" ? 0 : -0,
        });
    run?.finish("aborted", "2g2f");
    await Promise.all(writes);
    expect(save).not.toHaveBeenCalled();
});

it("識別情報を取得できないエンジンの通知をまとめる", async () => {
    localStorage.setItem(STUDY_BOOK_ENABLED, "true");
    const error = vi.fn();
    const save = vi.fn(async () => {});
    const writes: Promise<void>[] = [];
    const start = studyBookRecorder(save, error, (write) => writes.push(write));
    const layer = createStudyLayerRef(TEST_LAYER_SPEC, { label: "試験" }, "read");
    for (const node of ["a", "b"])
        start(createMockEngineClient(), layer, node, "sente", null)?.finish("aborted");
    await Promise.all(writes);
    expect(error).toHaveBeenCalledTimes(1);
    expect(save).not.toHaveBeenCalled();
});

it("読んだ時の条件、最後の計測値、全候補の先手視点の値と長い読み筋を残す", async () => {
    const getBookEngineInfo = vi.fn(async () => ({
        sha256: "1".repeat(64),
        options: { Threads: "2" },
        defaults: { Threads: "1", USI_Hash: "64", DrawValueBlack: "-2", DrawValueWhite: "-2" },
    }));
    const client = trackStudyEngine({ ...createMockEngineClient(), getBookEngineInfo });
    const save = vi.fn(async (_reading: StudyBookReading) => {});
    const error = vi.fn();
    const start = studyBookRecorder(save, error);
    const layer = createStudyLayerRef(
        { ...TEST_LAYER_SPEC, multiPv: 2 },
        { label: "試験" },
        "read",
    );
    expect(start(client, layer, "n", "gote", null)).toBeUndefined();
    expect(getBookEngineInfo).not.toHaveBeenCalled();
    localStorage.setItem(STUDY_BOOK_ENABLED, "true");
    await client.init({ threads: 2 });
    await client.setOption("MultiPV", 2);
    const run = start(client, layer, "n", "gote", null);
    const pv = ["3c3d", ...Array<string>(60).fill("7g7f")];
    run?.push({
        type: "info",
        depth: 12,
        seldepth: 18,
        scoreCp: 42,
        pv,
        multipv: 1,
        nodes: 1500,
        timeMs: 60,
    });
    run?.push({
        type: "info",
        depth: 12,
        seldepth: 19,
        scoreMate: 7,
        pv: ["8c8d", ...pv],
        multipv: 2,
        nodes: 1400,
        timeMs: 61,
    });
    await client.setOption("MultiPV", 3);
    run?.finish("aborted", "resign");
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(error).not.toHaveBeenCalled();
    expect(save.mock.calls[0][0]).toMatchObject({
        node: "n",
        condition: {
            engine: {
                kind: "wasm",
                name: TEST_LAYER_SPEC.engine.name,
                version: TEST_LAYER_SPEC.engine.version,
            },
            usi_options: { MultiPV: "2", Threads: "2" },
            time_limit_ms: null,
            draw_value_black: -2,
            draw_value_white: -2,
            hash_mb: 64,
        },
        result: {
            completion: "aborted",
            bestmove: "resign",
            nodes: 1400,
            time_ms: 61,
            depth: 12,
            seldepth: 19,
            multipv: [
                { move: "3c3d", score: { cp: -42 }, pv },
                { move: "8c8d", score: { mate: -7 }, pv: ["8c8d", ...pv] },
            ],
        },
    });
});

it.each([undefined, 2, 3])("records observed external MultiPV %s", async (multipv) => {
    localStorage.setItem(STUDY_BOOK_ENABLED, "true");
    const client = trackStudyEngine({
        ...createMockEngineClient(),
        getBookEngineInfo: async () => ({
            sha256: "1".repeat(64),
            evalSha256: "2".repeat(64),
            defaults: { Threads: "1", USI_Hash: "64", DrawValueBlack: "0", DrawValueWhite: "0" },
        }),
    });
    const save = vi.fn(async (_reading: StudyBookReading) => {});
    const writes: Promise<void>[] = [];
    const record = studyBookRecorder(save, vi.fn(), (write) => writes.push(write));
    const layer = createStudyLayerRef(
        {
            ...TEST_LAYER_SPEC,
            engine: { ...TEST_LAYER_SPEC.engine, kind: "external" },
            multiPv: 3,
        },
        { label: "USI" },
        "full",
    );
    await client.setOption("MultiPV", 3);
    const run = record(client, layer, "n", "sente", 86_400_000);
    run?.push({ type: "info", multipv, pv: ["7g7f"], scoreCp: 2 });
    run?.push({ type: "info", multipv: 1, pv: ["2g2f"], scoreCp: 1 });
    run?.finish("aborted");
    await Promise.all(writes);
    expect(save.mock.calls[0][0].condition).toMatchObject({
        multipv: multipv ?? 1,
        time_limit_ms: 86_400_000,
        usi_options: { MultiPV: "3" },
    });
});
