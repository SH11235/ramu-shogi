import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { ListRow, listRowTargetClassName, Progress } from "@shogi/ui";
import type { ReactElement } from "react";
import { formatListTime, progressPercent } from "./format";
import { JobStateLabel } from "./JobStateLabel";
import { isActiveKind, jobKind } from "./jobState";
import { jobMetaParts } from "./jobText";
import type { JobSummary } from "./types";

interface JobRowProps {
    job: JobSummary;
    now: Date;
    /** まだ見ていない終了の印 (金の点) を付ける。 */
    unseen?: boolean;
    /** 行を押したときの動き。渡さなければ、押せない行 (閉じるときの確認の一覧) になる。 */
    onOpen?: () => void;
}

/** ジョブの 1 行。状態 → 題 → 補足 (目的の名前・進み・残り)、右に細い棒と開始の時刻。 */
export function JobRow({ job, now, unseen = false, onOpen }: JobRowProps): ReactElement {
    const kind = jobKind(job);
    const percent = isActiveKind(kind) ? progressPercent(job.progress) : null;
    const compact = onOpen === undefined;
    const content = (
        <>
            <JobStateLabel kind={kind} className={cn("shrink-0", compact ? "w-24" : "w-28")} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="flex min-w-0 items-center gap-2">
                    {unseen && (
                        <span
                            role="img"
                            aria-label={t("desktop.toolsHome.unseenLabel")}
                            className="h-2 w-2 shrink-0 rounded-full bg-wafuu-kin shadow-indicator"
                        />
                    )}
                    <span
                        className={cn(
                            "truncate font-medium text-wafuu-sumi",
                            compact ? "text-sm" : "text-base",
                        )}
                    >
                        {job.title}
                    </span>
                </span>
                <span className="truncate text-xs text-wafuu-sumi-light *:mr-3 *:last:mr-0">
                    {jobMetaParts(job, kind).map((part) => (
                        <span key={part}>{part}</span>
                    ))}
                </span>
            </span>
            {!compact && percent !== null && (
                <Progress
                    value={percent}
                    className="hidden w-24 shrink-0 bg-wafuu-washi-warm sm:block"
                    indicatorClassName="bg-wafuu-sumi"
                />
            )}
            {!compact && (
                <span className="hidden w-24 shrink-0 whitespace-nowrap text-right text-xs tabular-nums text-wafuu-sumi-light sm:inline">
                    {formatListTime(job.started_at ?? job.created_at, now)}
                </span>
            )}
        </>
    );
    return (
        <ListRow className={compact ? "min-h-13" : undefined}>
            {onOpen ? (
                <button type="button" className={listRowTargetClassName} onClick={onOpen}>
                    {content}
                </button>
            ) : (
                <div className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2">{content}</div>
            )}
        </ListRow>
    );
}
