export function asDisplaySettingsRecord(value: unknown): Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value)
        ? (value as Record<string, unknown>)
        : {};
}

/** 保存値が無いか JSON として読めないときだけ、呼び出し元が持つ値に戻す。 */
export function parseDisplaySettingsRecord(
    raw: string | null,
    fallback?: unknown,
): Record<string, unknown> {
    if (raw === null) return asDisplaySettingsRecord(fallback);
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return asDisplaySettingsRecord(fallback);
    }
    // JSON として読めた場合、null や配列などは設定が空のものとして扱う。
    return asDisplaySettingsRecord(parsed);
}
