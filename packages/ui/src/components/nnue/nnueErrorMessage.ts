import { LayerStacksError, type NnueError, PROGRESS_COEFFICIENTS_SIZE } from "@shogi/app-core";
import { type SimpleMessageId, t } from "@shogi/i18n";

const NNUE_ERROR_MESSAGES = {
    NNUE_NOT_FOUND: "core.nnue.notFoundError",
    NNUE_INVALID_FORMAT: "core.nnue.invalidFormatError",
    NNUE_INCOMPATIBLE: "core.nnue.incompatibleError",
    NNUE_ALREADY_LOADED: "core.nnue.alreadyLoadedError",
    NNUE_DOWNLOAD_FAILED: "core.nnue.downloadFailedError",
    NNUE_DOWNLOAD_IN_PROGRESS: "core.nnue.downloadInProgressError",
    NNUE_DOWNLOAD_STALLED: "core.nnue.downloadStalledError",
    NNUE_NOT_DOWNLOADED: "core.nnue.notDownloadedError",
    NNUE_RESOLVE_FAILED: "core.nnue.resolveFailedError",
    NNUE_STORAGE_FULL: "core.nnue.storageFullError",
    NNUE_SIZE_MISMATCH: "core.nnue.sizeMismatchError",
    NNUE_HASH_MISMATCH: "core.nnue.hashMismatchError",
    NNUE_STORAGE_FAILED: "core.nnue.storageFailedError",
    NNUE_DELETE_FAILED: "core.nnue.deleteFailedError",
    NNUE_SIZE_EXCEEDED: "core.nnue.sizeExceededError",
    NNUE_VALIDATOR_UNAVAILABLE: "core.nnue.validatorUnavailableError",
} satisfies Record<NnueError["code"], SimpleMessageId>;

export function getNnueErrorMessage(error: NnueError): string {
    return Object.hasOwn(NNUE_ERROR_MESSAGES, error.code)
        ? t(NNUE_ERROR_MESSAGES[error.code])
        : error.message;
}

const LAYER_STACKS_ERRORS = {
    nonFiniteCoefficient: "core.layerStacks.nonFiniteCoefficientError",
    bucketModeRequired: "core.layerStacks.bucketModeRequiredError",
    bucketCountRange: "core.layerStacks.bucketCountRangeError",
    q16BucketCount: "core.layerStacks.q16BucketCountError",
    coefficientsRequired: "core.layerStacks.coefficientsRequiredError",
} satisfies Record<Exclude<LayerStacksError["code"], "coefficientSize">, SimpleMessageId>;

export function getLayerStacksErrorMessage(error: unknown): string {
    if (!(error instanceof LayerStacksError)) {
        return error instanceof Error ? error.message : String(error);
    }
    if (error.code === "coefficientSize") {
        return t("core.layerStacks.coefficientSizeError", { bytes: PROGRESS_COEFFICIENTS_SIZE });
    }
    return t(LAYER_STACKS_ERRORS[error.code]);
}
