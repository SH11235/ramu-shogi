import {
    type Player,
    parseStudySfen,
    replayMoves,
    studyScoreToSenteWinRate,
} from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { formatRecordMove, parseToSquare } from "../notation/moveDisplay";
import { useMoveDisplayNotation } from "./shogi-match/hooks/useMoveNotation";
import { formatEval } from "./shogi-match/utils/kifFormat";

/** 本体の残りがこの割合を切ったら、時計と帯を朱にする。 */
const LOW_TIME_RATIO = 0.1;
/** 詰み以外では、負けている側の色も帯に少し残す。 */
const MIN_BAR_SHARE = 0.04;

export interface LiveEval {
    evalCp?: number;
    evalMate?: number;
}

const hasLiveEval = (value: LiveEval | undefined): value is LiveEval =>
    value?.evalCp !== undefined || value?.evalMate !== undefined;

/** 評価値を、形勢の帯のうち先手の色が占める割合（0〜1）に直す。 */
export function liveEvalSenteShare(value: LiveEval): number {
    if (value.evalMate !== undefined) return value.evalMate > 0 ? 1 : 0;
    const share = studyScoreToSenteWinRate({ kind: "cp", value: value.evalCp ?? 0 });
    return Math.min(1 - MIN_BAR_SHARE, Math.max(MIN_BAR_SHARE, share));
}

/** 形勢の帯。左が先手の朱、右が後手の藍。評価値が無い間も場所は取っておく。 */
export function LiveEvalBar({
    value,
    showScore = false,
}: {
    value: LiveEval | undefined;
    /** 有利な側の端に評価値の数字を出す。 */
    showScore?: boolean;
}): ReactElement {
    const shown = hasLiveEval(value);
    const share = shown ? liveEvalSenteShare(value) : 0.5;
    const score = shown ? formatEval(value.evalCp, value.evalMate) : "";
    const leader: Player = share >= 0.5 ? "sente" : "gote";
    const renderScore = (side: Player) =>
        showScore && (
            <span
                aria-hidden="true"
                className={cn(
                    "w-16 flex-none truncate font-mono text-sm font-semibold leading-5",
                    side === "sente" ? "text-right text-wafuu-shu" : "text-left text-wafuu-ai",
                )}
            >
                {leader === side && score}
            </span>
        );
    return (
        <div
            className={cn(
                "flex w-full items-center gap-2",
                showScore && "h-5",
                !shown && "invisible",
            )}
        >
            {renderScore("sente")}
            <div
                role="img"
                aria-label={t("viewer.live.evaluationLabel", { score })}
                className={cn(
                    "relative min-w-0 flex-1 overflow-hidden rounded-full bg-wafuu-ai",
                    showScore ? "h-2.5" : "h-1.5",
                )}
            >
                <div
                    data-testid="live-eval-sente"
                    className="h-full bg-wafuu-shu transition-[width] duration-500 ease-out motion-reduce:transition-none"
                    style={{ width: `${share * 100}%` }}
                />
                <div className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-wafuu-washi" />
            </div>
            {renderScore("gote")}
        </div>
    );
}

/** 残り時間の割合（0〜1）。持ち時間が分からなければ undefined。 */
export function remainingRatio(remainingMs: number, totalMs: number): number | undefined {
    if (!(totalMs > 0)) return undefined;
    // 1 手ごとの加算がある対局では、残りが最初の持ち時間を超えることがある。
    return Math.min(1, Math.max(0, remainingMs / totalMs));
}

/** 残り時間が少なくなった側か。秒読みに入っていれば常に true。 */
export const isLowTime = (ratio: number | undefined, inByoyomi: boolean): boolean =>
    inByoyomi || (ratio !== undefined && ratio < LOW_TIME_RATIO);

/** 残り時間の割合を示す細い帯。 */
export function ClockGauge({
    ratio,
    low,
    active,
    alignEnd = false,
    className,
}: {
    ratio: number | undefined;
    low: boolean;
    active: boolean;
    /** 右寄せの数字の下に置くとき、残りを右端に寄せる。 */
    alignEnd?: boolean;
    className?: string;
}): ReactElement {
    return (
        <span
            aria-hidden="true"
            className={cn(
                "block overflow-hidden rounded-full bg-border",
                ratio === undefined && "invisible",
                className,
            )}
        >
            <span
                data-testid="clock-gauge"
                className={cn(
                    "block h-full",
                    alignEnd && "ml-auto",
                    low ? "bg-wafuu-shu" : active ? "bg-wafuu-sumi" : "bg-wafuu-sumi-light/60",
                )}
                style={{ width: `${(ratio ?? 0) * 100}%` }}
            />
        </span>
    );
}

/** 考慮時間を `m:ss` にする。 */
export function formatThinkingTime(ms: number): string {
    const seconds = Math.max(0, Math.floor(ms / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

/** 最後の手の表記。手順を再生できなければ undefined。 */
export function lastMoveText(
    startSfen: string,
    moves: string[],
    notation: ReturnType<typeof useMoveDisplayNotation>,
): string | undefined {
    const last = moves.at(-1);
    if (last === undefined) return undefined;
    const previous = moves.at(-2);
    try {
        const { state, errors } = replayMoves(
            moves.slice(0, -1),
            { validateTurn: true },
            startSfen === "startpos" ? undefined : parseStudySfen(startSfen),
        );
        if (errors.length > 0) return undefined;
        return formatRecordMove(
            notation,
            last,
            state.turn,
            state.board,
            previous === undefined ? undefined : parseToSquare(previous),
        );
    } catch {
        return undefined;
    }
}

/** 直前の手とその消費時間。時計の更新ごとに棋譜を再生し直さないよう、独立した部品にする。 */
function LastMove({
    startSfen,
    moves,
    elapsedSec,
}: {
    startSfen: string;
    moves: string[];
    elapsedSec: number | undefined;
}): ReactElement {
    const notation = useMoveDisplayNotation();
    const text = lastMoveText(startSfen, moves, notation);
    return (
        <span className="flex min-w-0 items-baseline justify-end gap-1.5">
            <span className="truncate text-wafuu-sumi">{text}</span>
            {elapsedSec !== undefined && (
                <span className="flex-none font-mono text-xs text-wafuu-sumi-light">
                    {t("viewer.live.moveTimeLabel", { seconds: elapsedSec })}
                </span>
            )}
        </span>
    );
}

/** 「直前の手 → 手番側の考慮時間」の行。 */
export function LiveMoveFlow({
    startSfen,
    moves,
    lastMoveElapsedSec,
    thinkingSide,
    thinkingMs,
    finished,
}: {
    startSfen: string;
    moves: string[];
    lastMoveElapsedSec: number | undefined;
    thinkingSide: Player | undefined;
    /** 途中から見始めた手番では、いつから考えているか分からないので undefined。 */
    thinkingMs: number | undefined;
    finished: boolean;
}): ReactElement {
    return (
        <div className="grid h-5 w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-baseline gap-2 text-xs leading-5 lg:text-sm">
            <LastMove startSfen={startSfen} moves={moves} elapsedSec={lastMoveElapsedSec} />
            <span
                aria-hidden="true"
                className={cn("text-wafuu-sumi-light", moves.length === 0 && "invisible")}
            >
                →
            </span>
            <span className="flex min-w-0 items-baseline gap-1.5 whitespace-nowrap text-wafuu-sumi">
                {finished
                    ? t("viewer.result.finishedLabel")
                    : thinkingSide && (
                          <>
                              <span className="truncate">
                                  {thinkingSide === "sente" ? "☗" : "☖"}{" "}
                                  {t("viewer.live.thinkingLabel")}
                              </span>
                              {thinkingMs !== undefined && (
                                  <span className="flex-none font-mono font-semibold">
                                      {formatThinkingTime(thinkingMs)}
                                  </span>
                              )}
                          </>
                      )}
            </span>
        </div>
    );
}
