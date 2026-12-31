import { formatDateTime } from "@shogi/i18n";

/** 一覧の行に出す日時（日本語なら「2026/12/31 13:41」）。どの一覧でも同じ書き方にする。日時でなければ undefined。 */
export function formatListDateTime(value: number | Date | undefined): string | undefined {
    if (value === undefined) return undefined;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return undefined;
    return formatDateTime(date, { dateStyle: "short", timeStyle: "short" });
}

/** 日だけ。`day` は日付の欄の値（YYYY-MM-DD）。 */
export function formatListDay(day: string): string {
    const date = new Date(`${day}T00:00:00`);
    return Number.isNaN(date.getTime()) ? day : formatDateTime(date, { dateStyle: "short" });
}
