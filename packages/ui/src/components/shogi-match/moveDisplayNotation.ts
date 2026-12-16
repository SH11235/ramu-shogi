import type { Locale } from "@shogi/i18n";

import type { MoveDisplayNotation } from "../../notation/moveDisplay";

export type { MoveDisplayNotation } from "../../notation/moveDisplay";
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
