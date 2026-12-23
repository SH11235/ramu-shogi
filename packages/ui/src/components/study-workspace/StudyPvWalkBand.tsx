import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { Button } from "../button";
import { StudyIconButton } from "./StudyIconButton";
import { AddBranchIcon, PauseIcon, PlayIcon } from "./StudyIcons";
import { studyBandScoreColor } from "./StudyPositionBand";
import type { StudyPvWalk } from "./studyPvWalk";
import { formatStudyScore } from "./studyView";

/** 読み筋の、いまの手・何手目か・評価値。狭い欄でも手を切らさないよう、手を 2 段目に置く。 */
export function StudyPvWalkLine({ walk }: { walk: StudyPvWalk }): ReactElement {
    return (
        <span className="grid min-w-0 flex-1 grid-rows-2 leading-tight">
            <span className="flex min-w-0 items-center gap-1.5">
                <span className="shrink-0 text-xs text-wafuu-sumi-light">
                    {t("study.pvWalk.label")}
                </span>
                <span className="shrink-0 whitespace-nowrap font-mono text-xs tabular-nums text-wafuu-sumi-light">
                    ({walk.index} / {walk.moves.length})
                </span>
            </span>
            <span className="flex min-w-0 items-center gap-1.5">
                <span
                    className="min-w-0 truncate text-sm font-medium text-wafuu-sumi"
                    title={walk.lastLabel ?? undefined}
                >
                    {walk.lastLabel}
                </span>
                <span
                    className={cn(
                        "ml-auto shrink-0 whitespace-nowrap font-mono text-xs font-semibold tabular-nums",
                        studyBandScoreColor({ ...walk, bestMove: null, depth: null }),
                    )}
                >
                    {formatStudyScore(walk.score)}
                </span>
            </span>
        </span>
    );
}

/** 読み筋の再生と一時停止を切り替えるボタン。 */
export function StudyPvPlayButton({
    walk,
    onToggle,
    className,
}: {
    walk: StudyPvWalk;
    onToggle: () => void;
    className?: string;
}): ReactElement {
    return (
        <StudyIconButton
            data-study-pv-play=""
            label={t(walk.playing ? "study.pvWalk.pauseButton" : "study.pvWalk.playButton")}
            onClick={onToggle}
            className={cn("border-border bg-card", className)}
        >
            {walk.playing ? <PauseIcon /> : <PlayIcon />}
        </StudyIconButton>
    );
}

/** 読み筋をたどっている間、帯の上に重ねる欄。帯と同じ場所を埋め、高さは帯が決める。 */
export function StudyPvWalkBand({
    walk,
    returnLabel,
    onReturn,
    onTogglePlay,
    onKeep,
    stacked,
}: {
    walk: StudyPvWalk;
    returnLabel: string;
    onReturn: () => void;
    onTogglePlay: () => void;
    onKeep?: () => void;
    /** 帯が 2 段（操作の段と値の段）のとき。 */
    stacked: boolean;
}): ReactElement {
    const line = (
        <output
            aria-label={t("study.pvWalk.label")}
            // 2 段の帯がある画面では、盤の上の見出しが手を読み上げる。再生中は、手を次々に読み上げない。
            aria-live={stacked || walk.playing ? "off" : undefined}
            className={cn(
                "flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-md bg-wafuu-washi-warm px-2",
            )}
        >
            <StudyPvWalkLine walk={walk} />
        </output>
    );
    const returnButton = (
        <Button
            type="button"
            variant="outline"
            data-study-pv-return=""
            aria-label={returnLabel}
            onClick={onReturn}
            className={cn("h-11 shrink-0 text-sm", stacked ? "px-2" : "px-3")}
        >
            {stacked ? (
                returnLabel
            ) : (
                <>
                    <span className="@max-[24rem]:hidden">{returnLabel}</span>
                    <span className="@min-[24rem]:hidden">
                        {t("study.pvWalk.returnShortButton")}
                    </span>
                </>
            )}
        </Button>
    );
    const playButton = (
        <StudyPvPlayButton
            walk={walk}
            onToggle={onTogglePlay}
            className={stacked ? "h-full" : "h-11"}
        />
    );
    return (
        <div
            data-study-pv-walk=""
            className={cn(
                "@container absolute inset-0 flex min-w-0 gap-1.5",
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
                    <div className="flex h-[52px] min-w-0 gap-1.5">
                        {playButton}
                        {line}
                    </div>
                </>
            ) : (
                <>
                    {playButton}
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
