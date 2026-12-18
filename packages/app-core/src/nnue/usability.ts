import { NnueError } from "./errors";
import { validateLayerStacks } from "./layer-stacks";
import type { NnueFormat, NnueMeta } from "./types";

export function requiresLayerStacks(format?: Partial<NnueFormat>): boolean {
    return Boolean(format?.architecture?.includes("LayerStacks") && !format.embeddedRouting);
}

/** 同じ配布 AI が端末に複数あるときに使う版（最後に保存したもの）。 */
export function latestPresetMeta(metas: readonly NnueMeta[], presetKey: string): NnueMeta | null {
    let latest: NnueMeta | null = null;
    for (const meta of metas) {
        if (meta.source !== "preset" || meta.presetKey !== presetKey) continue;
        if (!latest || meta.createdAt > latest.createdAt) latest = meta;
    }
    return latest;
}

export class NnueMetaProblem extends NnueError {
    constructor(
        readonly reason: "fvScaleRequired" | "layerStacksRequired" | "invalidLayerStacks",
        readonly displayName: string,
        cause?: unknown,
    ) {
        super(
            "NNUE_RESOLVE_FAILED",
            reason === "fvScaleRequired" ? "FV_SCALE is required" : "振り分け方式を設定できません",
            cause,
        );
        this.name = "NnueMetaProblem";
    }
}

/**
 * この評価関数をエンジンに渡せない理由。渡せるなら null。
 * 対局・解析で使う前の確認と、自動で選ぶときの候補の確認で同じ判定を使う。
 */
export function findNnueMetaProblem(
    meta: NnueMeta,
    displayName: string = meta.displayName,
): NnueMetaProblem | null {
    if (meta.fvScale === undefined) {
        return new NnueMetaProblem("fvScaleRequired", displayName);
    }
    if (requiresLayerStacks(meta.format) && !meta.layerStacks) {
        return new NnueMetaProblem("layerStacksRequired", displayName);
    }
    if (meta.layerStacks) {
        try {
            validateLayerStacks(meta.layerStacks);
        } catch (error) {
            return new NnueMetaProblem("invalidLayerStacks", displayName, error);
        }
    }
    return null;
}
