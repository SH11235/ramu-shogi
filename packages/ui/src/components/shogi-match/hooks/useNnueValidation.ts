import type { NnueMeta, NnueSelection, PresetWithStatus } from "@shogi/app-core";
import { useEffect, useRef } from "react";

const logFallback = (reason: string, detail: Record<string, unknown>) => {
    console.warn("[nnue] fallback", { reason, ...detail });
};

const MATERIAL: NnueSelection = { presetKey: null, nnueId: null };

/** 選択を確かめるのに使う一覧と既定値 */
export interface NnueSelectionCheckContext {
    /** ストレージ内の NNUE ファイル一覧 */
    nnueList: NnueMeta[];
    /** NNUE 一覧のロード状態 */
    isNnueListLoading: boolean;
    /** プリセット一覧 */
    presets: PresetWithStatus[];
    /** プリセット一覧のロード状態 */
    isPresetsLoading: boolean;
    /**
     * プリセット一覧の取得に成功したか。失敗・期限切れのときの空の一覧では選択を確かめない
     * （空の一覧を根拠に駒得へ替えて保存してしまう）。
     */
    hasLoadedPresets: boolean;
    /** デフォルトの NNUE 選択 */
    defaultNnueSelection: NnueSelection;
    /** manifest.json の URL（未指定時は null） */
    manifestUrl?: string;
}

/**
 * 選択が使えなくなっていたら、代わりの選択を返す（直す必要が無ければ null）。
 * 1. カスタム NNUE（presetKey が null）が削除された場合、デフォルトにリセット
 * 2. manifestUrl 未指定時にプリセット選択されている場合、リセット（ただしダウンロード済みなら保持）
 * 3. manifestUrl 指定時にプリセットキーが不正な場合、先頭プリセットまたは駒得にフォールバック
 * 4. 保存された選択が無いまま駒得になっている場合、デフォルトのプリセットにする
 */
export function correctNnueSelection(
    selection: NnueSelection,
    hasStoredSelection: boolean,
    context: NnueSelectionCheckContext,
): { selection: NnueSelection; reason: string } | null {
    const {
        nnueList,
        isNnueListLoading,
        presets,
        isPresetsLoading,
        hasLoadedPresets,
        defaultNnueSelection,
        manifestUrl,
    } = context;
    let next = selection;
    let reason: string | null = null;
    const fix = (value: NnueSelection, why: string): void => {
        next = value;
        reason = why;
    };

    if (!isNnueListLoading) {
        if (next.presetKey === null && next.nnueId && !nnueList.some((n) => n.id === next.nnueId)) {
            fix(defaultNnueSelection, "missing-custom-nnue");
        }
        const presetKey = next.presetKey;
        if (
            !manifestUrl &&
            presetKey &&
            !nnueList.some((n) => n.source === "preset" && n.presetKey === presetKey)
        ) {
            fix(MATERIAL, "manifest-url-missing");
        }
    }

    if (manifestUrl && !isPresetsLoading && hasLoadedPresets) {
        if (next.presetKey) {
            if (presets.length === 0) {
                fix(MATERIAL, "preset-empty");
            } else if (!presets.some((p) => p.config.presetKey === next.presetKey)) {
                fix({ presetKey: presets[0].config.presetKey, nnueId: null }, "invalid-preset-key");
            }
        }
        // 既定の AI が配布一覧に無ければ、戻す先として使えない。
        const isDefaultPreset =
            defaultNnueSelection.presetKey !== null &&
            defaultNnueSelection.nnueId === null &&
            presets.some((p) => p.config.presetKey === defaultNnueSelection.presetKey);
        if (
            isDefaultPreset &&
            !hasStoredSelection &&
            next.presetKey === null &&
            next.nnueId === null
        ) {
            fix(defaultNnueSelection, "material-default-migrated");
        }
    }

    return reason === null ? null : { selection: next, reason };
}

/**
 * NNUE 選択のバリデーションと自動修正のためのフック（直し方は `correctNnueSelection`）
 */
export function useNnueValidation(
    deps: NnueSelectionCheckContext & {
        /** false の間は直さない（ほかの処理が同じ描画で選択を決めているとき） */
        enabled?: boolean;
        /** 対局用 NNUE 選択（先手） */
        senteNnueSelection: NnueSelection;
        setSenteNnueSelection: (selection: NnueSelection) => void;
        /** 対局用 NNUE 選択（後手） */
        goteNnueSelection: NnueSelection;
        setGoteNnueSelection: (selection: NnueSelection) => void;
        /** 分析用 NNUE 選択 */
        analysisNnueSelection: NnueSelection;
        setAnalysisNnueSelection: (selection: NnueSelection) => void;
        /** localStorageに選択が保存されているか */
        hasStoredSenteSelection: boolean;
        hasStoredGoteSelection: boolean;
        hasStoredAnalysisSelection: boolean;
        /** エンジンを再起動するコールバック */
        restartEngineForNnue?: ((side: "sente" | "gote", selection: NnueSelection) => void) | null;
    },
) {
    const {
        enabled = true,
        senteNnueSelection,
        setSenteNnueSelection,
        goteNnueSelection,
        setGoteNnueSelection,
        analysisNnueSelection,
        setAnalysisNnueSelection,
        nnueList,
        isNnueListLoading,
        presets,
        isPresetsLoading,
        hasLoadedPresets,
        hasStoredSenteSelection,
        hasStoredGoteSelection,
        hasStoredAnalysisSelection,
        defaultNnueSelection,
        manifestUrl,
        restartEngineForNnue,
    } = deps;

    const hasLoggedMaterialDefaultRef = useRef(false);

    useEffect(() => {
        if (!enabled) return;
        const context: NnueSelectionCheckContext = {
            nnueList,
            isNnueListLoading,
            presets,
            isPresetsLoading,
            hasLoadedPresets,
            defaultNnueSelection,
            manifestUrl,
        };
        const targets = [
            ["sente", senteNnueSelection, setSenteNnueSelection, hasStoredSenteSelection],
            ["gote", goteNnueSelection, setGoteNnueSelection, hasStoredGoteSelection],
            [
                "analysis",
                analysisNnueSelection,
                setAnalysisNnueSelection,
                hasStoredAnalysisSelection,
            ],
        ] as const;
        for (const [side, selection, setSelection, hasStored] of targets) {
            const fixed = correctNnueSelection(selection, hasStored, context);
            if (!fixed) continue;
            setSelection(fixed.selection);
            if (side !== "analysis") restartEngineForNnue?.(side, fixed.selection);
            logFallback(fixed.reason, { side });
        }

        if (!manifestUrl || isPresetsLoading || !hasLoadedPresets) return;
        if (hasLoggedMaterialDefaultRef.current) return;
        if (
            hasStoredSenteSelection &&
            senteNnueSelection.presetKey === null &&
            senteNnueSelection.nnueId === null
        ) {
            hasLoggedMaterialDefaultRef.current = true;
            logFallback("selection-stored-as-material", { side: "sente" });
        }
    }, [
        enabled,
        senteNnueSelection,
        goteNnueSelection,
        analysisNnueSelection,
        setSenteNnueSelection,
        setGoteNnueSelection,
        setAnalysisNnueSelection,
        nnueList,
        isNnueListLoading,
        presets,
        isPresetsLoading,
        hasLoadedPresets,
        hasStoredSenteSelection,
        hasStoredGoteSelection,
        hasStoredAnalysisSelection,
        defaultNnueSelection,
        manifestUrl,
        restartEngineForNnue,
    ]);
}
