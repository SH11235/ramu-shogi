const KIF_LOCAL_DATE =
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ \t]*(?:\([日月火水木金土]\)|（[日月火水木金土]）))?(?:[ \t]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/;
const ISO_INSTANT =
    /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i;

const EPOCH_MILLIS = /^-?\d+(?:\.0+)?$/;

function hasValidCalendarTime(parts: RegExpExecArray | null): boolean {
    if (!parts) return false;
    const [, year, month, day, hour = "0", minute = "0", second = "0"] = parts;
    const calendar = new Date(0);
    calendar.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
    return (
        calendar.getUTCMonth() === Number(month) - 1 &&
        calendar.getUTCDate() === Number(day) &&
        Number(hour) <= 23 &&
        Number(minute) <= 59 &&
        Number(second) <= 59
    );
}

export function parseGameRecordDate(value: string | null | undefined): Date | undefined {
    if (!value || /[\r\n\u2028\u2029]/.test(value)) return undefined;
    // 古い対局では数値のミリ秒が SQLite の TEXT 列に小数点付きで保存されている。
    const millis = EPOCH_MILLIS.test(value);
    if (!millis && !hasValidCalendarTime(ISO_INSTANT.exec(value) ?? KIF_LOCAL_DATE.exec(value))) {
        return undefined;
    }
    const date = millis ? new Date(Number(value)) : new Date(value);
    return Number.isFinite(date.getTime()) ? date : undefined;
}

export function kifDateHeader(value: Date | string | undefined): string | undefined {
    if (!value) return undefined;
    if (value instanceof Date) {
        return Number.isFinite(value.getTime()) ? formatDateTime(value) : undefined;
    }
    if (/[\r\n\u2028\u2029]/.test(value)) return undefined;
    const local = KIF_LOCAL_DATE.exec(value);
    // KIF の日付だけ・分までの値には、元にない精度を足さない。
    if (local) return hasValidCalendarTime(local) ? value : undefined;
    const date = parseGameRecordDate(value);
    return date && formatDateTime(date);
}

export function csaDateHeader(value: string | undefined): string | undefined {
    const header = kifDateHeader(value);
    const parts = header && KIF_LOCAL_DATE.exec(header);
    if (!parts) return undefined;
    const [, year, month, day, hour, minute, second] = parts;
    const date = [year, month.padStart(2, "0"), day.padStart(2, "0")].join("/");
    // CSA V2.2 の時刻は秒まで必要。精度が分までの棋譜は日付だけを渡す。
    return second ? `${date} ${hour.padStart(2, "0")}:${minute}:${second}` : date;
}

/**
 * 日時をKIF形式でフォーマット
 */
function formatDateTime(date: Date): string {
    const y = date.getFullYear();
    const m = (date.getMonth() + 1).toString().padStart(2, "0");
    const d = date.getDate().toString().padStart(2, "0");
    const h = date.getHours().toString().padStart(2, "0");
    const min = date.getMinutes().toString().padStart(2, "0");
    const s = date.getSeconds().toString().padStart(2, "0");
    return `${y}/${m}/${d} ${h}:${min}:${s}`;
}
