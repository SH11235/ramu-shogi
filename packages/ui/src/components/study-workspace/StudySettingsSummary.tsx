import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import type { StudyAnalysisSettingsSummary } from "./useStudyAnalysis";

/**
 * 「解析の設定」のボタンに添える要点（例: `RAMU・4 スレッド`）。幅が足りないときは名前の側を省略し、
 * スレッド数は残す（外部エンジンの名前は長いことがある）。
 */
export function StudySettingsSummary({
    summary,
    className,
}: {
    summary: StudyAnalysisSettingsSummary;
    className?: string;
}): ReactElement {
    return (
        <span className={cn("flex min-w-0 items-baseline", className)}>
            <span className="truncate">{summary.aiName}</span>
            <span className="shrink-0 whitespace-nowrap">
                {t("study.settingsSummary.threadsLabel", { count: summary.threads })}
            </span>
        </span>
    );
}
