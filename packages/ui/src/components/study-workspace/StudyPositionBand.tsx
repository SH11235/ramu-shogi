import type { Player, StudyScore } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { useId } from "react";
import { RamRunningIcon } from "../ram-running-icon";
import { StudyArrowSwatch, StudyNextMoveLabel } from "./StudyArrowSwatch";
import { PlayIcon } from "./StudyIcons";
import { StudyReadModeGroup } from "./StudyReadModeGroup";
import { formatStudyScore, fullWidthCount, isStudySolved, studyScoreSide } from "./studyView";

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

/**
 * 「7五銀左上不成」や「S84-75=」を、駒名を省いた「7五(84)不成」「84-75=」にする。移動元と移動先が残るので、
 * どの駒の手かは 1 つに決まる。
 */
const squaresOnly = (notation: string, origin: string | undefined): string =>
    origin
        ? `${notation.slice(0, 2)}${origin}${/不?成$/.exec(notation)?.[0] ?? ""}`
        : notation.replace(/^\s*\+?[A-Z]/, "");

const hasValue = (line: StudyBandLine | null): line is StudyBandLine =>
    line !== null && (line.score !== null || line.bestMove !== null);

/** 帯の手の欄がこの幅（px）に満たないとき、要素を隠すクラスと、代わりの見本を出すクラス。 */
const NARROW_STEPS = [
    { below: 72, hide: "@max-[4.5rem]/move:sr-only", show: "@max-[4.5rem]/move:inline-flex" },
    { below: 80, hide: "@max-[5rem]/move:sr-only", show: "@max-[5rem]/move:inline-flex" },
    { below: 88, hide: "@max-[5.5rem]/move:sr-only", show: "@max-[5.5rem]/move:inline-flex" },
    { below: 96, hide: "@max-[6rem]/move:sr-only", show: "@max-[6rem]/move:inline-flex" },
    { below: 104, hide: "@max-[6.5rem]/move:sr-only", show: "@max-[6.5rem]/move:inline-flex" },
    { below: 112, hide: "@max-[7rem]/move:sr-only", show: "@max-[7rem]/move:inline-flex" },
    { below: 128, hide: "@max-[8rem]/move:sr-only", show: "@max-[8rem]/move:inline-flex" },
    { below: 144, hide: "@max-[9rem]/move:sr-only", show: "@max-[9rem]/move:inline-flex" },
    { below: 176, hide: "@max-[11rem]/move:sr-only", show: "@max-[11rem]/move:inline-flex" },
] as const;

const narrowerThan = (px: number): (typeof NARROW_STEPS)[number] =>
    NARROW_STEPS.find(({ below }) => below >= px) ?? NARROW_STEPS[NARROW_STEPS.length - 1];

/** 候補手の優先順位は呼び出し元が決める。帯だけで、採用前の今回の読みも見せる。 */
export function StudyPositionBand({
    live,
    secondaryLive,
    record,
    reading,
    notice = null,
    noticeShort,
    awaitingFirstReading = false,
    mate = null,
    readMode,
    onPlayRecord,
    played,
    arrowSide = null,
    compact = false,
}: {
    live: StudyBandLine | null;
    secondaryLive: StudyBandLine | null;
    record: StudyBandLine | null;
    reading: boolean;
    notice?: string | null;
    noticeShort?: string;
    awaitingFirstReading?: boolean;
    /** 「詰み」で読んでいる間の、この局面の答え。最善手の記録の代わりに出す。 */
    mate?: { text: string; running: boolean } | null;
    readMode?: Omit<ComponentProps<typeof StudyReadModeGroup>, "describedBy"> & {
        status: string | null;
    };
    onPlayRecord?: () => void;
    /** この局面の値の代わりに出す内容（指した手と、盤の矢印の手の比較）。 */
    played?: ReactNode;
    /** 盤に第一候補の矢印を出しているときの、指す側。次の手を指す言葉を同じ色にする。 */
    arrowSide?: Player | null;
    compact?: boolean;
}): ReactElement {
    const statusId = useId();
    const liveSelected = !mate && reading && hasValue(live);
    const recordSelected = !mate && !liveSelected && hasValue(record);
    const primary = liveSelected ? live : recordSelected ? record : null;
    const secondary = reading && recordSelected && hasValue(secondaryLive) ? secondaryLive : null;
    // 使わない段を空けない。帯の高さだけを固定し、本当に二つの値を並べるときだけ等分する。
    const split = secondary !== null;
    const status = mate
        ? mate.text
        : reading
          ? awaitingFirstReading
              ? t("study.positionBand.preparingLabel")
              : t("study.positionBand.readingLabel")
          : notice !== null
            ? (noticeShort ?? notice)
            : null;
    const running = mate ? mate.running : reading;
    const showsRam = running || !!status;
    const showsPlayed = played !== undefined;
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
                modeLocked={readMode.modeLocked}
                mateUnavailableReason={readMode.mateUnavailableReason}
                describedBy={statusId}
                compact={compact}
            />
            <span className="sr-only" id={statusId}>
                {readMode.status}
            </span>
        </div>
    );
    const sourceLabel = liveSelected
        ? t("study.positionBand.liveLabel")
        : recordSelected
          ? t("study.positionBand.recordedLabel")
          : null;
    // 小さな盤には矢印の札が出ない。値の出どころよりも、盤の矢印と同じ次の手であることを言う。今の読みと
    // 並ぶときも、2 段目の「いま」との違いで、こちらが記録だと分かる。
    const firstLabel =
        compact && primary?.bestMove ? t("study.boardArrow.nextShortLabel") : sourceLabel;
    return (
        <div
            className={cn("flex min-w-0 gap-1.5", compact ? "h-11 items-center" : "flex-col")}
            data-study-analysis-band=""
        >
            {!compact && controls}
            <div
                className={cn(
                    "@container flex min-w-0 items-center rounded-md bg-wafuu-washi-warm text-xs",
                    compact ? "h-full flex-1 px-0.5" : "h-[52px] px-1.5 py-0.5",
                )}
            >
                {showsPlayed ? (
                    <output
                        aria-label={t("study.playedVerdict.regionLabel")}
                        aria-live="off"
                        data-study-band-results=""
                        className="block h-full min-w-0 flex-1"
                    >
                        {played}
                    </output>
                ) : (
                    <>
                        {(readMode || showsRam) && (
                            // 読み始めても文字が動かないよう、読んでいない間も場所を取っておく。
                            <span
                                aria-hidden="true"
                                className={cn(
                                    "me-1 flex w-11 shrink-0",
                                    compact ? "@max-[11rem]:w-[22px]" : "@max-[17rem]:w-[22px]",
                                )}
                            >
                                {showsRam && (
                                    <>
                                        <span
                                            className={cn(
                                                "flex",
                                                compact
                                                    ? "@max-[11rem]:hidden"
                                                    : "@max-[17rem]:hidden",
                                            )}
                                        >
                                            <RamRunningIcon running={running} />
                                        </span>
                                        <span
                                            className={cn(
                                                "hidden",
                                                compact ? "@max-[11rem]:flex" : "@max-[17rem]:flex",
                                            )}
                                        >
                                            <RamRunningIcon dotSize={1} running={running} />
                                        </span>
                                    </>
                                )}
                            </span>
                        )}
                        <output
                            aria-label={t("study.positionBand.bestMoveLabel")}
                            aria-live="off"
                            data-study-band-results=""
                            className={cn(
                                "grid h-full min-w-0 flex-1 gap-x-1",
                                split ? "grid-rows-2" : "grid-rows-1",
                                compact
                                    ? "grid-cols-[minmax(0,1fr)_max-content] gap-x-0.5 @[10rem]:gap-x-1 @[10rem]:pe-0.5"
                                    : "grid-cols-[minmax(0,1fr)_minmax(5ch,max-content)_minmax(3.7rem,max-content)_0.875rem]",
                            )}
                        >
                            <BandRow
                                label={firstLabel}
                                line={primary}
                                compact={compact}
                                single={!split}
                                next={mate === null}
                                arrowSide={arrowSide}
                                status={
                                    status ??
                                    (primary ? null : t("study.positionBand.unanalyzedLabel"))
                                }
                                answered={mate !== null && !mate.running}
                                onPlay={recordSelected ? onPlayRecord : undefined}
                            />
                            {split && (
                                <BandRow
                                    label={t("study.positionBand.liveLabel")}
                                    line={secondary}
                                    status={null}
                                    compact={compact}
                                />
                            )}
                        </output>
                    </>
                )}
                <span className="sr-only" role="status">
                    {running ? "" : (mate?.text ?? notice ?? "")}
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
    next = false,
    arrowSide = null,
    answered = false,
    onPlay,
}: {
    label: string | null;
    line: StudyBandLine | null;
    status: string | null;
    compact?: boolean;
    single?: boolean;
    /** 盤の第一候補と同じ、次の手の行である。 */
    next?: boolean;
    arrowSide?: Player | null;
    /** `status` が、読み終えた答え（詰みの有無）である。 */
    answered?: boolean;
    onPlay?: () => void;
}): ReactElement {
    const grid = cn(
        "col-span-full grid min-h-0 min-w-0 grid-cols-subgrid items-center text-left",
        single && (compact ? "@[10rem]:text-sm" : "text-sm"),
    );
    const move = line?.bestMove;
    // 2 件の段には 1 行だけ使い、長い指し手で隣の結果に重ねない。
    const origin = move?.match(/\(\d\d\)$/)?.[0];
    const shortMove = origin ? move?.slice(0, -origin.length) : move;
    // 狭幅では同じ局面の手番印・出発地点よりも、移動先と「成」「打」までを優先する。
    const side = compact || !single ? shortMove?.match(/^[☗☖]/)?.[0] : null;
    const mate = line?.score?.kind === "mate" ? line.score : null;
    // 「左上不成」などが切れると別の手に見えるので、入らない最長の手に限り、移動先と移動元で示す。
    const notation = side ? shortMove?.slice(1).replace("　", "") : shortMove;
    const longNotation = !!notation && fullWidthCount(notation) > 4;
    const longMove = compact && !!notation && notation.length > 4;
    const fallback = longMove && notation.length > 6 ? squaresOnly(notation, origin) : null;
    // 2 段に並べるときは、どちらが記録でどちらが今の読みかを見分けられるよう、手番の印を先に省く。
    // 詰めても名前と手が入らない幅でだけ、名前を省く。
    const longLabel = !!label && label.length > 2;
    // 名前は 12px、1 段の手は 14px の字で出る。手が切れない幅を長さから決め、手番の印、名前の順に省く。
    const labelledPx =
        fullWidthCount(label ?? "") * 12 + 4 + fullWidthCount(notation?.trim() ?? "") * 14;
    const compactLabel = single
        ? narrowerThan(labelledPx)
        : narrowerThan(longNotation ? 108 : longLabel ? 88 : 72);
    const hideSideBelow = !single
        ? compact
            ? longNotation
                ? "@max-[7.5rem]/move:sr-only"
                : longLabel
                  ? "@max-[7rem]/move:sr-only"
                  : "@max-[5.25rem]/move:sr-only"
            : "@max-[17rem]:sr-only"
        : narrowerThan(labelledPx + 16).hide;
    const depth = isStudySolved(line)
        ? t("study.candidates.solvedLabel")
        : line?.depth != null
          ? t("study.positionBand.depthLabel", { depth: line.depth })
          : null;
    const fields = (
        <>
            <span
                className={cn(
                    "min-w-0",
                    compact ? "@container/move truncate" : "whitespace-normal break-words",
                    !compact && !single && "truncate",
                    (!line || (compact && line.score === null)) &&
                        (compact ? "col-span-2" : "col-span-4"),
                    !line && (answered ? "font-medium text-wafuu-sumi" : "text-wafuu-sumi-light"),
                )}
            >
                {next && move && !compact && (
                    <StudyNextMoveLabel
                        arrowSide={arrowSide}
                        className={
                            single ? "flex text-xs leading-tight" : "pe-1.5 @max-[24rem]:hidden"
                        }
                    />
                )}
                {label && (
                    <span
                        data-study-band-source=""
                        className={cn(
                            "pe-1",
                            next && compact && move && arrowSide
                                ? arrowSide === "sente"
                                    ? "font-medium text-wafuu-shu"
                                    : "font-medium text-wafuu-ai"
                                : "text-wafuu-sumi-light",
                            single && "text-xs",
                            move &&
                                (compact
                                    ? compactLabel.hide
                                    : (single || longNotation) && "@max-[17rem]:sr-only"),
                        )}
                    >
                        {label}
                    </span>
                )}
                {next && (compact || !single) && move && arrowSide && (
                    <span
                        className={cn(
                            "hidden pe-1 align-middle",
                            compact ? compactLabel.show : "@max-[24rem]:inline-flex",
                        )}
                    >
                        <StudyArrowSwatch emphasis="primary" side={arrowSide} />
                    </span>
                )}
                {move && (
                    <span
                        className={cn(
                            "font-medium text-wafuu-sumi",
                            longMove && "@max-[7rem]/move:text-xs",
                            onPlay && "underline decoration-dotted underline-offset-2",
                        )}
                        title={move}
                    >
                        {side && <span className={hideSideBelow}>{side}</span>}
                        {fallback ? (
                            <>
                                <span className="@max-[5.5rem]/move:sr-only">{notation}</span>
                                <span aria-hidden="true" className="@[5.5rem]/move:hidden">
                                    {fallback}
                                </span>
                            </>
                        ) : (
                            notation
                        )}
                        {origin && (
                            <span
                                className={
                                    compact ? "@max-[24rem]:sr-only" : "hidden @[24rem]:inline"
                                }
                            >
                                {origin}
                            </span>
                        )}
                    </span>
                )}
                {status && (!line ? status : <span className="sr-only">{status}</span>)}
            </span>
            {compact && depth !== null && <span className="sr-only">{depth}</span>}
            {line && (!compact || line.score !== null) && (
                <>
                    <span
                        className={cn(
                            "whitespace-nowrap text-right font-mono font-semibold tabular-nums",
                            studyBandScoreColor(line),
                        )}
                    >
                        {mate ? (
                            <>
                                <span
                                    className={
                                        compact ? "@max-[12rem]:sr-only" : "@max-[17rem]:sr-only"
                                    }
                                >
                                    {formatStudyScore(mate)}
                                </span>
                                <span
                                    aria-hidden="true"
                                    className={compact ? "@[12rem]:hidden" : "@[17rem]:hidden"}
                                >
                                    {t("study.positionBand.shortMateScore", {
                                        winner: mate.winner,
                                        plies: String(mate.plies || ""),
                                    })}
                                </span>
                            </>
                        ) : (
                            formatStudyScore(line.score)
                        )}
                    </span>
                    {!compact && (
                        <>
                            <span className="whitespace-nowrap text-right tabular-nums text-wafuu-sumi-light">
                                {depth}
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
            <span className="sr-only">{t("study.positionBand.previewPvLabel")}</span>
        </button>
    ) : (
        <span className={grid} data-study-band-row="">
            {fields}
        </span>
    );
}
