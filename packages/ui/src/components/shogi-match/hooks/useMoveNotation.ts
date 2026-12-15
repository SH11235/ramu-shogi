import { getLocale } from "@shogi/i18n";
import {
    type MoveNotationPreference,
    normalizeMoveNotation,
    resolveMoveNotation,
} from "../moveDisplayNotation";
import { DISPLAY_SETTINGS_STORAGE_KEY } from "./useBoardPattern";
import { dispatchLocalStorageSyncEvent, useStoredString } from "./useLocalStorage";

function readDisplaySettings(raw: string | null): Record<string, unknown> {
    try {
        const parsed: unknown = JSON.parse(raw ?? "null");
        if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
            return parsed as Record<string, unknown>;
        }
    } catch {
        // 読めない旧データは、表示を既定値にして回復できるようにする。
    }
    return {};
}

function saveMoveNotation(value: MoveNotationPreference): void {
    try {
        const key = DISPLAY_SETTINGS_STORAGE_KEY;
        const settings = readDisplaySettings(localStorage.getItem(key));
        localStorage.setItem(key, JSON.stringify({ ...settings, moveNotation: value }));
        dispatchLocalStorageSyncEvent(key, "user");
    } catch (error) {
        console.warn("Failed to save the move notation:", error);
    }
}

export function useMoveNotationPreference() {
    const stored = useStoredString(DISPLAY_SETTINGS_STORAGE_KEY);
    const preference = normalizeMoveNotation(readDisplaySettings(stored).moveNotation);
    return [preference, saveMoveNotation] as const;
}

export function useMoveDisplayNotation() {
    const [preference] = useMoveNotationPreference();
    return resolveMoveNotation(preference, getLocale());
}
