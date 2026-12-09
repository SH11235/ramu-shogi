import type { NnueSelection, ResolvedNnue } from "@shogi/app-core";
import {
    findNnueMetaProblem,
    latestPresetMeta,
    NnueError,
    type NnueMetaProblem,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { useState } from "react";
import { useNnueContextOptional } from "../providers/NnueContext";

function localizeMetaProblem(problem: NnueMetaProblem): NnueError {
    switch (problem.reason) {
        case "fvScaleRequired":
            return new NnueError(
                problem.code,
                t("core.nnue.fvScaleRequiredError", { name: problem.displayName }),
                problem,
            );
        case "layerStacksRequired":
            return new NnueError(problem.code, t("core.nnue.layerStacksRequiredError"), problem);
        case "invalidLayerStacks":
            return new NnueError(problem.code, t("core.nnue.resolveFailedError"), problem);
    }
}

interface UseLazyNnueLoaderOptions {
    /**
     * presetKey から表示名を取得する関数
     * 指定しない場合は presetKey がそのまま表示される
     */
    getPresetDisplayName?: (presetKey: string) => string | undefined;
}

interface UseLazyNnueLoaderReturn {
    /**
     * NNUE を解決する
     * @param selection NNUE 選択状態
     * @returns 解決済みの ResolvedNnue（nnueId と fvScale）、または null（駒得評価）
     * @throws NnueError 未ダウンロードのプリセットが指定された場合
     */
    resolveNnue: (selection: NnueSelection) => Promise<ResolvedNnue | null>;
    /** エラー */
    error: NnueError | null;
    /** エラーをクリア */
    clearError: () => void;
}

/**
 * NNUE 解決フック
 *
 * NnueSelection を受け取り、実際の nnueId を返す。
 * プリセット指定の場合、IndexedDB にあればその id を返し、
 * なければエラーをスロー（自動ダウンロードはしない）。
 */
export function useLazyNnueLoader(options?: UseLazyNnueLoaderOptions): UseLazyNnueLoaderReturn {
    const { getPresetDisplayName } = options ?? {};
    const context = useNnueContextOptional();
    const storage = context?.storage ?? null;

    const [error, setError] = useState<NnueError | null>(null);

    /**
     * nnueId から ResolvedNnue を作成するヘルパー
     * @throws NnueError fvScale が設定されていない場合
     */
    const createResolvedNnue = async (nnueId: string): Promise<ResolvedNnue> => {
        if (!storage) {
            throw new NnueError("NNUE_RESOLVE_FAILED", t("nnue.loader.storageUnavailableError"));
        }
        const meta = await storage.getMeta(nnueId);
        if (!meta) {
            throw new NnueError("NNUE_RESOLVE_FAILED", t("nnue.loader.fileMissingError"));
        }
        const problem = findNnueMetaProblem(meta);
        if (problem) throw localizeMetaProblem(problem);
        return {
            layerStacks: meta.layerStacks,
            nnueId,
            // findNnueMetaProblem が FV_SCALE 未設定を弾いている
            fvScale: meta.fvScale as number,
        };
    };

    /**
     * NNUE を解決する
     *
     * 1. presetKey が null → nnueId をそのまま返す（fvScale も取得）
     * 2. presetKey が設定されている:
     *    a. IndexedDB に該当 presetKey の NNUE があるか確認
     *    b. あれば → その id と fvScale を返す
     *    c. なければ → エラーをスロー（自動ダウンロードはしない）
     */
    const resolveNnue = async (selection: NnueSelection): Promise<ResolvedNnue | null> => {
        setError(null);

        try {
            // プリセット指定でない場合は nnueId をそのまま返す（fvScale も取得）
            if (!selection.presetKey) {
                if (!selection.nnueId) {
                    return null;
                }
                return createResolvedNnue(selection.nnueId);
            }

            // storage がない場合はエラー（fvScale を解決できない）
            if (!storage) {
                throw new NnueError(
                    "NNUE_RESOLVE_FAILED",
                    t("nnue.loader.storageUnavailableError"),
                );
            }

            const presetKey = selection.presetKey;

            // IndexedDB に該当 presetKey の NNUE があるか確認
            const meta = latestPresetMeta(await storage.listByPresetKey(presetKey), presetKey);
            if (meta) {
                const problem = findNnueMetaProblem(
                    meta,
                    getPresetDisplayName?.(presetKey) || meta.displayName,
                );
                if (problem) throw localizeMetaProblem(problem);
                return createResolvedNnue(meta.id);
            }

            // 未ダウンロードのプリセット → エラーをスロー
            const displayName = getPresetDisplayName?.(presetKey) ?? presetKey;
            throw new NnueError(
                "NNUE_NOT_DOWNLOADED",
                t("nnue.loader.downloadRequiredError", { name: displayName }),
            );
        } catch (e) {
            if (e instanceof NnueError) {
                setError(e);
                throw e;
            }
            const err = new NnueError("NNUE_RESOLVE_FAILED", t("nnue.loader.resolveError"), e);
            setError(err);
            throw err;
        }
    };

    const clearError = () => {
        setError(null);
    };

    return {
        resolveNnue,
        error,
        clearError,
    };
}
