import { formatDateTime, formatNumber, type SimpleMessageId, t } from "@shogi/i18n";
import type { JobProgress } from "./types";

export function formatCount(value: number): string {
    return formatNumber(value);
}

const BYTE_UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/** 10 進の単位で 3 桁ほどに丸める (48.2 GB)。 */
export function formatBytes(bytes: number): string {
    let value = bytes;
    let unit = 0;
    while (value >= 1000 && unit < BYTE_UNITS.length - 1) {
        value /= 1000;
        unit += 1;
    }
    const digits = unit === 0 || value >= 100 ? 0 : 1;
    return `${formatNumber(value, { minimumFractionDigits: digits, maximumFractionDigits: digits })} ${BYTE_UNITS[unit]}`;
}

export function formatDuration(totalSeconds: number): string {
    const seconds = Math.max(0, Math.round(totalSeconds));
    if (seconds < 60) return t("desktop.toolsFormat.secondsValue", { seconds });
    const minutes = Math.round(seconds / 60);
    if (minutes < 60) return t("desktop.toolsFormat.minutesValue", { minutes });
    const hours = Math.floor(minutes / 60);
    if (hours < 24) {
        return t("desktop.toolsFormat.hoursMinutesValue", { hours, minutes: minutes % 60 });
    }
    return t("desktop.toolsFormat.daysHoursValue", {
        days: Math.floor(hours / 24),
        hours: hours % 24,
    });
}

export function formatEta(etaSeconds: number): string {
    return t("desktop.toolsFormat.approxValue", { value: formatDuration(etaSeconds) });
}

const PROGRESS_UNITS: Record<string, SimpleMessageId> = {
    games: "desktop.toolsFormat.gamesUnit",
    records: "desktop.toolsFormat.recordsUnit",
    positions: "desktop.toolsFormat.recordsUnit",
    files: "desktop.toolsFormat.filesUnit",
    chunks: "desktop.toolsFormat.chunksUnit",
};

/** 進みの単位の言葉。知らない単位は、受け取った文字のまま出す。 */
export function progressUnitLabel(unit: string): string {
    const id = PROGRESS_UNITS[unit];
    return id ? t(id) : unit;
}

export function formatProgressFigure(progress: JobProgress): string {
    const completed = formatCount(progress.completed);
    if (progress.total === null) return completed;
    return t("desktop.toolsFormat.progressOfTotalValue", {
        completed,
        total: formatCount(progress.total),
    });
}

export function progressPercent(progress: JobProgress | null): number | null {
    if (!progress || progress.total === null || progress.total <= 0) return null;
    return Math.min(100, Math.max(0, (progress.completed / progress.total) * 100));
}

/** 速さは、数字が 1 以上で読める単位 (秒・分・時) に直す。 */
export function formatRate(ratePerSecond: number, unit: string): string {
    const unitLabel = progressUnitLabel(unit);
    const figure = (value: number) =>
        formatNumber(value, { maximumFractionDigits: value >= 100 ? 0 : 1 });
    if (ratePerSecond >= 1) {
        return t("desktop.toolsFormat.ratePerSecondValue", {
            value: figure(ratePerSecond),
            unit: unitLabel,
        });
    }
    if (ratePerSecond * 60 >= 1) {
        return t("desktop.toolsFormat.ratePerMinuteValue", {
            value: figure(ratePerSecond * 60),
            unit: unitLabel,
        });
    }
    return t("desktop.toolsFormat.ratePerHourValue", {
        value: figure(ratePerSecond * 3600),
        unit: unitLabel,
    });
}

const dayStart = (date: Date): number =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** 一覧の行の右端に出す時刻。今日と昨日は時刻まで、それより前は日付だけ。 */
export function formatListTime(iso: string, now: Date): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    const days = Math.round((dayStart(now) - dayStart(date)) / 86_400_000);
    const time = formatDateTime(date, { hour: "2-digit", minute: "2-digit", hour12: false });
    if (days === 0) return t("desktop.toolsFormat.todayValue", { time });
    if (days === 1) return t("desktop.toolsFormat.yesterdayValue", { time });
    return formatDateTime(date, { month: "long", day: "numeric" });
}

export function formatDateAndTime(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return "";
    return formatDateTime(date, {
        month: "long",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: false,
    });
}

export function secondsBetween(fromIso: string, to: Date | string): number {
    const end = typeof to === "string" ? new Date(to) : to;
    return Math.max(0, (end.getTime() - new Date(fromIso).getTime()) / 1000);
}

/** command の失敗 (`{ code, message, detail }`) の種類。種類の無い失敗は null。 */
export function errorCode(error: unknown): string | null {
    if (typeof error !== "object" || error === null || !("code" in error)) return null;
    return typeof error.code === "string" ? error.code : null;
}

export function errorDetail(error: unknown): string {
    if (error instanceof Error) return error.message;
    return typeof error === "string" ? error : String(error);
}
