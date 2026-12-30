import type { BoardState, NnueSelection } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import {
    type AiHintMove,
    AiHintPanel,
    summarizeAiHintEval,
} from "../shogi-match/components/AiHintPanel";
import { formatEval, formatMoveSimple, mateScoreSide } from "../shogi-match/utils/kifFormat";
import type { AnalysisMoveResult } from "./onlineAnalysis";

interface OnlineAiPanelProps {
    /** 使える残りの回数。回数の決まりが無ければ null */
    remaining: number | null;
    isAnalyzing: boolean;
    topMoves: AnalysisMoveResult[];
    /** 残り回数を見出しに出すか。シートでは、シートの見出しに添えるので出さない */
    showsRemaining: boolean;
    canAnalyze: boolean;
    analyzeHint: string;
    /** 省くと「解析する」を出さない（シートでは、下端の固定の段に置く） */
    onAnalyze?: () => void;
    /** 候補が何手目の局面のものか。結果が無い間は null */
    resultHeading: string | null;
    analysisBoard: BoardState | null;
    analysisTurn: "b" | "w";
    nnueSelection: NnueSelection;
    onNnueSelectionChange: (sel: NnueSelection) => void;
    onOpenNnueManager: () => void;
    onApplyMove?: (usiMove: string) => Promise<unknown>;
    onPreviewPv?: (move: AiHintMove) => void;
}

export function OnlineAiPanel({
    remaining,
    showsRemaining,
    isAnalyzing,
    topMoves,
    canAnalyze,
    analyzeHint,
    onAnalyze,
    resultHeading,
    analysisBoard,
    analysisTurn,
    nnueSelection,
    onNnueSelectionChange,
    onOpenNnueManager,
    onApplyMove,
    onPreviewPv,
}: OnlineAiPanelProps): ReactElement {
    const firstMove = topMoves[0];
    const moves: AiHintMove[] = topMoves.slice(0, 3).map((mv) => {
        const cp = mv.cp ?? 0;
        return {
            usi: mv.usi,
            displayText: analysisBoard
                ? formatMoveSimple(mv.usi, analysisTurn === "b" ? "sente" : "gote", analysisBoard)
                : mv.usi,
            scoreText: formatEval(mv.cp, mv.mate),
            scoreTone:
                mv.mate != null
                    ? mateScoreSide(mv.mate)
                    : cp > 0
                      ? "sente"
                      : cp < 0
                        ? "gote"
                        : "neutral",
            pv: mv.pv,
            evalCp: mv.cp,
            evalMate: mv.mate,
        };
    });

    return (
        <AiHintPanel
            title={null}
            remainingLabel={
                showsRemaining && remaining !== null
                    ? t("onlineGame.analysis.remainingUsesLabel", { count: remaining })
                    : null
            }
            resultHeading={resultHeading}
            isAnalyzing={isAnalyzing}
            moves={moves}
            canAnalyze={canAnalyze}
            analyzeHint={analyzeHint}
            summary={summarizeAiHintEval(firstMove?.cp, firstMove?.mate)}
            nnueSelection={nnueSelection}
            onNnueSelectionChange={onNnueSelectionChange}
            onOpenNnueManager={onOpenNnueManager}
            onAnalyze={onAnalyze}
            onApplyMove={onApplyMove}
            onPreviewPv={onPreviewPv}
        />
    );
}
