/**
 * スマホ向けの「グラフ・読み筋」シート
 *
 * 評価値の行のボタンから開く。評価値グラフと、いま見ている手の読み筋を 1 枚にまとめる。
 * 指し手を押しただけでは開かない（局面が移るだけ）。開いている間は、見ている手に追従する。
 */

import type { PositionState } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useMoveDisplayNotation } from "../hooks/useMoveNotation";
import type { EvalHistory, KifMove, PvDisplayMove, PvEvalInfo } from "../utils/kifFormat";
import { convertPvToDisplay, formatEval, getEvalTooltipInfo } from "../utils/kifFormat";
import { formatElapsedTime } from "../utils/timeFormat";
import { BottomSheet } from "./BottomSheet";
import { EvalGraph } from "./EvalGraph";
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
        <div className="border border-border rounded-xl p-3 bg-muted/30">
            {/* ヘッダー: 候補番号 + 評価値 */}
            <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                    <span className="text-xs font-medium bg-muted px-2 py-1 rounded-md">
                        {t("match.mobileAnalysis.candidatesValue", { value: pv.multipv })}
                    </span>
                    <span
                        className={`font-semibold font-mono tabular-nums text-base ${
                            evalInfo.advantage === "sente"
                                ? "text-wafuu-shu"
                                : evalInfo.advantage === "gote"
                                  ? "text-wafuu-ai"
                                  : ""
                        }`}
                    >
                        {formatEval(pv.evalCp, pv.evalMate, ply)}
                    </span>
                </div>
                {pv.depth && (
                    <span className="text-xs text-wafuu-sumi-light">
                        {t("match.mobileAnalysis.depthValue", { value: pv.depth })}
                    </span>
                )}
            </div>

            {/* 読み筋 */}
            {hasPv && (
                <div className="flex flex-wrap gap-1 text-sm font-mono tabular-nums mb-3">
                    {pvDisplay.map((m, index) => (
                        <span
                            key={m.usiMove}
                            className={m.turn === "sente" ? "text-wafuu-shu" : "text-wafuu-ai"}
                        >
                            {m.displayText}
                            {index < pvDisplay.length - 1 && (
                                <span className="text-wafuu-sumi-light mx-0.5">→</span>
                            )}
                        </span>
                    ))}
                </div>
            )}

            {/* アクションボタン（タッチ操作に最適化） */}
            {/* hasPv が true なら pv.pv は必ず存在する（pvDisplay の生成条件より） */}
            {hasPv && (onPreview || onAddBranch) && (
                <div className="flex gap-2">
                    {onPreview && (
                        <button
                            type="button"
                            onClick={() => {
                                onPreview(ply, pv.pv ?? [], pv.evalCp, pv.evalMate);
                            }}
                            className="
                                flex-1 px-4 py-3 text-sm font-medium
                                bg-primary text-primary-foreground
                                rounded-lg
                                active:scale-95 transition-transform
                            "
                        >
                            {t("match.mobileAnalysis.previewButton")}
                        </button>
                    )}
                    {onAddBranch && isOnMainLine && (
                        <button
                            type="button"
                            onClick={() => {
                                onAddBranch(ply, pv.pv ?? []);
                                onClose();
                            }}
                            className="
                                flex-1 px-4 py-3 text-sm font-medium
                                bg-muted hover:bg-muted/80
                                rounded-lg border border-border
                                active:scale-95 transition-transform
                            "
                        >
                            {t("match.mobileAnalysis.saveBranchButton")}
                        </button>
                    )}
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
    // 評価値の色は符号ではなく指した側（先手 = 朱、後手 = 藍。グラフと一致）。
    const mover = move ? (move.mover ?? (move.ply % 2 === 1 ? "sente" : "gote")) : null;

    return (
        <BottomSheet
            open={open}
            onOpenChange={onOpenChange}
            onCloseAutoFocus={onCloseAutoFocus}
            title={t("match.mobileAnalysis.title")}
            height="auto"
            // 盤を見ながらグラフをなぞれるよう、背後を暗くしない。
            overlay="transparent"
        >
            <div className="flex flex-col gap-3">
                {/* グラフ。押す・なぞると、その辺りの局面へ移る（シートは閉じない）。 */}
                <EvalGraph
                    evalHistory={evalHistory}
                    currentPly={currentPly}
                    compact
                    height={96}
                    onPlySelect={onPlySelect}
                    scrubbable
                />

                {/* いま見ている手。グラフでは 1 手単位に合わせにくいので、ここで前後に送る。 */}
                <div className="flex items-baseline justify-center gap-2 text-sm">
                    {move ? (
                        <>
                            <span className="font-semibold">{move.displayText}</span>
                            {evalText !== "" && (
                                <span
                                    className={`font-mono font-semibold tabular-nums ${
                                        mover === "sente" ? "text-wafuu-shu" : "text-wafuu-ai"
                                    }`}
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

                {/* 読み筋 */}
                {move && position && pvList.length > 0 ? (
                    <div className="flex flex-col gap-3">
                        {pvList.map((pv) => (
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
                        ))}
                    </div>
                ) : (
                    <div className="py-3 text-center text-sm text-wafuu-sumi-light">
                        {t("match.mobileAnalysis.noVariationMessage")}
                    </div>
                )}
            </div>
        </BottomSheet>
    );
}
