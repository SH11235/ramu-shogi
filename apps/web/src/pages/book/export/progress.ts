import type { ExportProgress } from "@shogi/book-client";

export const EXPORT_STAGES = ["merge", "solve", "save"] as const;

/** 段の終わりの割合。段ごとの時間を測って割り振った。 */
const STAGE_ENDS = {
    partial: { merge: 4, solve: 8, save: 100 },
    full: { merge: 70, solve: 80, save: 100 },
} as const;

/** 書き出しの全体の割合。影響する所だけを解き始めてから全体に切り替わっても、前へ戻さない。 */
export function exportPercent(
    { phase, method, done, total }: ExportProgress,
    before: number,
): number {
    const ends = STAGE_ENDS[method];
    const start = Math.max(0, ...Object.values(ends).filter((end) => end < ends[phase]));
    const inStage = total > 0 ? Math.min(1, done / total) : 0;
    // 100% は、書き終えて結果が届いてから。
    return Math.max(before, Math.min(99, Math.floor(start + (ends[phase] - start) * inStage)));
}
