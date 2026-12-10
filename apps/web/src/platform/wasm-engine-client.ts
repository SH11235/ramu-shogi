import type { EngineSpeedEnvironment } from "@shogi/app-controller";
import { withNpsRecording } from "@shogi/app-controller";
import type { EngineClient, EngineErrorCode } from "@shogi/engine-client";
import {
    createWasmEngineClient,
    getStudyReadingHashMb,
    getWasmMaxThreads,
} from "@shogi/engine-wasm";
import { resolveBuiltinEngineIdentity } from "../lib/builtinEngine";
import { nnueStorage } from "./nnue-storage";
import { usageClient } from "./usage";

export const getWebWasmMaxThreads = (): number => getWasmMaxThreads();

export const getWebStudyReadingHashMb = (): number => getStudyReadingHashMb();

export const DEFAULT_WASM_THREADS = 4;

export function resolveWasmThreads(raw = import.meta.env.VITE_WASM_THREADS): number {
    if (typeof raw !== "string" || raw.trim() === "") return DEFAULT_WASM_THREADS;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_WASM_THREADS;
    return Math.trunc(parsed);
}

const wasmThreads = resolveWasmThreads();

const builtinEngine = resolveBuiltinEngineIdentity();

export const webEngineSpeedEnvironment: EngineSpeedEnvironment = {
    engineVersion: `wasm:${builtinEngine.version ?? `app-${builtinEngine.appVersion}`}`,
    threaded:
        typeof crossOriginIsolated !== "undefined" &&
        crossOriginIsolated &&
        typeof SharedArrayBuffer !== "undefined",
};

const resolveContentHash = async (nnueId: string) =>
    (await nnueStorage.getMeta(nnueId))?.contentHashSha256 ?? null;

// engine-wasm が初期化の失敗を分類した種類。探索中の失敗や警告は数えない
const ENGINE_INIT_FAILURE_CODES: ReadonlySet<EngineErrorCode> = new Set([
    "WASM_INIT_FAILED",
    "WASM_INIT_TIMEOUT",
    "WASM_NETWORK_ERROR",
    "WASM_MEMORY_ERROR",
    "WASM_WORKER_SPAWN_ERROR",
]);

/** エンジンが初期化に失敗したことを `report` へ知らせる（どの画面でエンジンを作っても数えるため、作る所で付ける） */
export function reportEngineInitFailures<C extends Pick<EngineClient, "subscribe">>(
    client: C,
    report: () => void,
): C {
    client.subscribe((event) => {
        if (
            event.type === "error" &&
            event.severity !== "warning" &&
            event.code !== undefined &&
            ENGINE_INIT_FAILURE_CODES.has(event.code)
        ) {
            report();
        }
    });
    return client;
}

const createRawClient = () =>
    reportEngineInitFailures(
        createWasmEngineClient({
            stopMode: "terminate",
            defaultInitOptions: { threads: wasmThreads },
            logWarningsToConsole: true,
        }),
        () => usageClient.track("failure", { kind: "engine_init" }),
    );

export const createWebWasmEngineClient = () =>
    withNpsRecording(createRawClient(), {
        environment: webEngineSpeedEnvironment,
        resolveContentHash,
    });

/** 「速さを測る」用。動いているエンジンとしては数えるが、対局での実測には入れない。 */
export const createWebSpeedBenchmarkClient = () =>
    withNpsRecording(createRawClient(), {
        environment: webEngineSpeedEnvironment,
        resolveContentHash,
        record: false,
    });
