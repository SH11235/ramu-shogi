import type { TsumeLength } from "./tsumeLengths";
import { parseTsumeProblem, type TsumeProblem } from "./tsumePlay";

/** 最初の問題の日 (この日の番号が 0) */
const FIRST_DAY = Date.UTC(2026, 11, 1);
const DAY_MS = 86_400_000;
/** 1 つのファイルに入れる日数。開いた日の分だけを読み込む */
const DAYS_PER_FILE = 30;

type ProblemFile = readonly (readonly string[])[];

const files = import.meta.glob<ProblemFile>("./problems/*.json", { import: "default" });
const fileCount = Object.keys(files).length;
export const TSUME_DAY_COUNT = fileCount * DAYS_PER_FILE;

/** 端末の暦の日付を、問題の番号 (FIRST_DAY からの日数) にする */
export function tsumeDayOf(date: Date): number {
    const local = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
    return Math.max(0, Math.round((local - FIRST_DAY) / DAY_MS));
}

/** 問題の番号の日付 (端末の暦の 0 時) */
export function tsumeDate(day: number): Date {
    const utc = new Date(FIRST_DAY + day * DAY_MS);
    return new Date(utc.getUTCFullYear(), utc.getUTCMonth(), utc.getUTCDate());
}

/** `day` の問題を手数ごとに読む。用意した日数を過ぎたら最初の日の問題に戻る */
export async function loadTsumeDay(day: number): Promise<Record<TsumeLength, TsumeProblem>> {
    const index = day % TSUME_DAY_COUNT;
    const load = files[`./problems/${Math.floor(index / DAYS_PER_FILE)}.json`];
    const set = (await load())[index % DAYS_PER_FILE];
    return {
        3: parseTsumeProblem(set[0]),
        5: parseTsumeProblem(set[1]),
        7: parseTsumeProblem(set[2]),
    };
}

/** URL に載せる日付 (`2026-12-23`) */
export function tsumeDateKey(day: number): string {
    return new Date(FIRST_DAY + day * DAY_MS).toISOString().slice(0, 10);
}

/** URL の日付を問題の番号にする。`today` より先の日と読めない文字は今日にする */
export function parseTsumeDateKey(key: string | undefined, today: number): number {
    if (!key || !/^\d{4}-\d{2}-\d{2}$/.test(key)) return today;
    const day = (Date.parse(`${key}T00:00:00Z`) - FIRST_DAY) / DAY_MS;
    return Number.isInteger(day) && day >= 0 && day <= today ? day : today;
}
