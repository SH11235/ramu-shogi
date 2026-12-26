import { t } from "@shogi/i18n";

const MINUTE = 60;
const HOUR = 60 * MINUTE;

/** 見込みの時間。当てにできる桁だけを、短く言い過ぎないように切り上げて出す。 */
export function estimatedTime(seconds: number | null): string {
    if (seconds === null) return t("bookPage.export.time.unknown");
    const tens = Math.max(10, Math.ceil(seconds / 10) * 10);
    if (tens < MINUTE) return t("bookPage.export.time.seconds", { n: tens });
    const minutes = Math.ceil(seconds / MINUTE);
    if (minutes < 60) return t("bookPage.export.time.minutes", { n: minutes });
    return t("bookPage.export.time.hours", { n: Math.ceil((seconds / HOUR) * 2) / 2 });
}

export function elapsedTime(seconds: number): string {
    const total = Math.max(1, Math.round(seconds));
    const s = total % MINUTE;
    const m = Math.floor(total / MINUTE) % 60;
    const h = Math.floor(total / HOUR);
    if (h > 0) return t("bookPage.export.elapsed.hours", { h, m });
    if (m > 0) return t("bookPage.export.elapsed.minutes", { m, s });
    return t("bookPage.export.elapsed.seconds", { s });
}
