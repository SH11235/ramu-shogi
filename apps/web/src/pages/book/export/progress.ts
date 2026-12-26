import type { ExportProgress } from "@shogi/book-client";

export const EXPORT_STAGES = ["merge", "solve", "save"] as const;
export type ExportStage = (typeof EXPORT_STAGES)[number];

/** 画面に出す段。定跡を読むのとつなぐのは、どちらも足した手との合流。 */
export const stageOf = (phase: ExportProgress["phase"]): ExportStage =>
    phase === "read" || phase === "link" ? "merge" : phase;

/** 終わりの割合。それぞれの時間を測って割り振った。 */
const PHASE_ENDS = {
    partial: { read: 2, link: 4, solve: 8, save: 100 },
    full: { read: 13, link: 88, solve: 89, save: 100 },
} as const;

/** 書き出しの全体の割合。影響する所だけを解き始めてから全体に切り替わっても、前へ戻さない。 */
export function exportPercent(
    { phase, method, done, total }: ExportProgress,
    before: number,
): number {
    const ends = PHASE_ENDS[method];
    const start = Math.max(0, ...Object.values(ends).filter((end) => end < ends[phase]));
    const inPhase = total > 0 ? Math.min(1, done / total) : 0;
    // 100% は、書き終えて結果が届いてから。
    return Math.max(before, Math.min(99, Math.floor(start + (ends[phase] - start) * inPhase)));
}
