import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { Button } from "../button";
import { StudyIconButton } from "./StudyIconButton";
import { AddBranchIcon } from "./StudyIcons";
import { studyBandScoreColor } from "./StudyPositionBand";
import type { StudyPvWalk } from "./studyPvWalk";
import { formatStudyScore } from "./studyView";

/** 読み筋の、いまの手・何手目か・評価値。`twoLines` なら、手を 2 段目に置いて狭い幅でも切らさない。 */
export function StudyPvWalkLine({
    walk,
    twoLines = false,
}: {
    walk: StudyPvWalk;
    twoLines?: boolean;
}): ReactElement {
    const label = (
        <span className="shrink-0 text-xs text-wafuu-sumi-light">{t("study.pvWalk.label")}</span>
    );
    const move = (
        <span
            className="min-w-0 truncate text-sm font-medium text-wafuu-sumi"
            title={walk.lastLabel ?? undefined}
        >
            {walk.lastLabel}
        </span>
    );
    const progress = (
        <span className="shrink-0 whitespace-nowrap font-mono text-xs tabular-nums text-wafuu-sumi-light">
            ({walk.index} / {walk.moves.length})
        </span>
    );
    const score = (
        <span
            className={cn(
                "ml-auto shrink-0 whitespace-nowrap font-mono font-semibold tabular-nums",
                twoLines ? "text-xs" : "text-sm",
                studyBandScoreColor({ ...walk, bestMove: null, depth: null }),
            )}
        >
            {formatStudyScore(walk.score)}
        </span>
    );
    if (!twoLines) {
        return (
            <>
                {label}
                {move}
                {progress}
                {score}
            </>
        );
    }
    return (
        <span className="grid min-w-0 flex-1 grid-rows-2 leading-tight">
            <span className="flex min-w-0 items-center gap-1.5">
                {label}
                {progress}
            </span>
            <span className="flex min-w-0 items-center gap-1.5">
                {move}
                {score}
            </span>
        </span>
    );
}

/** 読み筋をたどっている間、帯の上に重ねる欄。帯と同じ場所を埋め、高さは帯が決める。 */
export function StudyPvWalkBand({
    walk,
    returnLabel,
    onReturn,
    onKeep,
    stacked,
}: {
    walk: StudyPvWalk;
    returnLabel: string;
    onReturn: () => void;
    onKeep?: () => void;
    /** 帯が 2 段（操作の段と値の段）のとき。 */
    stacked: boolean;
}): ReactElement {
    const line = (
        <output
            aria-label={t("study.pvWalk.label")}
            // 2 段の帯がある画面では、盤の上の見出しが手を読み上げる。
            aria-live={stacked ? "off" : undefined}
            className={cn(
                "flex min-w-0 items-center gap-1.5 rounded-md bg-wafuu-washi-warm px-2",
                stacked ? "h-[52px]" : "h-full flex-1",
            )}
        >
            <StudyPvWalkLine walk={walk} twoLines={!stacked} />
        </output>
    );
    const returnButton = (
        <Button
            type="button"
            variant="outline"
            data-study-pv-return=""
            onClick={onReturn}
            className={cn("h-11 shrink-0 px-3 text-sm", stacked && "min-w-0 flex-1")}
        >
            {returnLabel}
        </Button>
    );
    return (
        <div
            data-study-pv-walk=""
            className={cn(
                "absolute inset-0 flex min-w-0 gap-1.5",
                stacked ? "flex-col" : "items-center",
            )}
        >
            {stacked ? (
                <>
                    <div className="flex h-11 shrink-0 gap-1.5">
                        {returnButton}
                        {onKeep && (
                            <Button
                                type="button"
                                variant="outline"
                                onClick={onKeep}
                                className="h-11 min-w-0 flex-1 gap-1.5 px-3 text-sm"
                            >
                                <AddBranchIcon />
                                {t("study.pvWalk.keepButton")}
                            </Button>
                        )}
                    </div>
                    {line}
                </>
            ) : (
                <>
                    {line}
                    {onKeep && (
                        <StudyIconButton
                            label={t("study.pvWalk.keepButton")}
                            onClick={onKeep}
                            className="h-11 border-border bg-card"
                        >
                            <AddBranchIcon />
                        </StudyIconButton>
                    )}
                    {returnButton}
                </>
            )}
        </div>
    );
}
