import { NnueError } from "./errors";
import { validateLayerStacks } from "./layer-stacks";
import type { NnueMeta } from "./types";

/** 同じ配布 AI が端末に複数あるときに使う版（最後に保存したもの）。 */
export function latestPresetMeta(metas: readonly NnueMeta[], presetKey: string): NnueMeta | null {
    let latest: NnueMeta | null = null;
    for (const meta of metas) {
        if (meta.source !== "preset" || meta.presetKey !== presetKey) continue;
        if (!latest || meta.createdAt > latest.createdAt) latest = meta;
    }
    return latest;
}

/**
 * この評価関数をエンジンに渡せない理由。渡せるなら null。
 * 対局・解析で使う前の確認と、自動で選ぶときの候補の確認で同じ判定を使う。
 */
export function findNnueMetaProblem(
    meta: NnueMeta,
    displayName: string = meta.displayName,
): NnueError | null {
    if (meta.fvScale === undefined) {
        return new NnueError(
            "NNUE_RESOLVE_FAILED",
            `評価関数「${displayName}」の FV_SCALE が未設定です。「AI（評価関数）」を開いて FV_SCALE を設定してください。`,
        );
    }
    if (meta.format?.architecture.includes("LayerStacks") && !meta.layerStacks) {
        return new NnueError(
            "NNUE_RESOLVE_FAILED",
            "LayerStacks の振り分け方式が未設定です。「AI（評価関数）」で設定してください。",
        );
    }
    if (meta.layerStacks) {
        try {
            validateLayerStacks(meta.layerStacks);
        } catch (error) {
            return new NnueError("NNUE_RESOLVE_FAILED", "評価関数の解決に失敗しました", error);
        }
    }
    return null;
}
