import type { EngineOption, EngineSpeedEnvironment } from "@shogi/app-controller";
import { withNpsRecording } from "@shogi/app-controller";
import {
    createTauriBatchEngineClient,
    createTauriEngineClient,
    createTauriNnueStorage,
} from "@shogi/engine-tauri";
import { t } from "@shogi/i18n";

// Tauri版のストレージは同期的に初期化可能
export const nnueStorage = createTauriNnueStorage();

const rshogiCoreVersion = import.meta.env.VITE_RSHOGI_CORE_VERSION?.trim();

const desktopEngineSpeedEnvironment: EngineSpeedEnvironment = {
    engineVersion: `native:${rshogiCoreVersion || `app-${import.meta.env.VITE_APP_VERSION?.trim() || "0.0.0"}`}`,
    threaded: true,
};

const resolveContentHash = async (nnueId: string) =>
    (await nnueStorage.getMeta(nnueId))?.contentHashSha256 ?? null;

const createRawClient = (defaultMaterialLevel?: number) =>
    createTauriEngineClient({
        defaultMaterialLevel,
        stopMode: "terminate",
        useMockOnError: false,
        debug: true,
    });

const recordSpeed = (client: ReturnType<typeof createRawClient>) =>
    withNpsRecording(client, {
        environment: desktopEngineSpeedEnvironment,
        resolveContentHash,
    });

export const createEngineClient = () => recordSpeed(createRawClient());

const createBatchClient = () => recordSpeed(createTauriBatchEngineClient());

export const builtinEngineOption = (maxParallel: number): EngineOption => ({
    id: "native",
    label: t("common.internalEngineLabel"),
    createClient: () => recordSpeed(createRawClient(9)),
    kind: "internal",
    maxParallel: 1,
    createDeepAnalysisClient: createBatchClient,
    batch: { createClient: createBatchClient, maxParallel },
});

// 対局・解析とメインの探索状態を共有するため、速度は実際の探索から記録する。
export const desktopSpeedSupport = { environment: desktopEngineSpeedEnvironment };
