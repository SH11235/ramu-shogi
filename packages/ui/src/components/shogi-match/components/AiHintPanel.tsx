import type { NnueSelection } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useNnueContextOptional } from "../../../providers/NnueContext";
import { NativeSelect } from "../../native-select";
import { formatEval, formatMateDistance, mateScoreSide } from "../utils/kifFormat";

export interface AiHintMove {
    usi: string;
    displayText: string;
    scoreText: string;
    scoreTone: "sente" | "gote" | "neutral";
    pv?: string[];
    /** その候補を読んだ深さ */
    depth?: number;
    /** 評価値（先手から見た値） */
    evalCp?: number;
    /** 通常探索の mate スコア（先手から見た値） */
    evalMate?: number;
}

export interface AiHintSummary {
    percent: number;
    senteLabel: string;
    goteLabel: string;
}

export function summarizeAiHintEval(evalCp?: number, evalMate?: number): AiHintSummary {
    const mateScore = formatMateDistance(evalMate);
    if (evalMate != null && mateScore) {
        const side = mateScoreSide(evalMate);
        return {
            percent: side === "sente" ? 100 : 0,
            senteLabel: side === "sente" ? `▲ ${mateScore}` : "▲",
            goteLabel: side === "gote" ? `△ ${mateScore}` : "△",
        };
    }
    const score = evalCp ?? 0;
    return {
        percent: Math.min(100, Math.max(0, 50 + (score / 2000) * 50)),
        senteLabel: score > 0 ? `▲ ${formatEval(score)}` : "▲",
        goteLabel: score < 0 ? `△ ${formatEval(Math.abs(score))}` : "△",
    };
}

interface AiHintPanelProps {
    /** null は見出しを出さない（置いた先のタブやシートに同じ見出しがあるとき） */
    title?: string | null;
    remainingLabel?: string | null;
    isAnalyzing: boolean;
    moves: AiHintMove[];
    canAnalyze: boolean;
    analyzeHint: string;
    analyzeButtonLabel?: string;
    summary?: AiHintSummary | null;
    nnueSelection: NnueSelection;
    onNnueSelectionChange: (selection: NnueSelection) => void;
    onOpenNnueManager: () => void;
    onAnalyze?: () => void;
    onApplyMove?: (usiMove: string) => Promise<unknown>;
    onPreviewPv?: (move: AiHintMove) => void;
    /**
     * 渡すと、候補の上にどの局面の結果かを書き、候補が出ても「解析する」が動かないよう、出る前から
     * 候補 3 つ分の高さを取る。結果が無い間は null
     */
    resultHeading?: string | null;
}

function getScoreClassName(tone: AiHintMove["scoreTone"]): string {
    if (tone === "sente") return "text-wafuu-shu";
    if (tone === "gote") return "text-wafuu-ai";
    return "text-wafuu-sumi-light";
}

export function AiHintPanel({
    title = t("match.aiHint.heading"),
    remainingLabel = null,
    isAnalyzing,
    moves,
    canAnalyze,
    analyzeHint,
    analyzeButtonLabel = t("match.aiHint.analyzeButton"),
    summary = null,
    nnueSelection,
    onNnueSelectionChange,
    onOpenNnueManager,
    onAnalyze,
    onApplyMove,
    onPreviewPv,
    resultHeading,
}: AiHintPanelProps): ReactElement {
    const nnueCtx = useNnueContextOptional();
    const nnueList = nnueCtx?.nnueList ?? [];

    const results = (
        <>
            {summary && moves.length > 0 && (
                <div className="flex flex-col gap-1">
                    <div className="relative h-3 w-full overflow-hidden rounded-full bg-wafuu-ai">
                        <div
                            className="absolute inset-y-0 left-0 bg-wafuu-shu transition-all duration-300"
                            style={{ width: `${summary.percent}%` }}
                        />
                    </div>
                    <div className="flex justify-between text-xs text-wafuu-sumi-light">
                        <span className="text-wafuu-shu">{summary.senteLabel}</span>
                        <span className="text-wafuu-ai">{summary.goteLabel}</span>
                    </div>
                </div>
            )}

            {moves.length > 0 && (
                <div className="flex flex-col gap-0.5">
                    {moves.map((move, index) => (
                        <div key={move.usi} className="flex items-center gap-2 text-xs">
                            <span className="w-4 text-wafuu-sumi-light">{index + 1}.</span>
                            <span className="flex-1 text-wafuu-sumi">{move.displayText}</span>
                            <span
                                className={`whitespace-nowrap ${getScoreClassName(move.scoreTone)}`}
                            >
                                {move.scoreText}
                            </span>
                            {onPreviewPv && move.pv?.length && (
                                <button
                                    type="button"
                                    onClick={() => onPreviewPv(move)}
                                    className="rounded border border-border px-1.5 py-0.5 text-xs text-wafuu-sumi-light hover:bg-muted"
                                >
                                    {t("match.aiHint.previewButton")}
                                </button>
                            )}
                            {index === 0 && onApplyMove && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        void onApplyMove(move.usi);
                                    }}
                                    className="rounded bg-wafuu-shu px-1.5 py-0.5 text-xs text-wafuu-shu-fg hover:bg-wafuu-shu-light"
                                >
                                    {t("match.aiHint.playMoveButton")}
                                </button>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {isAnalyzing && moves.length === 0 && (
                <p className="text-xs text-wafuu-sumi-light">
                    {t("match.aiHint.analyzingMessage")}
                </p>
            )}

            {!isAnalyzing && moves.length === 0 && (
                <p className="py-1 text-center text-xs leading-relaxed text-wafuu-sumi-light">
                    {analyzeHint}
                </p>
            )}
        </>
    );

    return (
        <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-card">
            {(title !== null || remainingLabel) && (
                <div className="flex items-center justify-between border-b border-border px-3 py-2">
                    <span className="text-sm font-semibold text-wafuu-sumi">{title}</span>
                    {remainingLabel && (
                        <span className="text-xs tabular-nums text-wafuu-sumi-light">
                            {remainingLabel}
                        </span>
                    )}
                </div>
            )}

            <div className="flex flex-col gap-2 px-3 py-2">
                <div className="flex items-center gap-1.5">
                    <NativeSelect
                        value={nnueSelection.nnueId ?? ""}
                        onChange={(event) =>
                            onNnueSelectionChange({
                                presetKey: null,
                                nnueId: event.target.value || null,
                            })
                        }
                        wrapperClassName="flex-1"
                        className="text-xs"
                    >
                        <option value="">{t("match.aiHint.materialOnlyOption")}</option>
                        {nnueList.map((nnue) => (
                            <option key={nnue.id} value={nnue.id}>
                                {nnue.displayName}
                            </option>
                        ))}
                    </NativeSelect>
                    <button
                        type="button"
                        onClick={onOpenNnueManager}
                        className="rounded-md border border-border px-2 py-1 text-xs text-wafuu-sumi-light hover:bg-muted"
                    >
                        {t("match.aiHint.manageModelsButton")}
                    </button>
                </div>

                {resultHeading === undefined ? (
                    results
                ) : (
                    <div className="flex min-h-36 flex-col gap-2">
                        <p className="min-h-4 text-xs font-semibold text-wafuu-sumi">
                            {resultHeading}
                        </p>
                        {results}
                    </div>
                )}

                {onAnalyze && (
                    <button
                        type="button"
                        onClick={onAnalyze}
                        disabled={!canAnalyze}
                        className="w-full rounded-md bg-primary py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
                    >
                        {isAnalyzing ? t("match.aiHint.analyzingMessage") : analyzeButtonLabel}
                    </button>
                )}
            </div>
        </div>
    );
}
