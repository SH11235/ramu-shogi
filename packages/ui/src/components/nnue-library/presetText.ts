import type { PresetConfig } from "@shogi/app-core";
import { getLocale } from "@shogi/i18n";

/** 配布 AI の用途の案内と説明を、表示言語の訳 (manifest の `localized`) で引く。無ければ日本語 */
export function presetText(config: PresetConfig): { usageLabel?: string; description: string } {
    const localized = config.localized?.[getLocale()];
    return {
        usageLabel: localized?.usageLabel ?? config.usageLabel,
        description: localized?.description ?? config.description,
    };
}
