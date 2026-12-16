import type { NnueMeta } from "@shogi/app-core";
import type { NnuePaths, ToolValues } from "./api";

/** ツールの中のエンジンに評価関数を渡す引数の id (ツールごとに名前が違う)。 */
export interface NativeNnueArgIds {
    nnue: string;
    bucketMode: string;
    progressBuckets: string;
    progressCoeff: string;
    fvScale: string;
}

export const RESCORE_NNUE_ARGS: NativeNnueArgIds = {
    nnue: "nnue",
    fvScale: "fv_scale",
    bucketMode: "ls_bucket_mode",
    progressBuckets: "ls_progress_buckets",
    progressCoeff: "ls_progress_coeff",
};

export const GENSFEN_NNUE_ARGS: NativeNnueArgIds = {
    nnue: "eval_file",
    bucketMode: "bucket_mode",
    progressBuckets: "progress_buckets",
    progressCoeff: "progress_file",
    fvScale: "fv_scale",
};

export function nativeNnueArgIds(ids: NativeNnueArgIds): string[] {
    return Object.values(ids);
}

/**
 * Desktop が管理する評価関数を、ツールの中のエンジンに読ませる引数にする。
 * 振り分けの指定を保存に持たない評価関数は、ヘッダに指定を持つものとしてファイルだけを渡す
 * (振り分けの引数を重ねると、ヘッダと食い違ったときにツールが止まる)。
 */
export function nativeNnueValues(
    meta: NnueMeta,
    paths: NnuePaths,
    ids: NativeNnueArgIds,
    supportsFvScale: boolean,
): { values: ToolValues; problem: "nnue_settings" | "coeff_missing" | "scale_unsupported" | null } {
    const values: ToolValues = { [ids.nnue]: paths.nnue_path };
    const layerStacks = meta.layerStacks;
    if (layerStacks?.bucketMode === "kingrank9") {
        values[ids.bucketMode] = "kingrank9";
    } else if (layerStacks) {
        const buckets = layerStacks.progressBuckets;
        if (buckets === undefined || !Number.isInteger(buckets) || buckets < 1) {
            return { values, problem: "nnue_settings" };
        }
        values[ids.bucketMode] = layerStacks.bucketMode;
        values[ids.progressBuckets] = String(buckets);
        if (buckets !== 1) {
            if (paths.progress_coeff_path === null) return { values, problem: "coeff_missing" };
            values[ids.progressCoeff] = paths.progress_coeff_path;
        }
    }
    if (!supportsFvScale && meta.fvScale) return { values, problem: "scale_unsupported" };
    if (supportsFvScale && meta.fvScale !== undefined) values[ids.fvScale] = String(meta.fvScale);
    return { values, problem: null };
}
