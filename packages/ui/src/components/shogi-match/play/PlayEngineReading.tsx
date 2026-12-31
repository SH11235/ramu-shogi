/**
 * 対局画面の AI の読み。
 *
 * - 対局者の帯: AI が考えている間の深さ・局面数（考え終えたら、その手の値を残す）。押すと詳しく出す。
 * - 棋譜の欄の上: 盤に出している局面までで最後の AI の手の読み（評価値・読み筋・深さ・局面数・速さ）。
 *
 * 人が指している対局の途中は、評価値と読み筋を出さない（読み筋の 2 手目は人への次の一手の答えになる）。
 * 棋譜の評価値を出す設定にしているときと、終局後・AI 同士では出す。
 */

import type { Player, PositionState } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { EngineInfoEvent } from "@shogi/engine-client";
import { t, tRich } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { Fragment, useRef, useState } from "react";
import { pvMoveText } from "../../../notation/moveDisplay";
import { Popover, PopoverContent, PopoverTrigger } from "../../popover";
import { BottomSheet } from "../components/BottomSheet";
import { EvalGraph } from "../components/EvalGraph";
import { MobileKifuBar } from "../components/MobileKifuBar";
import { useMatchState } from "../contexts/MatchStateContext";
import { useNavigation } from "../contexts/NavigationContext";
import { useIsMobile, useMediaQuery } from "../hooks/useMediaQuery";
import { useMoveDisplayNotation } from "../hooks/useMoveNotation";
import type { MoveDisplayNotation } from "../moveDisplayNotation";
import { useShogiMatchConfig } from "../ShogiMatchContext";
import type { EngineSearchSummary, EvalHistory, KifMove } from "../utils/kifFormat";
import {
    convertPvToDisplay,
    formatEval,
    getEvalTooltipInfo,
    toEngineSearchSummary,
} from "../utils/kifFormat";
import { evalTextColor } from "../utils/kifuEvalClassName";
import { formatNodeCount } from "../utils/searchLimits";
import { KifuCopyButtons } from "./PlayKifuCopy";

/** 1 回の探索の読み。評価値は先手視点。 */
export interface Reading extends EngineSearchSummary {
    /** 指した（考えている）側 */
    side: Player;
    /** 読み筋を始める局面 */
    pvStart?: PositionState;
    /** 読み筋の直前の手（USI） */
    pvPreviousMove?: string;
}

/** 考えている途中の探索を、手ごとの記録と同じ形に直す（評価値は考えている側の視点で届く）。 */
function liveReadingOf(
    live: { side: Player; event: EngineInfoEvent },
    position: PositionState,
    previousMove: string | undefined,
): Reading {
    return {
        ...toEngineSearchSummary(live.event, live.side),
        side: live.side,
        pvStart: position,
        pvPreviousMove: previousMove,
    };
}

/** 指した手の記録から読みを作る。読み筋の先頭はその手なので、指した後の局面から続きを出す。 */
function recordedReadingOf(move: KifMove, positionAfter: PositionState | undefined): Reading {
    const search = move.engineSearch ?? {};
    const mover = move.mover ?? (move.ply % 2 === 1 ? "sente" : "gote");
    const pv = search.pv?.[0] === move.usiMove ? search.pv.slice(1) : undefined;
    return {
        ...search,
        side: mover,
        pv,
        pvStart: positionAfter,
        pvPreviousMove: move.usiMove,
    };
}

/**
 * 1 手の見出しと、AI が指した手ならその読み。人が指した手では、前の手の値と取り違えないよう読みを付けない。
 */
export function moveReading(
    move: KifMove | undefined,
    positionAfter: PositionState | undefined,
): { heading: string; reading: Reading | null } {
    if (!move) return { heading: t("match.engineReading.startPositionLabel"), reading: null };
    if (!move.engineSearch) {
        return {
            heading: t("match.engineReading.moveLabel", {
                ply: move.ply,
                move: pvMoveText(move.displayText),
            }),
            reading: null,
        };
    }
    return { heading: readingTitle(move), reading: recordedReadingOf(move, positionAfter) };
}

/**
 * 「深さ 18（最大 26）」「52万局面」「66万局面/秒」。項目の中で折り返してよいところで分ける
 * （「深さ 18」と「（最大 26）」の間）。
 */
function statsParts(reading: EngineSearchSummary): string[][] {
    const parts: string[][] = [];
    if (reading.depth !== undefined) {
        parts.push(
            reading.seldepth !== undefined && reading.seldepth > reading.depth
                ? [
                      t("match.engineReading.depthValue", { depth: reading.depth }),
                      t("match.moveDetails.maxDepthLabel", { depth: reading.seldepth }),
                  ]
                : [t("match.engineReading.depthValue", { depth: reading.depth })],
        );
    }
    if (reading.nodes !== undefined)
        parts.push([t("match.moveDetails.nodesLabel", { nodes: formatNodeCount(reading.nodes) })]);
    if (reading.nps !== undefined && reading.nps > 0) {
        parts.push([
            t("match.moveDetails.nodesPerSecondLabel", { nodes: formatNodeCount(reading.nps) }),
        ]);
    }
    return parts;
}

/**
 * 読みの数字。折り返すのは「・」の前と「（最大 …）」の前だけにして、数と単位（「202万局面/秒」）を離さず、
 * 行末に「・」を残さない。1 つの区切りが欄より広いとき（大きな文字の狭い幅）だけ、はみ出さずに中で折り返す。
 */
export function StatsText({ reading }: { reading: EngineSearchSummary }): ReactElement {
    const segments = statsParts(reading).flatMap((part, index) =>
        part.map((text, at) => (index > 0 && at === 0 ? `・${text}` : text)),
    );
    if (segments.length === 0) return <>—</>;
    return (
        <>
            {segments.map((segment, index) => (
                <Fragment key={segment}>
                    {index > 0 && <wbr />}
                    <span className="inline-block max-w-full">{segment}</span>
                </Fragment>
            ))}
        </>
    );
}

/** 読み筋の手（`step` は読み筋の何手目か。同じ手が 2 度出ても区別する）。 */
function pvMoves(
    { pv, pvStart, pvPreviousMove }: Reading,
    notation: MoveDisplayNotation,
): { step: number; text: string }[] {
    if (!pv || pv.length === 0 || !pvStart) return [];
    return convertPvToDisplay(pv, pvStart, notation, pvPreviousMove).map((move, step) => ({
        step,
        text: pvMoveText(move.displayText),
    }));
}

/**
 * 読み筋。折り返すのは手と手の間だけにして、「☗」と指し手を別の行に分けない。
 * 1 手が欄より広いとき（大きな文字の狭い幅）だけ、はみ出さずに手の中で折り返す。
 */
function PvLine({ reading }: { reading: Reading }): ReactElement {
    const notation = useMoveDisplayNotation();
    return (
        <>
            {pvMoves(reading, notation).map((move) => (
                <Fragment key={move.step}>
                    {move.step > 0 && " "}
                    <span className="inline-block max-w-full">{move.text}</span>
                </Fragment>
            ))}
        </>
    );
}

/** 「11手目 ☗2三歩成 の読み」（移動元の「(24)」は省く）。 */
const readingTitle = (move: KifMove): string =>
    t("match.engineReading.moveReadingLabel", {
        ply: move.ply,
        move: pvMoveText(move.displayText),
    });

/** 評価値と読み筋を見せてよいか（人が指している対局の途中は、棋譜の評価値を出す設定のときだけ）。 */
function useRevealEval(): boolean {
    const { play } = useShogiMatchConfig();
    const { sides, displaySettings } = useMatchState();
    const hasHuman = sides.sente.role === "human" || sides.gote.role === "human";
    return play?.phase === "finished" || !hasHuman || displaySettings.showKifuEval;
}

/** 盤に出している局面までで、最後に AI が指した手（読みの記録があるもの）。 */
function useLastEngineMove(owner?: Player): KifMove | undefined {
    const { kifMoves, navigationState } = useNavigation();
    for (let index = kifMoves.length - 1; index >= 0; index--) {
        const move = kifMoves[index];
        if (move.ply > navigationState.currentPly || !move.engineSearch) continue;
        const mover = move.mover ?? (move.ply % 2 === 1 ? "sente" : "gote");
        if (owner === undefined || mover === owner) return move;
    }
    return undefined;
}

/** 読みの詳しい中身（帯から開く）。 */
function ReadingDetail({
    title,
    reading,
    reveal,
}: {
    title: string;
    reading: Reading;
    reveal: boolean;
}): ReactElement {
    const evalText = formatEval(reading.scoreCp, reading.scoreMate);
    const evalDescription = getEvalTooltipInfo(reading.scoreCp, reading.scoreMate).description;
    const label = "w-14 shrink-0 text-xs text-wafuu-sumi-light";
    return (
        <div className="flex flex-col gap-2.5 text-sm text-wafuu-sumi">
            {title && <p className="font-semibold">{title}</p>}
            {reveal && evalText && (
                <div className="flex items-baseline gap-3">
                    <span className={label}>{t("match.engineReading.evaluationLabel")}</span>
                    <span
                        className={cn(
                            "text-lg font-semibold tabular-nums",
                            evalTextColor(reading.scoreCp, reading.scoreMate),
                        )}
                    >
                        {evalText}
                    </span>
                    {evalDescription !== evalText && (
                        <span className="text-xs text-wafuu-sumi-light">{evalDescription}</span>
                    )}
                </div>
            )}
            {reveal && reading.pvStart && Boolean(reading.pv?.length) && (
                <div className="flex items-baseline gap-3">
                    <span className={label}>
                        {t("match.engineReading.principalVariationLabel")}
                    </span>
                    <span className="leading-relaxed">
                        <PvLine reading={reading} />
                    </span>
                </div>
            )}
            <div className="flex items-baseline gap-3">
                <span className={label}>{t("match.engineReading.readingLabel")}</span>
                <span className="tabular-nums">
                    <StatsText reading={reading} />
                </span>
            </div>
            {!reveal && (
                <p className="text-xs text-wafuu-sumi-light">
                    {t("match.engineReading.revealAfterGameMessage")}
                </p>
            )}
        </div>
    );
}

/**
 * 対局者の帯に置く、AI の読みの数字（深さ・局面数）。考え中はその途中経過、考え終えたら最後の手の値。
 * 押すと詳しく出す（PC は帯の下、スマホは下から出るシート）。
 */
export function PlayBarReading({
    owner,
    fitPlayerBar = false,
}: {
    owner: Player;
    /** 局面数を添えるかを、画面でなく対局者の帯の幅で決める */
    fitPlayerBar?: boolean;
}): ReactElement | null {
    const { play } = useShogiMatchConfig();
    const { position } = useMatchState();
    const { kifMoves, navigationState, positionHistory } = useNavigation();
    const { currentPly } = navigationState;
    const isMobile = useIsMobile();
    const reveal = useRevealEval();
    const [open, setOpen] = useState(false);
    const lastEngineMove = useLastEngineMove(owner);
    // 終局後に見返している間は、いまの手でない AI の手の値を出さない。
    const lastMove =
        play?.phase === "finished" && lastEngineMove?.ply !== currentPly
            ? undefined
            : lastEngineMove;
    const live = play?.liveSearch?.side === owner ? play.liveSearch : null;
    const reading = live
        ? liveReadingOf(live, position, kifMoves.find((move) => move.ply === currentPly)?.usiMove)
        : lastMove
          ? recordedReadingOf(lastMove, positionHistory[lastMove.ply - 1])
          : null;
    if (!reading || reading.depth === undefined) return null;
    const nodesText =
        reading.nodes !== undefined
            ? t("match.engineReading.nodesSuffix", { nodes: formatNodeCount(reading.nodes) })
            : "";
    const title = live
        ? t("match.engineReading.currentMoveReadingLabel")
        : lastMove
          ? readingTitle(lastMove)
          : "";
    const trigger = (
        <button
            type="button"
            aria-label={t("match.engineReading.openReadingLabel", {
                depth: reading.depth,
                hasNodes: reading.nodes === undefined ? "no" : "yes",
                nodes: reading.nodes === undefined ? "" : formatNodeCount(reading.nodes),
            })}
            className={cn(
                // 帯の高さは変えずに、押せる範囲だけを縦 40px に広げる。
                "relative shrink-0 whitespace-nowrap rounded px-1 text-xs font-normal tabular-nums underline-offset-2 before:absolute before:-inset-x-1 before:-inset-y-3 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                live ? "text-wafuu-sumi" : "text-wafuu-sumi-light",
            )}
            onClick={isMobile ? () => setOpen(true) : undefined}
        >
            {t("match.engineReading.depthCompactValue", { depth: reading.depth })}
            <span
                className={
                    fitPlayerBar ? "hidden @[29rem]/player-bar:inline" : "max-[479px]:hidden"
                }
            >
                {nodesText}
            </span>
        </button>
    );
    const detail = (
        <ReadingDetail title={isMobile ? "" : title} reading={reading} reveal={reveal} />
    );
    if (isMobile) {
        return (
            <>
                {trigger}
                <BottomSheet open={open} onOpenChange={setOpen} title={title} height="auto">
                    <div className="px-1 pb-4">{detail}</div>
                </BottomSheet>
            </>
        );
    }
    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>{trigger}</PopoverTrigger>
            <PopoverContent align="end" className="w-80 border-border bg-background">
                {detail}
            </PopoverContent>
        </Popover>
    );
}

/**
 * スマホの終局後の棋譜の帯。いまの手が AI の手なら評価値を添え、もう一度押すとその手の読みを
 * 下から出すシートで詳しく出す（ほかの手を押すと、その局面へ移る）。
 */
export function PlayKifuStrip({
    showReading,
    className,
}: {
    showReading: boolean;
    className?: string;
}): ReactElement {
    const props = useStripProps();
    return <KifuStrip {...props} showReading={showReading} className={className} />;
}

function useStripProps() {
    const { kifMoves, navigationState, positionHistory, handlePlySelect } = useNavigation();
    const reveal = useRevealEval();
    return {
        kifMoves,
        positionHistory,
        currentPly: navigationState.currentPly,
        onPlySelect: handlePlySelect,
        reveal,
    };
}

interface KifuStripProps {
    kifMoves: readonly KifMove[];
    /** 各手を指した後の局面 */
    positionHistory: readonly PositionState[];
    currentPly: number;
    onPlySelect: (ply: number) => void;
    /** AI の手の読みを開けるか */
    showReading: boolean;
    /** 評価値と読み筋を見せるか */
    reveal: boolean;
    className?: string;
}

/** 1 行の棋譜の帯。いまの手が AI の手なら評価値を添え、もう一度押すと読みを下から出す。 */
export function KifuStrip(props: KifuStripProps): ReactElement {
    const [readingOpen, setReadingOpen] = useState(false);
    return (
        <ControlledKifuStrip
            {...props}
            readingOpen={readingOpen}
            onReadingOpenChange={setReadingOpen}
        />
    );
}

function ControlledKifuStrip({
    kifMoves,
    positionHistory,
    currentPly,
    onPlySelect,
    showReading,
    reveal,
    className,
    readingOpen,
    onReadingOpenChange,
}: KifuStripProps & {
    readingOpen: boolean;
    onReadingOpenChange: (open: boolean) => void;
}): ReactElement {
    const readingTriggerRef = useRef<HTMLButtonElement>(null);
    const move = kifMoves.find((candidate) => candidate.ply === currentPly);
    const reading =
        showReading && move?.engineSearch
            ? recordedReadingOf(move, positionHistory[move.ply - 1])
            : null;
    const hasEval = reading && (reading.scoreCp !== undefined || reading.scoreMate !== undefined);
    return (
        <>
            <MobileKifuBar
                moves={kifMoves.map((kifMove) => ({
                    ply: kifMove.ply,
                    displayText: kifMove.displayText,
                }))}
                currentPly={currentPly}
                onPlySelect={onPlySelect}
                tone="wafuu"
                className={className}
                currentExtra={
                    reading ? (
                        <span className="ml-1 text-xs tabular-nums">
                            {reveal && hasEval && (
                                <span
                                    className={cn(
                                        "font-semibold",
                                        evalTextColor(reading.scoreCp, reading.scoreMate),
                                    )}
                                >
                                    {formatEval(reading.scoreCp, reading.scoreMate)}
                                </span>
                            )}
                            <span aria-hidden className="ml-1 font-normal text-wafuu-sumi-light">
                                ›
                            </span>
                        </span>
                    ) : undefined
                }
                onCurrentSelect={
                    reading
                        ? (event) => {
                              readingTriggerRef.current = event.currentTarget;
                              onReadingOpenChange(true);
                          }
                        : undefined
                }
            />
            {move && reading && (
                <BottomSheet
                    open={readingOpen}
                    onOpenChange={onReadingOpenChange}
                    title={readingTitle(move)}
                    height="auto"
                    autoFocus
                    onCloseAutoFocus={(event) => {
                        event.preventDefault();
                        readingTriggerRef.current?.focus();
                    }}
                >
                    <div className="px-1 pb-4">
                        <ReadingDetail title="" reading={reading} reveal={reveal} />
                    </div>
                </BottomSheet>
            )}
        </>
    );
}

export function PlayKifuSheetButton({
    showReading,
    withCopy = false,
}: {
    showReading: boolean;
    withCopy?: boolean;
}): ReactElement {
    const stripProps = useStripProps();
    const { navigationState } = useNavigation();
    return (
        <KifuSheetButton
            {...stripProps}
            totalPly={navigationState.totalPly}
            showReading={showReading}
        >
            {withCopy && <KifuCopyButtons variant="sheet" className="pt-3 pb-2" />}
        </KifuSheetButton>
    );
}

/** 棋譜の帯を置く高さの無い画面で、手送りの中央に置く手数のボタン。押すと帯をシートで開く。 */
export function KifuSheetButton({
    totalPly,
    children,
    ...stripProps
}: Omit<KifuStripProps, "className"> & {
    totalPly: number;
    /** シートの中で、帯の下に置くもの */
    children?: ReactNode;
}): ReactElement {
    const [sheet, setSheet] = useState<"closed" | "moves" | "reading">("closed");
    const count = `${stripProps.currentPly}/${totalPly}`;
    return (
        <BottomSheet
            open={sheet !== "closed"}
            onOpenChange={(open) => {
                if (open || sheet === "reading") setSheet("moves");
                else setSheet("closed");
            }}
            title={t("match.engineReading.recordButton")}
            autoFocus
            onOpenAutoFocus={(event) => {
                if (!(event.currentTarget instanceof HTMLElement)) return;
                const current = event.currentTarget.querySelector<HTMLButtonElement>(
                    'button[aria-current="step"]',
                );
                if (!current || current.disabled) return;
                event.preventDefault();
                current.focus({ preventScroll: true });
            }}
            trigger={
                <button
                    type="button"
                    aria-label={t("match.engineReading.showRecordButton", { count })}
                    className="h-10 w-full rounded-md border border-border bg-wafuu-washi-warm font-mono text-xs tabular-nums text-wafuu-sumi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring min-[375px]:text-sm"
                >
                    {count}
                </button>
            }
        >
            <ControlledKifuStrip
                {...stripProps}
                readingOpen={sheet === "reading"}
                onReadingOpenChange={(open) => setSheet(open ? "reading" : "moves")}
            />
            {children}
        </BottomSheet>
    );
}

/**
 * 棋譜の欄の上に置く AI の読み。対局中は、盤に出している局面までで最後の AI の手のもの。終局後は、
 * 1 手ずつ見返すので、いま見ている手のものだけ（人が指した手では値を空ける）。
 */
export function PlayKifuReading({ className }: { className?: string }): ReactElement {
    const { play } = useShogiMatchConfig();
    const { kifMoves, navigationState, positionHistory } = useNavigation();
    const reveal = useRevealEval();
    const move = useLastEngineMove();
    if (play?.phase === "finished") {
        const { currentPly } = navigationState;
        const shown = kifMoves.find((candidate) => candidate.ply === currentPly);
        return (
            <KifuReading
                {...moveReading(shown, positionHistory[currentPly - 1])}
                reveal={reveal}
                shortOnLowWindow
                denseOnLowWindow
                className={className}
            />
        );
    }
    return (
        <KifuReading
            {...(move
                ? moveReading(move, positionHistory[move.ply - 1])
                : { heading: t("match.engineReading.heading"), reading: null })}
            emptyMessage={move ? undefined : t("match.engineReading.emptyMessage")}
            reveal={reveal}
            shortOnLowWindow
            className={className}
        />
    );
}

/** 1 手の読み。高さは固定して、手が進んでも下を動かさない（読み筋は 2 行で切る）。 */
export function KifuReading({
    heading,
    reading,
    emptyMessage,
    reveal,
    shortOnLowWindow = false,
    denseOnLowWindow = false,
    className,
}: {
    heading: string;
    reading: Reading | null;
    /** 読みが無いときに書く文 */
    emptyMessage?: string;
    reveal: boolean;
    /** 高さの低い窓では読み筋を 1 行にし、下の一覧に場所を残す */
    shortOnLowWindow?: boolean;
    /** 高さの低い窓では、見出しと読みの数字も 1 行に並べる（入らない数字は後ろから省く） */
    denseOnLowWindow?: boolean;
    className?: string;
}): ReactElement {
    const hasEval = reading && (reading.scoreCp !== undefined || reading.scoreMate !== undefined);
    const body = reading ? (
        <p
            className={cn(
                "text-xs tabular-nums text-wafuu-sumi-light",
                // 並べる幅が 7rem も残らなければ、次の段へ落として隠す。
                denseOnLowWindow &&
                    "[@media(max-height:700px)]:h-6 [@media(max-height:700px)]:min-w-28 [@media(max-height:700px)]:flex-1 [@media(max-height:700px)]:overflow-hidden [@media(max-height:700px)]:leading-6",
            )}
        >
            <StatsText reading={reading} />
        </p>
    ) : (
        <p className="min-h-4 text-xs text-wafuu-sumi-light">{emptyMessage}</p>
    );
    return (
        <section
            aria-label={t("match.engineReading.heading")}
            className={cn(
                // 棋譜の欄の中に別の面を重ねず、罫線だけで棋譜と分ける。
                "flex flex-col gap-1.5 border-b border-border pb-2.5 text-sm text-wafuu-sumi",
                denseOnLowWindow &&
                    "[@media(max-height:700px)]:gap-0.5 [@media(max-height:700px)]:pb-1.5",
                className,
            )}
        >
            <div className="flex items-center gap-3">
                {reveal && (
                    <div className="flex min-w-[4.5rem] shrink-0 flex-col items-center">
                        <span
                            className={cn(
                                // 詰みの文は長いので小さくし、2 行に折り返して下を動かさないようにする。
                                "whitespace-nowrap font-semibold leading-6 tabular-nums",
                                reading?.scoreMate === undefined ? "text-2xl" : "text-base",
                                reading && hasEval
                                    ? evalTextColor(reading.scoreCp, reading.scoreMate)
                                    : "text-wafuu-sumi-light",
                            )}
                        >
                            {reading && hasEval
                                ? formatEval(reading.scoreCp, reading.scoreMate)
                                : "—"}
                        </span>
                        <span
                            className={cn(
                                "mt-1 text-xs text-wafuu-sumi-light",
                                denseOnLowWindow && "[@media(max-height:700px)]:sr-only",
                            )}
                        >
                            {t("match.engineReading.evaluationLabel")}
                        </span>
                    </div>
                )}
                <div
                    className={cn(
                        "flex min-w-0 flex-col gap-0.5",
                        denseOnLowWindow &&
                            "[@media(max-height:700px)]:h-6 [@media(max-height:700px)]:flex-1 [@media(max-height:700px)]:flex-row [@media(max-height:700px)]:flex-wrap [@media(max-height:700px)]:gap-x-2 [@media(max-height:700px)]:overflow-hidden [@media(max-height:700px)]:leading-6",
                    )}
                >
                    <h3 className="max-w-full truncate font-semibold">{heading}</h3>
                    {body}
                </div>
            </div>
            {reveal && (
                // 読み筋は 2 行分の高さを常に取り、長さが変わっても下を動かさない。
                <p
                    className={cn(
                        "line-clamp-2 min-h-[2.75rem] leading-relaxed",
                        shortOnLowWindow &&
                            "[@media(max-height:700px)]:line-clamp-1 [@media(max-height:700px)]:min-h-[1.375rem]",
                    )}
                >
                    {reading && <PvLine reading={reading} />}
                </p>
            )}
        </section>
    );
}

/** 終局のまとめのグラフの高さ（px）。 */
const GRAPH_HEIGHT = 56;
/** 低い画面でのグラフの高さ（px）。 */
const LOW_SCREEN_GRAPH_HEIGHT = 40;

const moverOf = (move: KifMove): Player => move.mover ?? (move.ply % 2 === 1 ? "sente" : "gote");

/**
 * AI が指した手の評価値だけを、手数の位置に置く（人が指した手と、始めた局面より前は空ける）。
 * 指した側は空けた手にも入れる（後手番から始まる棋譜で、手数の偶奇と食い違わないように）。
 */
export function engineEvalHistory(kifMoves: readonly KifMove[], startPly: number): EvalHistory[] {
    return [
        { ply: 0, evalCp: null, evalMate: null },
        ...kifMoves.map((move) => {
            const search = move.ply > startPly ? move.engineSearch : undefined;
            return {
                ply: move.ply,
                mover: moverOf(move),
                evalCp: search?.scoreCp ?? null,
                evalMate: search?.scoreMate ?? null,
            };
        }),
    ];
}

/** その側の AI が指した手の、読みの平均（深さ・速さ）。 */
export function averageReading(moves: KifMove[]): {
    depth: number;
    nps: number | null;
    count: number;
} {
    const depths = moves.flatMap((move) =>
        move.engineSearch?.depth !== undefined ? [move.engineSearch.depth] : [],
    );
    const speeds = moves.flatMap((move) => (move.engineSearch?.nps ? [move.engineSearch.nps] : []));
    const mean = (values: number[]) =>
        values.reduce((sum, value) => sum + value, 0) / values.length;
    return {
        depth: depths.length > 0 ? Math.round(mean(depths)) : 0,
        nps: speeds.length > 0 ? mean(speeds) : null,
        count: depths.length,
    };
}

/**
 * 終局のダイアログに置く、この対局の AI の読みのまとめ。AI が指した手の評価値の推移（点は指した側の色）と、
 * 読んだ深さの平均（速さの平均は対局の条件の「読む量」に添える）。AI の手の記録が無ければ何も出さない。
 */
export function PlayGameReadingSummary({ className }: { className?: string }): ReactElement | null {
    const { kifMoves } = useNavigation();
    const { play } = useShogiMatchConfig();
    const { sides, displaySettings } = useMatchState();
    const isLowScreen = useMediaQuery("(max-height: 680px)");
    const hasEngine = sides.sente.role === "engine" || sides.gote.role === "engine";
    if (!hasEngine || !displaySettings.showEngineReading) return null;
    // この対局で指した手だけ（棋譜の途中から始めたときの、それより前の手は数えない）。
    const startPly = play?.startPly ?? 0;
    const engineMoves = kifMoves.filter((move) => move.ply > startPly && move.engineSearch);
    const points = engineMoves.filter(
        (move) =>
            move.engineSearch?.scoreMate !== undefined || move.engineSearch?.scoreCp !== undefined,
    );
    if (points.length === 0) return null;

    const last = points[points.length - 1];
    const lastSearch = last.engineSearch;
    const engineSides = (["sente", "gote"] as const).filter(
        (side) => sides[side].role === "engine",
    );

    return (
        <section
            aria-label={t("match.engineReading.matchSummaryLabel")}
            className={cn("flex flex-col gap-1 rounded-lg bg-border/40 px-3 py-2", className)}
        >
            <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-xs font-semibold text-wafuu-sumi">
                    {t("match.engineReading.evaluationHistoryHeading")}
                </h3>
                <span className="text-xs text-wafuu-sumi-light">
                    {tRich("match.engineReading.lastEvaluation", {
                        ply: last.ply,
                        evaluation: formatEval(lastSearch?.scoreCp, lastSearch?.scoreMate),
                        score: (chunks) => (
                            <span
                                key="score"
                                className={cn(
                                    "font-semibold tabular-nums",
                                    evalTextColor(lastSearch?.scoreCp, lastSearch?.scoreMate),
                                )}
                            >
                                {chunks}
                            </span>
                        ),
                    })}
                </span>
            </div>
            <div
                role="img"
                aria-label={t("match.engineReading.evaluationHistoryLabel", {
                    ply: last.ply,
                    evaluation: formatEval(lastSearch?.scoreCp, lastSearch?.scoreMate),
                })}
            >
                <EvalGraph
                    compact
                    evalHistory={engineEvalHistory(kifMoves, startPly)}
                    currentPly={-1}
                    height={isLowScreen ? LOW_SCREEN_GRAPH_HEIGHT : GRAPH_HEIGHT}
                    // 線は AI の手の評価値だけなので、凡例は先手・後手でなく対局者の名前で示す。
                    moverLabels={play?.playerNames}
                />
            </div>
            {engineSides.map((side) => {
                const average = averageReading(
                    engineMoves.filter((move) => moverOf(move) === side),
                );
                if (average.count === 0) return null;
                return (
                    <p key={side} className="text-xs tabular-nums text-wafuu-sumi-light">
                        {t("match.engineReading.averageDepth", {
                            side: engineSides.length > 1 ? side : "ai",
                            depth: average.depth,
                            count: average.count,
                        })}
                    </p>
                );
            })}
        </section>
    );
}
