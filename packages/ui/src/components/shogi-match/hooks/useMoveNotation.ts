import { getLocale } from "@shogi/i18n";
import {
    type MoveNotationPreference,
    normalizeMoveNotation,
    resolveMoveNotation,
} from "../moveDisplayNotation";
import { parseDisplaySettingsRecord } from "./displaySettingsRecord";
import { DISPLAY_SETTINGS_STORAGE_KEY } from "./useBoardPattern";
import { dispatchLocalStorageSyncEvent, useStoredString } from "./useLocalStorage";

function saveMoveNotation(value: MoveNotationPreference): void {
    try {
        const key = DISPLAY_SETTINGS_STORAGE_KEY;
        const settings = parseDisplaySettingsRecord(localStorage.getItem(key));
        localStorage.setItem(key, JSON.stringify({ ...settings, moveNotation: value }));
        dispatchLocalStorageSyncEvent(key, "user");
    } catch (error) {
        console.warn("Failed to save the move notation:", error);
    }
}

export function useMoveNotationPreference() {
    const stored = useStoredString(DISPLAY_SETTINGS_STORAGE_KEY);
    const preference = normalizeMoveNotation(parseDisplaySettingsRecord(stored).moveNotation);
    return [preference, saveMoveNotation] as const;
}

export function useMoveDisplayNotation() {
    const [preference] = useMoveNotationPreference();
    return resolveMoveNotation(preference, getLocale());
}
