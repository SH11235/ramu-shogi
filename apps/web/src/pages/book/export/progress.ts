import type { ExportProgress } from "@shogi/book-client";

export const EXPORT_STAGES = ["merge", "solve", "save"] as const;

/**
 * 書き出しの全体の割合。段ごとの時間の割り振りは分からないので等分し、
 * 影響する所だけを解き始めてから全体に切り替わっても、前へ戻さない。
 */
export function exportPercent({ phase, done, total }: ExportProgress, before: number): number {
    const inStage = total > 0 ? Math.min(1, done / total) : 0;
    const whole = (EXPORT_STAGES.indexOf(phase) + inStage) / EXPORT_STAGES.length;
    // 100% は、書き終えて結果が届いてから。
    return Math.max(before, Math.min(99, Math.floor(100 * whole)));
}
