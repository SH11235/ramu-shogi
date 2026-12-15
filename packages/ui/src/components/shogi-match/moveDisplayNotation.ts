import type { Locale } from "@shogi/i18n";

export type MoveDisplayNotation = "japanese" | "western";
export type MoveNotationPreference = "auto" | MoveDisplayNotation;

export function normalizeMoveNotation(value: unknown): MoveNotationPreference {
    return value === "japanese" || value === "western" ? value : "auto";
}

export function resolveMoveNotation(
    preference: MoveNotationPreference,
    locale: Locale,
): MoveDisplayNotation {
    return preference === "auto" ? (locale === "en" ? "western" : "japanese") : preference;
}
