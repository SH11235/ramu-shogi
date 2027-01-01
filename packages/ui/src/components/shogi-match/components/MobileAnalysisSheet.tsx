/**
 * スマホ向けの「グラフ・読み筋」シート
 *
 * 評価値の行のボタンから開く。評価値グラフと、いま見ている手の読み筋を 1 枚にまとめる。
 * 指し手を押しただけでは開かない（局面が移るだけ）。開いている間は、見ている手に追従する。
 */

import type { PositionState } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { Button } from "../../button";
import { useMoveDisplayNotation } from "../hooks/useMoveNotation";
import type { EvalHistory, KifMove, PvDisplayMove, PvEvalInfo } from "../utils/kifFormat";
import { convertPvToDisplay, formatEval, getEvalTooltipInfo } from "../utils/kifFormat";
import { formatElapsedTime } from "../utils/timeFormat";
import { EvalGraph } from "./EvalGraph";
import { EvalGraphSheet } from "./EvalGraphSheet";
import { MobileNavigation } from "./MobileNavigation";

interface MobileAnalysisSheetProps {
    /** シートを開くかどうか */
    open: boolean;
    /** 開閉状態変更時のコールバック */
    onOpenChange: (open: boolean) => void;
    onCloseAutoFocus: (event: Event) => void;
    /** 評価値の履歴（グラフ用） */
    evalHistory: EvalHistory[];
    /** いま見ている手数 */
    currentPly: number;
    /** 総手数 */
    totalPly: number;
    /** いま見ている手（開始局面では null） */
    move: KifMove | null;
    /** その手が指された後の局面 */
    position: PositionState | null;
    /** グラフで手数を選んだとき */
    onPlySelect: (ply: number) => void;
    onBack: () => void;
    onForward: () => void;
    onToStart: () => void;
    onToEnd: () => void;
    onBackTen: () => void;
    onForwardTen: () => void;
    /** PVを分岐として追加するコールバック */
    onAddBranch?: (ply: number, pv: string[]) => void;
    /** PVを盤面で確認するコールバック */
    onPreview?: (ply: number, pv: string[], evalCp?: number, evalMate?: number) => void;
    /** 現在位置がメインライン上にあるか */
    isOnMainLine?: boolean;
}

/** 評価値の色。手の行と読み筋の候補で同じ数字が同じ色になるよう、どちらも有利な側で決める。 */
const ADVANTAGE_CLASS = {
    sente: "text-wafuu-shu",
    gote: "text-wafuu-ai",
    even: "",
} as const;

/**
 * スマホ向けPV候補アイテム
 * タッチ操作に最適化したサイズ・余白
 */
function MobilePvCandidateItem({
    pv,
    position,
    previousMove,
    ply,
    onAddBranch,
    onPreview,
    onClose,
    isOnMainLine,
}: {
    pv: PvEvalInfo;
    position: PositionState;
    /** `position` の直前の手（USI）。最初の手を「同」と書くのに使う */
    previousMove: string;
    ply: number;
    onAddBranch?: (ply: number, pvMoves: string[]) => void;
    onPreview?: (ply: number, pvMoves: string[], evalCp?: number, evalMate?: number) => void;
    onClose: () => void;
    isOnMainLine: boolean;
}): ReactElement {
    const notation = useMoveDisplayNotation();
    // PVをKIF形式に変換
    const pvDisplay: PvDisplayMove[] | null = (() => {
        if (!pv.pv || pv.pv.length === 0) {
            return null;
        }
        return convertPvToDisplay(pv.pv, position, notation, previousMove);
    })();

    // 評価値の詳細情報
    const evalInfo = getEvalTooltipInfo(pv.evalCp, pv.evalMate, ply, pv.depth);

    const hasPv = pvDisplay && pvDisplay.length > 0;

    return (
        <div className="rounded-xl border border-border bg-muted/30 p-3">
            {/* 操作は、長さの変わる読み筋の下ではなく、この行に置く（送らずに押せる）。 */}
            <div className="flex min-h-9 flex-wrap items-center gap-x-2 gap-y-1">
                <span className="rounded-md bg-muted px-2 py-1 text-xs font-medium">
                    {t("match.mobileAnalysis.candidatesValue", { value: pv.multipv })}
                </span>
                <span
                    className={cn(
                        "font-mono text-base font-semibold tabular-nums",
                        ADVANTAGE_CLASS[evalInfo.advantage ?? "even"],
                    )}
                >
                    {formatEval(pv.evalCp, pv.evalMate, ply)}
                </span>
                {pv.depth && (
                    <span className="text-xs text-wafuu-sumi-light">
                        {t("match.mobileAnalysis.depthValue", { value: pv.depth })}
                    </span>
                )}
                {hasPv && (onPreview || onAddBranch) && (
                    <div className="ml-auto flex gap-2">
                        {onAddBranch && isOnMainLine && (
                            <Button
                                type="button"
                                variant="outline"
                                className="h-9 px-3"
                                onClick={() => {
                                    onAddBranch(ply, pv.pv ?? []);
                                    onClose();
                                }}
                            >
                                {t("match.mobileAnalysis.saveBranchButton")}
                            </Button>
                        )}
                        {onPreview && (
                            <Button
                                type="button"
                                className="h-9 px-3"
                                onClick={() => onPreview(ply, pv.pv ?? [], pv.evalCp, pv.evalMate)}
                            >
                                {t("match.mobileAnalysis.previewButton")}
                            </Button>
                        )}
                    </div>
                )}
            </div>

            {/* 読み筋 */}
            {hasPv && (
                <div className="mt-2 flex flex-wrap gap-1 font-mono text-sm tabular-nums">
                    {pvDisplay.map((m, index) => (
                        <span
                            key={m.offset}
                            className={m.turn === "sente" ? "text-wafuu-shu" : "text-wafuu-ai"}
                        >
                            {m.displayText}
                            {index < pvDisplay.length - 1 && (
                                <span className="mx-0.5 text-wafuu-sumi-light">→</span>
                            )}
                        </span>
                    ))}
                </div>
            )}
        </div>
    );
}

/** 複数PVがあればそのリスト、なければ単一PVを 1 件のリストにする。 */
function collectPvList(move: KifMove | null): PvEvalInfo[] {
    if (!move) return [];
    const multiPv = (move.multiPvEvals ?? []).filter((pv) => pv?.pv && pv.pv.length > 0);
    if (multiPv.length > 0) return multiPv;
    if (move.pv && move.pv.length > 0) {
        return [
            {
                multipv: 1,
                evalCp: move.evalCp,
                evalMate: move.evalMate,
                depth: move.depth,
                pv: move.pv,
            },
        ];
    }
    return [];
}

/**
 * スマホ向けの「グラフ・読み筋」シート
 */
export function MobileAnalysisSheet({
    open,
    onOpenChange,
    onCloseAutoFocus,
    evalHistory,
    currentPly,
    totalPly,
    move,
    position,
    onPlySelect,
    onBack,
    onForward,
    onToStart,
    onToEnd,
    onBackTen,
    onForwardTen,
    onAddBranch,
    onPreview,
    isOnMainLine = true,
}: MobileAnalysisSheetProps): ReactElement {
    const handleClose = () => onOpenChange(false);
    const pvList = collectPvList(move);
    const evalText = move ? formatEval(move.evalCp, move.evalMate, move.ply) : "";
    const advantage = move
        ? getEvalTooltipInfo(move.evalCp, move.evalMate, move.ply, move.depth).advantage
        : null;

    return (
        <EvalGraphSheet
            open={open}
            onOpenChange={onOpenChange}
            onCloseAutoFocus={onCloseAutoFocus}
            title={t("match.mobileAnalysis.title")}
            readingKey={currentPly}
            // グラフ。押す・なぞると、その辺りの局面へ移る（シートは閉じない）。
            graph={
                <EvalGraph
                    evalHistory={evalHistory}
                    currentPly={currentPly}
                    compact
                    height={96}
                    onPlySelect={onPlySelect}
                    scrubbable
                />
            }
            // いま見ている手。グラフでは 1 手単位に合わせにくいので、この下で前後に送る。
            summary={
                <div className="flex h-6 items-baseline justify-center gap-2 whitespace-nowrap text-sm">
                    {move ? (
                        <>
                            <span className="font-semibold">{move.displayText}</span>
                            {evalText !== "" && (
                                <span
                                    className={cn(
                                        "font-mono font-semibold tabular-nums",
                                        ADVANTAGE_CLASS[advantage ?? "even"],
                                    )}
                                >
                                    {evalText}
                                </span>
                            )}
                            {move.elapsedMs !== undefined && (
                                <span className="text-xs text-wafuu-sumi-light">
                                    {t("match.mobileAnalysis.elapsedValue", {
                                        value: formatElapsedTime(move.elapsedMs),
                                    })}
                                </span>
                            )}
                        </>
                    ) : (
                        <span className="text-wafuu-sumi-light">
                            {t("match.kifuPanel.initialPositionLabel")}
                        </span>
                    )}
                </div>
            }
            navigation={
                <MobileNavigation
                    currentPly={currentPly}
                    totalPly={totalPly}
                    onBack={onBack}
                    onForward={onForward}
                    onToStart={onToStart}
                    onToEnd={onToEnd}
                    onBackTen={onBackTen}
                    onForwardTen={onForwardTen}
                />
            }
        >
            {move && position && pvList.length > 0 ? (
                pvList.map((pv) => (
                    <MobilePvCandidateItem
                        key={pv.multipv}
                        pv={pv}
                        position={position}
                        previousMove={move.usiMove}
                        ply={move.ply}
                        onAddBranch={onAddBranch}
                        onPreview={onPreview}
                        onClose={handleClose}
                        isOnMainLine={isOnMainLine}
                    />
                ))
            ) : (
                <div className="py-3 text-center text-sm text-wafuu-sumi-light">
                    {t("match.mobileAnalysis.noVariationMessage")}
                </div>
            )}
        </EvalGraphSheet>
    );
}
