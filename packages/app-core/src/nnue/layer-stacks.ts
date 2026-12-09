import type { LayerStacksConfig } from "./types";

export const PROGRESS_COEFFICIENTS_SIZE = 81 * 1548 * 8;

type LayerStacksErrorCode =
    | "coefficientSize"
    | "nonFiniteCoefficient"
    | "bucketModeRequired"
    | "bucketCountRange"
    | "q16BucketCount"
    | "coefficientsRequired";

export class LayerStacksError extends Error {
    constructor(readonly code: LayerStacksErrorCode) {
        super(code);
        this.name = "LayerStacksError";
    }
}

export function encodeProgressCoefficients(
    bytes: Uint8Array,
    mode: LayerStacksConfig["bucketMode"] = "progresskpabs",
): string {
    if (bytes.byteLength !== PROGRESS_COEFFICIENTS_SIZE) {
        throw new LayerStacksError("coefficientSize");
    }
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < bytes.byteLength; i += 8) {
        const value = view.getFloat64(i, true);
        if (!Number.isFinite(mode === "progresskpabsq16" ? value : Math.fround(value)))
            throw new LayerStacksError("nonFiniteCoefficient");
    }
    let binary = "";
    for (let i = 0; i < bytes.length; i += 8192) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    return btoa(binary);
}

export function validateLayerStacks(config: LayerStacksConfig): void {
    if (config.bucketMode === "kingrank9") return;
    if (config.bucketMode !== "progresskpabs" && config.bucketMode !== "progresskpabsq16")
        throw new LayerStacksError("bucketModeRequired");
    if (
        !Number.isInteger(config.progressBuckets) ||
        (config.progressBuckets ?? 0) < 1 ||
        (config.progressBuckets ?? 0) > 16
    ) {
        throw new LayerStacksError("bucketCountRange");
    }
    if (
        config.bucketMode === "progresskpabsq16" &&
        ![2, 4, 8, 16].includes(config.progressBuckets ?? 0)
    ) {
        throw new LayerStacksError("q16BucketCount");
    }
    if ((config.progressBuckets ?? 0) > 1 && !config.progressCoeffBase64) {
        throw new LayerStacksError("coefficientsRequired");
    }
}
