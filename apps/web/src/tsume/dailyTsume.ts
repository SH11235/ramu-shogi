import { reloadForStaleDeploy } from "../platform/stale-deploy-reload";
import type { TsumeLength } from "./tsumeLengths";
import { mirrorTsumeProblem, parseTsumeProblem, type TsumeProblem } from "./tsumePlay";

/** 最初の問題の日 (この日の番号が 0) */
const FIRST_DAY = Date.UTC(2026, 11, 1);
const DAY_MS = 86_400_000;
/** 1 つのファイルに入れる日数。開いた日の分だけを読み込む */
const DAYS_PER_FILE = 30;

type ProblemFile = readonly (readonly string[])[];

const files = import.meta.glob<string>("./problems/*.json", {
    query: "?url",
    import: "default",
    eager: true,
});
/** 用意した問題の日数。使い切ったら左右を入れ替えて、もうひと回り出す */
const PROBLEM_DAYS = Object.keys(files).length * DAYS_PER_FILE;
/** 同じ問題に戻るまでの日数 */
export const TSUME_DAY_COUNT = PROBLEM_DAYS * 2;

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

async function loadProblemFile(index: number, signal?: AbortSignal): Promise<ProblemFile> {
    const response = await fetch(files[`./problems/${index}.json`], { signal });
    if (!response.ok) {
        // デプロイで差し替わったファイルは、新しい版を読み直すと取れる
        if (response.status === 404) reloadForStaleDeploy();
        throw new Error(`HTTP ${response.status}`);
    }
    return response.json();
}

/** `day` の問題を手数ごとに読む。画面を離れたら `signal` で止め、移った先を読み直さない */
export async function loadTsumeDay(
    day: number,
    signal?: AbortSignal,
): Promise<Record<TsumeLength, TsumeProblem>> {
    const index = day % PROBLEM_DAYS;
    const mirrored = day % TSUME_DAY_COUNT >= PROBLEM_DAYS;
    const file = await loadProblemFile(Math.floor(index / DAYS_PER_FILE), signal);
    const [three, five, seven] = file[index % DAYS_PER_FILE].map((text) =>
        parseTsumeProblem(mirrored ? mirrorTsumeProblem(text) : text),
    );
    return { 3: three, 5: five, 7: seven };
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
