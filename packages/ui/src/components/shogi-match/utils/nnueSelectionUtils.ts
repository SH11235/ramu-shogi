/**
 * NNUE選択関連のユーティリティ関数
 *
 * KifuPanel, MoveDetailWindow などで重複していた
 * NNUE選択肢の構築・変換ロジックを共通化
 */

import type { NnueMeta, NnueSelection, PresetConfig } from "@shogi/app-core";
import { findNnueMetaProblem, latestPresetMeta } from "@shogi/app-core";
import { t } from "@shogi/i18n";

/**
 * select要素のvalue値のプレフィックス
 */
export const NNUE_VALUE_PREFIX = {
    MATERIAL: "material",
    PRESET: "preset:",
    CUSTOM: "custom:",
} as const;

/**
 * NNUE選択肢の型
 */
interface NnueOption {
    type: "preset" | "custom";
    key: string;
    label: string;
}

/**
 * プリセット＋カスタムNNUEから選択肢リストを構築
 */
export function buildNnueOptions(params: {
    presets: PresetConfig[] | undefined;
    nnueList: NnueMeta[] | undefined;
    /** nnueList 読み込み中フラグ（読み込み中は (要DL) を付けない） */
    isNnueListLoading?: boolean;
}): NnueOption[] {
    const { presets, nnueList, isNnueListLoading = false } = params;
    const options: NnueOption[] = [];

    // プリセット一覧
    for (const preset of presets ?? []) {
        // nnueList 読み込み中の場合は (要DL) を付けない
        const isDownloaded =
            isNnueListLoading ||
            nnueList?.some((n) => n.source === "preset" && n.presetKey === preset.presetKey) ===
                true;
        options.push({
            type: "preset",
            key: preset.presetKey,
            label: isDownloaded
                ? preset.displayName
                : t("match.nnueSelection.downloadRequiredLabel", { model: preset.displayName }),
        });
    }

    // カスタムNNUE（プリセット以外）
    for (const nnue of nnueList ?? []) {
        if (nnue.source !== "preset") {
            options.push({
                type: "custom",
                key: nnue.id,
                label: nnue.displayName,
            });
        }
    }

    return options;
}

/**
 * NnueSelection → select要素のvalue文字列に変換
 *
 * @example
 * toNnueSelectionValue({ presetKey: "ramu", nnueId: null }) // "preset:ramu"
 * toNnueSelectionValue({ presetKey: null, nnueId: "abc123" }) // "custom:abc123"
 * toNnueSelectionValue({ presetKey: null, nnueId: null }) // "material"
 * toNnueSelectionValue(undefined) // "material"
 */
export function toNnueSelectionValue(selection: NnueSelection | undefined): string {
    if (!selection) return NNUE_VALUE_PREFIX.MATERIAL;
    if (selection.presetKey) return `${NNUE_VALUE_PREFIX.PRESET}${selection.presetKey}`;
    if (selection.nnueId) return `${NNUE_VALUE_PREFIX.CUSTOM}${selection.nnueId}`;
    return NNUE_VALUE_PREFIX.MATERIAL;
}

/**
 * select要素のvalue文字列 → NnueSelectionに変換
 *
 * @example
 * parseNnueSelectionValue("preset:ramu") // { presetKey: "ramu", nnueId: null }
 * parseNnueSelectionValue("custom:abc123") // { presetKey: null, nnueId: "abc123" }
 * parseNnueSelectionValue("material") // { presetKey: null, nnueId: null }
 */
export function parseNnueSelectionValue(value: string): NnueSelection {
    if (value.startsWith(NNUE_VALUE_PREFIX.PRESET)) {
        return {
            presetKey: value.slice(NNUE_VALUE_PREFIX.PRESET.length),
            nnueId: null,
        };
    }
    if (value.startsWith(NNUE_VALUE_PREFIX.CUSTOM)) {
        return {
            presetKey: null,
            nnueId: value.slice(NNUE_VALUE_PREFIX.CUSTOM.length),
        };
    }
    // "material" またはその他の値
    return {
        presetKey: null,
        nnueId: null,
    };
}

/**
 * NnueOption → option要素のvalue文字列に変換
 */
export function toOptionValue(option: NnueOption): string {
    return `${option.type}:${option.key}`;
}

/**
 * 選んでいる AI が選択肢に無い（配布一覧を取得できなかった・まだ・消した）ときに、選択欄へ残す項目。
 * 残さないと選択欄が別の項目（先頭の「人間」や空欄）を表示し、実際の設定（AI が指す）と食い違う。
 * 値は対局設定の選択欄の形式（`preset:{key}` / `nnue:{id}`）。一覧にあるときは null。
 */
export function missingNnueSelectionOption(
    selection: NnueSelection,
    {
        presetKeys,
        nnueList,
        isPresetsLoading,
    }: { presetKeys: readonly string[]; nnueList: readonly NnueMeta[]; isPresetsLoading: boolean },
): { value: string; label: string } | null {
    if (selection.presetKey) {
        const key = selection.presetKey;
        if (presetKeys.includes(key)) return null;
        const saved = nnueList.find((nnue) => nnue.source === "preset" && nnue.presetKey === key);
        return {
            value: `preset:${key}`,
            label:
                saved?.displayName ??
                (isPresetsLoading
                    ? t("common.loadingEllipsisMessage")
                    : t("match.nnueSelection.manifestError")),
        };
    }
    if (
        selection.nnueId &&
        !nnueList.some((nnue) => nnue.source !== "preset" && nnue.id === selection.nnueId)
    ) {
        return { value: `nnue:${selection.nnueId}`, label: t("common.loadingEllipsisMessage") };
    }
    return null;
}

/** 選んだ AI がこの端末にあり、そのままエンジンに渡せるか（駒得はいつでも使える）。 */
export function isNnueSelectionUsable(selection: NnueSelection, nnueList: NnueMeta[]): boolean {
    if (selection.presetKey) {
        const meta = latestPresetMeta(nnueList, selection.presetKey);
        return meta !== null && findNnueMetaProblem(meta) === null;
    }
    if (selection.nnueId) {
        const meta = nnueList.find((item) => item.id === selection.nnueId);
        return meta !== undefined && findNnueMetaProblem(meta) === null;
    }
    return true;
}

/**
 * 自動で選ぶときの AI。選ばれている AI（配布 AI・追加した AI）がこの端末で使えず、ほかに使える AI が
 * あれば、そちらを使う（ダウンロードの要る AI や、FV_SCALE が未設定の AI で始まらないように）。
 * 配布 AI を `presetKeys` の順に探し、無ければ追加した AI の先頭。使える AI が無ければそのまま。
 */
export function preferLocalNnueSelection(
    selection: NnueSelection,
    { nnueList, presetKeys }: { nnueList: NnueMeta[]; presetKeys: readonly string[] },
): NnueSelection {
    if (isNnueSelectionUsable(selection, nnueList)) return selection;
    const localPresetKey = presetKeys.find((presetKey) =>
        isNnueSelectionUsable({ presetKey, nnueId: null }, nnueList),
    );
    if (localPresetKey) return { presetKey: localPresetKey, nnueId: null };
    const added = nnueList.find(
        (meta) => meta.source !== "preset" && findNnueMetaProblem(meta) === null,
    );
    return added ? { presetKey: null, nnueId: added.id } : selection;
}

/** 同じ AI を指しているか */
export function isSameNnueSelection(a: NnueSelection, b: NnueSelection): boolean {
    return a.presetKey === b.presetKey && (a.presetKey !== null || a.nnueId === b.nnueId);
}
