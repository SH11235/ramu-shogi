import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";

/**
 * 一括解析の進捗バナー（件数・プログレスバー・キャンセル）
 */
export function BatchAnalysisProgressBanner({
    currentIndex,
    totalCount,
    inProgress,
    onCancel,
    className,
}: {
    currentIndex: number;
    totalCount: number;
    /** 並列解析中の手番号 */
    inProgress?: number[];
    onCancel?: () => void;
    className?: string;
}): ReactElement {
    return (
        <section
            className={cn("bg-primary/10 border border-primary/30 rounded-lg px-3 py-2", className)}
            aria-label={t("match.batchAnalysis.progressLabel", {
                current: currentIndex,
                total: totalCount,
            })}
        >
            <div className="flex items-center justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-2 text-xs text-primary font-medium">
                    <span className="animate-pulse">●</span>
                    <span>
                        {t("match.batchAnalysis.progressMessage", {
                            current: currentIndex,
                            total: totalCount,
                            parallel: (inProgress?.length ?? 0) > 1 ? (inProgress?.length ?? 0) : 0,
                        })}
                    </span>
                </div>
                {onCancel && (
                    <button
                        type="button"
                        onClick={onCancel}
                        className="px-2 py-0.5 text-xs rounded border cursor-pointer transition-colors bg-background text-wafuu-sumi border-border hover:bg-muted"
                    >
                        {t("common.dismissButton")}
                    </button>
                )}
            </div>
            {/* プログレスバー */}
            <div
                className="h-1.5 bg-primary/20 rounded-full overflow-hidden"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={totalCount}
                aria-valuenow={currentIndex}
            >
                <div
                    className="h-full bg-primary transition-all duration-300 ease-out"
                    style={{
                        width: `${(currentIndex / totalCount) * 100}%`,
                    }}
                />
            </div>
        </section>
    );
}
