import type { StudyScore } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ComponentProps, ReactElement } from "react";
import { useId } from "react";
import { RamRunningIcon } from "../ram-running-icon";
import { PlayIcon } from "./StudyIcons";
import { StudyReadModeGroup } from "./StudyReadModeGroup";
import { formatStudyScore, studyScoreSide } from "./studyView";

export interface StudyBandLine {
    bestMove: string | null;
    score: StudyScore | null;
    depth: number | null;
}

export function studyBandScoreColor(line?: StudyBandLine | null): string {
    const side = studyScoreSide(line?.score ?? null);
    return side === "sente"
        ? "text-wafuu-shu"
        : side === "gote"
          ? "text-wafuu-ai"
          : "text-wafuu-sumi";
}

const hasValue = (line: StudyBandLine | null): line is StudyBandLine =>
    line !== null && (line.score !== null || line.bestMove !== null);

/** 候補手の優先順位は呼び出し元が決める。帯だけで、採用前の今回の読みも見せる。 */
export function StudyPositionBand({
    live,
    secondaryLive,
    record,
    reading,
    notice = null,
    noticeShort,
    awaitingFirstReading = false,
    mateReading = false,
    mateNotice = null,
    readMode,
    onPlayRecord,
    compact = false,
}: {
    live: StudyBandLine | null;
    secondaryLive: StudyBandLine | null;
    record: StudyBandLine | null;
    reading: boolean;
    notice?: string | null;
    noticeShort?: string;
    awaitingFirstReading?: boolean;
    mateReading?: boolean;
    mateNotice?: string | null;
    readMode?: Omit<ComponentProps<typeof StudyReadModeGroup>, "describedBy"> & {
        status: string | null;
    };
    onPlayRecord?: () => void;
    compact?: boolean;
}): ReactElement {
    const statusId = useId();
    const liveSelected = reading && hasValue(live);
    const recordSelected = !liveSelected && hasValue(record);
    const primary = liveSelected ? live : recordSelected ? record : null;
    const secondary = reading && recordSelected && hasValue(secondaryLive) ? secondaryLive : null;
    // 使わない段を空けない。帯の高さだけを固定し、本当に二つの値を並べるときだけ等分する。
    const split = secondary !== null;
    const status = mateReading
        ? t("study.mate.matePendingLabel", { width: "short", phase: "mate" })
        : reading
          ? awaitingFirstReading
              ? t("study.positionBand.preparingLabel")
              : t("study.positionBand.readingLabel")
          : (mateNotice ?? (notice !== null ? (noticeShort ?? notice) : null));
    const running = reading || mateReading;
    const controls = readMode && (
        <div className="shrink-0" data-study-analysis-controls="">
            <StudyReadModeGroup
                mode={readMode.mode}
                enabled={readMode.enabled}
                onChange={readMode.onChange}
                onToggle={readMode.onToggle}
                onPass={readMode.onPass}
                passActive={readMode.passActive}
                disabled={readMode.disabled}
                describedBy={statusId}
                compact={compact}
            />
            <span className="sr-only" id={statusId}>
                {readMode.status}
            </span>
        </div>
    );
    const firstLabel = liveSelected
        ? t("study.positionBand.liveLabel")
        : recordSelected
          ? t("study.positionBand.recordedLabel")
          : null;
    return (
        <div
            className={cn("flex min-w-0 gap-1.5", compact ? "h-11 items-center" : "flex-col")}
            data-study-analysis-band=""
        >
            {!compact && controls}
            <div
                className={cn(
                    "@container min-w-0 rounded-md bg-wafuu-washi-warm px-1.5 text-xs",
                    compact ? "h-full flex-1" : "h-[52px] py-0.5",
                )}
            >
                <output
                    aria-label={t("study.positionBand.bestMoveLabel")}
                    aria-live="off"
                    data-study-band-results=""
                    className={cn(
                        "grid h-full min-w-0 gap-x-1",
                        split ? "grid-rows-2" : "grid-rows-1",
                        compact
                            ? "grid-cols-[1.375rem_minmax(0,1fr)_max-content]"
                            : "grid-cols-[1.375rem_minmax(0,1fr)_minmax(5ch,max-content)_minmax(3.7rem,max-content)_0.875rem]",
                    )}
                >
                    <BandRow
                        label={firstLabel}
                        line={primary}
                        compact={compact}
                        single={!split}
                        status={
                            status ?? (primary ? null : t("study.positionBand.unanalyzedLabel"))
                        }
                        running={!split && running}
                        settled={!split && !running && !!status}
                        onPlay={recordSelected ? onPlayRecord : undefined}
                    />
                    {split && (
                        <BandRow
                            label={t("study.positionBand.liveLabel")}
                            line={secondary}
                            status={null}
                            compact={compact}
                            running={running}
                        />
                    )}
                </output>
                <span className="sr-only" role="status">
                    {running ? "" : (mateNotice ?? notice ?? "")}
                </span>
            </div>
            {compact && controls}
        </div>
    );
}

function BandRow({
    label,
    line,
    status,
    compact = false,
    single = false,
    running = false,
    settled = false,
    onPlay,
}: {
    label: string | null;
    line: StudyBandLine | null;
    status: string | null;
    compact?: boolean;
    single?: boolean;
    running?: boolean;
    settled?: boolean;
    onPlay?: () => void;
}): ReactElement {
    const grid = cn(
        "col-span-full grid min-h-0 min-w-0 grid-cols-subgrid items-center text-left",
        single && "text-sm",
    );
    const move = line?.bestMove;
    // 2 件の段には 1 行だけ使い、長い指し手で隣の結果に重ねない。
    const origin = move?.match(/\(\d\d\)$/)?.[0];
    const shortMove = origin ? move?.slice(0, -origin.length) : move;
    const fields = (
        <>
            <span className="flex w-[22px] justify-center" aria-hidden="true">
                {(running || settled) && <RamRunningIcon dotSize={1} running={running} />}
                {compact && onPlay && !running && !settled && (
                    <PlayIcon className="size-3.5 text-wafuu-sumi-light" />
                )}
            </span>
            <span
                className={cn(
                    "min-w-0 whitespace-normal break-words",
                    (compact || !single) && "truncate",
                    (!line || (compact && line.score === null)) &&
                        (compact ? "col-span-2" : "col-span-4"),
                    !line && "text-wafuu-sumi-light",
                )}
            >
                {label && (
                    <span className={cn("pe-1 text-wafuu-sumi-light", single && "text-xs")}>
                        {label}
                    </span>
                )}
                {move && (
                    <span
                        className={cn(
                            "font-medium text-wafuu-sumi",
                            compact && line?.score !== null && "hidden @[12rem]:inline",
                            onPlay && "underline decoration-dotted underline-offset-2",
                        )}
                        title={move}
                    >
                        {shortMove}
                        {origin && <span className="hidden @[24rem]:inline">{origin}</span>}
                    </span>
                )}
                {status && (!line ? status : <span className="sr-only">{status}</span>)}
            </span>
            {compact && line?.depth != null && (
                <span className="sr-only">
                    {t("study.positionBand.depthLabel", { depth: line.depth })}
                </span>
            )}
            {line && (!compact || line.score !== null) && (
                <>
                    <span
                        className={cn(
                            "whitespace-nowrap text-right font-mono font-semibold tabular-nums",
                            studyBandScoreColor(line),
                        )}
                    >
                        {formatStudyScore(line.score)}
                    </span>
                    {!compact && (
                        <>
                            <span className="whitespace-nowrap text-right tabular-nums text-wafuu-sumi-light">
                                {line.depth !== null &&
                                    t("study.positionBand.depthLabel", { depth: line.depth })}
                            </span>
                            <span aria-hidden="true">
                                {onPlay && <PlayIcon className="size-3.5 text-wafuu-sumi-light" />}
                            </span>
                        </>
                    )}
                </>
            )}
        </>
    );
    return onPlay ? (
        <button
            type="button"
            className={cn(
                grid,
                "rounded-md hover:bg-wafuu-washi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            )}
            onClick={onPlay}
            data-study-band-row=""
        >
            {fields}
            {compact && move && line?.score !== null && (
                <span className="sr-only @[12rem]:hidden">{move}</span>
            )}
            <span className="sr-only">{t("study.positionBand.previewPvLabel")}</span>
        </button>
    ) : (
        <span className={grid} data-study-band-row="">
            {fields}
        </span>
    );
}
