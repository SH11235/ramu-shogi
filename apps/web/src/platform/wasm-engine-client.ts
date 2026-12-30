import type { EngineOption, EngineSpeedEnvironment } from "@shogi/app-controller";
import { withNpsRecording } from "@shogi/app-controller";
import type { EngineClient, EngineErrorCode } from "@shogi/engine-client";
import {
    createWasmEngineClient,
    getStudyReadingHashMb,
    getWasmMaxThreads,
} from "@shogi/engine-wasm";
import { t } from "@shogi/i18n";
import { resolveBuiltinEngineIdentity } from "../lib/builtinEngine";
import { nnueStorage } from "./nnue-storage";
import { usageClient } from "./usage";

export const getWebWasmMaxThreads = (): number => getWasmMaxThreads();

const getWebStudyReadingHashMb = (): number => getStudyReadingHashMb();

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

// engine-wasm が初期化の失敗に付ける種類。探索中の worker の障害にも同じ種類が付くので、init の間に出たものだけを見る
const ENGINE_INIT_FAILURE_CODES: ReadonlySet<EngineErrorCode> = new Set([
    "WASM_INIT_FAILED",
    "WASM_INIT_TIMEOUT",
    "WASM_NETWORK_ERROR",
    "WASM_MEMORY_ERROR",
    "WASM_WORKER_SPAWN_ERROR",
]);

const isWasmPanic = (error: unknown): boolean => {
    const message = (error instanceof Error ? error.message : String(error)).toLowerCase();
    return message.includes("runtimeerror") && message.includes("unreachable");
};

/**
 * `init` の実行中に初期化の失敗が通知されるか、wasm の panic で `init` が reject されたら、その `init` 1 回につき
 * `report` へ 1 回知らせる（どの画面でエンジンを作っても数えるため、作る所で付ける）。取り消しは失敗を通知しない
 * ので数えない。停止のたびの作り直しなど、`init` の外で始まって終わる初期化の失敗は数えない
 */
export function reportEngineInitFailures<C extends Pick<EngineClient, "subscribe" | "init">>(
    client: C,
    report: () => void,
): C {
    let initializing = 0;
    let failed = false;
    client.subscribe((event) => {
        if (
            initializing > 0 &&
            event.type === "error" &&
            event.severity !== "warning" &&
            event.code !== undefined &&
            ENGINE_INIT_FAILURE_CODES.has(event.code)
        ) {
            failed = true;
        }
    });
    const init = async (...args: Parameters<C["init"]>): Promise<void> => {
        initializing += 1;
        try {
            await client.init(...args);
        } catch (error) {
            // 初期化中の wasm の panic は、Worker を作り直すだけで失敗の通知を出さずに init を reject する
            if (isWasmPanic(error)) failed = true;
            throw error;
        } finally {
            initializing -= 1;
            if (initializing === 0 && failed) {
                failed = false;
                report();
            }
        }
    };
    return { ...client, init };
}

const createRawClient = (reuseStudyWorker = false) =>
    reportEngineInitFailures(
        createWasmEngineClient({
            stopMode: "terminate",
            reuseStudyWorker,
            defaultInitOptions: { threads: wasmThreads },
            logWarningsToConsole: true,
        }),
        () => usageClient.track("failure", { kind: "engine_init" }),
    );

const createRecordingClient = (reuseStudyWorker: boolean) =>
    withNpsRecording(createRawClient(reuseStudyWorker), {
        environment: webEngineSpeedEnvironment,
        resolveContentHash,
    });

export const createWebWasmEngineClient = () => createRecordingClient(false);

/** 「速さを測る」用。動いているエンジンとしては数えるが、対局での実測には入れない。 */
export const createWebSpeedBenchmarkClient = () =>
    withNpsRecording(createRawClient(), {
        environment: webEngineSpeedEnvironment,
        resolveContentHash,
        record: false,
    });

/** 画面に渡すエンジンの選択肢。`supportsMate`・`deepReadHashMb` は研究ノートの画面だけが読む。 */
export function createWebEngineOptions(reuseStudyWorker = false): EngineOption[] {
    return [
        {
            id: "wasm",
            label: t("common.internalEngineLabel"),
            createClient: reuseStudyWorker
                ? () => createRecordingClient(true)
                : createWebWasmEngineClient,
            kind: "internal",
            supportsMate: true,
            maxThreads: getWebWasmMaxThreads(),
            deepReadHashMb: getWebStudyReadingHashMb(),
        },
    ];
}
