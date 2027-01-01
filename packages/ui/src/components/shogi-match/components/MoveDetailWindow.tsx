import { formatNumber, t } from "@shogi/i18n";
import { NativeSelect } from "../../native-select";
/**
 * 手の詳細ウィンドウ（ドラッグ・リサイズ可能）
 *
 * 非モーダル：背景操作をブロックしない
 * ヘッダー部分をドラッグして移動可能
 * 四隅＋四辺からリサイズ可能
 */

import type {
    KifuTree,
    NnueMeta,
    NnueSelection,
    PositionState,
    PresetConfig,
} from "@shogi/app-core";
import type { ReactElement } from "react";
import { FloatingWindow } from "../../floating-window";
import { useDetailPanelHost } from "../contexts/DetailPanelHostContext";
import { useMoveDisplayNotation } from "../hooks/useMoveNotation";
import {
    comparePvWithMainLine,
    findExistingBranchForPv,
    type PvMainLineComparison,
} from "../utils/branchTreeUtils";
import type { KifMove, PvDisplayMove, PvEvalInfo } from "../utils/kifFormat";
import { convertPvToDisplay, formatEval, getEvalTooltipInfo } from "../utils/kifFormat";
import {
    buildNnueOptions,
    parseNnueSelectionValue,
    toNnueSelectionValue,
    toOptionValue,
} from "../utils/nnueSelectionUtils";
import { formatNodeCount } from "../utils/searchLimits";
import { formatElapsedTime } from "../utils/timeFormat";

interface MoveDetailWindowProps {
    /** 選択された手 */
    move: KifMove;
    /** 手が指された後の局面 */
    position: PositionState;
    /** PVを分岐として追加するコールバック */
    onAddBranch?: (ply: number, pv: string[]) => void;
    /** PVを盤面で確認するコールバック */
    onPreview?: (ply: number, pv: string[], evalCp?: number, evalMate?: number) => void;
    /** 指定手数の局面を解析するコールバック */
    onAnalyze?: (ply: number) => void;
    /** 解析中かどうか */
    isAnalyzing?: boolean;
    /** 現在解析中の手数 */
    analyzingPly?: number;
    /** 解析エラー（発生した手数とメッセージ） */
    analysisError?: { ply: number; message: string };
    /** 分析用 NNUE 選択 */
    analysisNnueSelection?: NnueSelection;
    onAnalysisNnueSelectionChange?: (selection: NnueSelection) => void;
    /** ダウンロード済み NNUE 一覧 */
    nnueList?: NnueMeta[];
    /** NNUE 一覧読み込み中フラグ */
    isNnueListLoading?: boolean;
    /** プリセット一覧（未ダウンロードも含む） */
    presets?: PresetConfig[];
    /** 棋譜ツリー（分岐追加の重複チェック用） */
    kifuTree?: KifuTree;
    /** ウィンドウを閉じるコールバック */
    onClose: () => void;
    /** 現在位置がメインライン上にあるか */
    isOnMainLine?: boolean;
    /** 保存済み探索統計を表示するか */
    showSearchInfo?: boolean;
}

const DEFAULT_WIDTH = 320;
const DEFAULT_HEIGHT = 400;
const HOSTED_HEIGHT = 520;
const MIN_WIDTH = 280;
const MIN_HEIGHT = 200;

/**
 * 単一のPV候補を表示するコンポーネント
 */
function PvCandidateItem({
    pv,
    position,
    previousMove,
    ply,
    onAddBranch,
    onPreview,
    isOnMainLine,
    kifuTree,
}: {
    pv: PvEvalInfo;
    position: PositionState;
    /** `position` の直前の手（USI）。最初の手を「同」と書くのに使う */
    previousMove: string;
    ply: number;
    onAddBranch?: (ply: number, pvMoves: string[]) => void;
    onPreview?: (ply: number, pvMoves: string[], evalCp?: number, evalMate?: number) => void;
    isOnMainLine: boolean;
    kifuTree?: KifuTree;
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

    // PVと本譜の比較結果
    const pvComparison: PvMainLineComparison | null = (() => {
        if (!kifuTree || !pv.pv || pv.pv.length === 0) {
            return null;
        }
        return comparePvWithMainLine(kifuTree, ply, pv.pv);
    })();

    // 分岐追加時のPVが既存分岐と一致するかをチェック
    const existingBranchNodeId: string | null = (() => {
        if (!kifuTree || !pv.pv || pv.pv.length === 0 || !pvComparison) {
            return null;
        }

        if (pvComparison.type === "diverges_later" && pvComparison.divergePly !== undefined) {
            const pvFromDiverge = pv.pv.slice(pvComparison.divergeIndex);
            return findExistingBranchForPv(kifuTree, pvComparison.divergePly, pvFromDiverge);
        }

        if (pvComparison.type === "diverges_first") {
            return findExistingBranchForPv(kifuTree, ply, pv.pv);
        }

        return null;
    })();

    const hasPv = pvDisplay && pvDisplay.length > 0;

    return (
        <div
            className="
                border border-border rounded-lg p-2
                bg-wafuu-washi/30
            "
        >
            {/* ヘッダー: 候補番号 + 評価値 */}
            <div className="flex items-center gap-2 mb-1">
                <span className="text-xs font-medium bg-muted px-1.5 py-0.5 rounded">
                    {t("match.moveDetails.candidateValue", { value: pv.multipv })}
                </span>
                <span
                    className={`font-medium font-mono tabular-nums text-sm ${
                        evalInfo.advantage === "sente"
                            ? "text-wafuu-shu"
                            : evalInfo.advantage === "gote"
                              ? "text-wafuu-ai"
                              : ""
                    }`}
                >
                    {formatEval(pv.evalCp, pv.evalMate, ply)}
                </span>
                {pv.depth && (
                    <span className="text-xs text-wafuu-sumi-light">
                        {t("match.moveDetails.depthValue", { value: pv.depth })}
                    </span>
                )}
                {hasPv && onPreview && (
                    <button
                        type="button"
                        onClick={() => onPreview(ply, pv.pv ?? [], pv.evalCp, pv.evalMate)}
                        className="ml-auto shrink-0 cursor-pointer whitespace-nowrap rounded border border-border bg-muted px-2 py-1 text-xs transition-colors hover:bg-muted/80"
                    >
                        <span className="mr-1">▶</span>
                        {t("match.moveDetails.previewButton")}
                    </button>
                )}
            </div>

            {/* 読み筋 */}
            {hasPv && (
                <div className="flex flex-wrap gap-1 text-xs font-mono tabular-nums">
                    {pvDisplay.map((m, index) => (
                        <span
                            key={m.offset}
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

            {/* アクションボタン */}
            {hasPv && onAddBranch && (
                <div className="mt-2 flex gap-2">
                    {isOnMainLine ? (
                        <>
                            {/* 本譜と完全一致の場合 */}
                            {pvComparison?.type === "identical" && (
                                <div
                                    className="
                                            flex-1 px-2 py-1 text-xs text-center
                                            bg-muted/50 text-wafuu-sumi-light
                                            rounded border border-border
                                        "
                                >
                                    <span className="mr-1">✓</span>
                                    {t("match.moveDetails.matchesMainLineLabel")}
                                </div>
                            )}
                            {/* 途中から分岐する場合 */}
                            {pvComparison?.type === "diverges_later" &&
                                pvComparison.divergePly !== undefined &&
                                pvComparison.divergeIndex !== undefined &&
                                (existingBranchNodeId ? (
                                    <div
                                        className="
                                                flex-1 px-2 py-1 text-xs text-center
                                                bg-muted/50 text-wafuu-sumi-light
                                                rounded border border-border
                                            "
                                    >
                                        <span className="mr-1">✓</span>
                                        {t("match.moveDetails.branchAlreadyAddedLabel")}
                                    </div>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const pvFromDiverge = pv.pv?.slice(
                                                pvComparison.divergeIndex,
                                            );
                                            if (
                                                pvFromDiverge &&
                                                pvFromDiverge.length > 0 &&
                                                pvComparison.divergePly !== undefined
                                            ) {
                                                onAddBranch(pvComparison.divergePly, pvFromDiverge);
                                            }
                                        }}
                                        className="
                                                flex-1 px-2 py-1 text-xs
                                                bg-wafuu-kin/10 hover:bg-wafuu-kin/20
                                                text-wafuu-sumi
                                                rounded border border-wafuu-kin/30
                                                transition-colors cursor-pointer
                                            "
                                    >
                                        <span className="mr-1">📂</span>
                                        {t("match.moveDetails.branchFromMoveButton", {
                                            ply: pvComparison.divergePly + 1,
                                        })}
                                    </button>
                                ))}
                            {/* 最初から異なる場合 */}
                            {(pvComparison?.type === "diverges_first" || !pvComparison) &&
                                (existingBranchNodeId ? (
                                    <div
                                        className="
                                                flex-1 px-2 py-1 text-xs text-center
                                                bg-muted/50 text-wafuu-sumi-light
                                                rounded border border-border
                                            "
                                    >
                                        <span className="mr-1">✓</span>
                                        {t("match.moveDetails.branchAlreadyAddedLabel")}
                                    </div>
                                ) : (
                                    <button
                                        type="button"
                                        onClick={() => onAddBranch(ply, pv.pv ?? [])}
                                        className="
                                                flex-1 px-2 py-1 text-xs
                                                bg-muted hover:bg-muted/80
                                                rounded border border-border
                                                transition-colors cursor-pointer
                                            "
                                    >
                                        <span className="mr-1">📂</span>
                                        {t("match.moveDetails.saveBranchButton")}
                                    </button>
                                ))}
                        </>
                    ) : (
                        <div
                            className="
                                    flex-1 px-2 py-1 text-xs text-center
                                    bg-muted/30 text-wafuu-sumi-light
                                    rounded border border-border/50
                                "
                            title={t("match.moveDetails.cannotAddOnBranchMessage")}
                        >
                            <span className="mr-1 opacity-50">📂</span>
                            {t("match.moveDetails.returnToMainLineMessage")}
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

/**
 * 手の詳細ウィンドウ（ドラッグ・リサイズ可能）
 */
export function MoveDetailWindow({
    move,
    position,
    onAddBranch,
    onPreview,
    onAnalyze,
    isAnalyzing,
    analyzingPly,
    analysisError,
    analysisNnueSelection,
    onAnalysisNnueSelectionChange,
    nnueList,
    isNnueListLoading,
    presets,
    kifuTree,
    onClose,
    isOnMainLine = true,
    showSearchInfo = false,
}: MoveDetailWindowProps): ReactElement {
    const host = useDetailPanelHost();
    // 複数PVがある場合はリストで表示、なければ従来の単一PVを使用
    const pvList: PvEvalInfo[] = (() => {
        const multiPv = (move.multiPvEvals ?? []).filter((pv) => pv?.pv && pv.pv.length > 0);
        if (multiPv.length > 0) {
            return multiPv;
        }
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
    })();

    // 評価値の詳細情報（ヘッダー用、最良の候補=multipv1のもの）
    const bestPv = pvList[0];
    const evalInfo = getEvalTooltipInfo(
        bestPv?.evalCp ?? move.evalCp,
        bestPv?.evalMate ?? move.evalMate,
        move.ply,
        bestPv?.depth ?? move.depth,
    );

    // この手数が解析中かどうか
    const isThisPlyAnalyzing = isAnalyzing && analyzingPly === move.ply;

    const hasPv = pvList.length > 0;
    const hasMultiplePv = pvList.length > 1;
    // 別分岐に同 ply・同指し手のノードがあり得るため、まず現在の経路 (currentNodeId の祖先) で解決する
    const searchStats = (() => {
        if (!kifuTree) return undefined;
        let id: string | null = kifuTree.currentNodeId;
        while (id) {
            const node = kifuTree.nodes.get(id);
            if (!node) break;
            if (node.ply === move.ply) {
                if (node.usiMove === move.usiMove) return node.searchStats;
                break;
            }
            if (node.ply < move.ply) break;
            id = node.parentId;
        }
        for (const node of kifuTree.nodes.values()) {
            if (node.ply === move.ply && node.usiMove === move.usiMove) {
                return node.searchStats;
            }
        }
        return undefined;
    })();

    // NNUE選択肢を構築（プリセット + カスタムNNUE）
    const nnueOptions = buildNnueOptions({ presets, nnueList, isNnueListLoading });

    // 現在の選択値を計算
    const selectedValue = toNnueSelectionValue(analysisNnueSelection);

    const showNnueSelector = analysisNnueSelection !== undefined && !!onAnalysisNnueSelectionChange;

    return (
        <FloatingWindow
            host={host}
            findReturnFocus={(covered) =>
                covered.querySelector<HTMLElement>(
                    '[role="option"][aria-selected="true"] button[aria-expanded]',
                )
            }
            title={
                // 手ごとに見出しが 2 行になると中身が上下に動くので、狭い窓では「詳細」を省いて 1 行に保つ。
                <div className="@container min-w-0 flex-1">
                    <div className="flex items-center gap-2 whitespace-nowrap">
                        <span className="font-semibold text-sm @max-[230px]:sr-only">
                            {t("match.moveDetails.heading")}
                        </span>
                        <span className="text-xs text-wafuu-sumi-light">
                            {t("match.moveDetails.plyLabel", { ply: move.ply })}
                        </span>
                        <span className="text-sm font-medium">{move.displayText}</span>
                        {move.elapsedMs !== undefined && (
                            <span className="min-w-0 truncate text-xs text-wafuu-sumi-light">
                                {t("match.moveDetails.elapsedValue", {
                                    value: formatElapsedTime(move.elapsedMs),
                                })}
                            </span>
                        )}
                    </div>
                </div>
            }
            onClose={onClose}
            initialPosition={{
                x:
                    typeof window !== "undefined"
                        ? Math.max(50, window.innerWidth - DEFAULT_WIDTH - 100)
                        : 100,
                y: 100,
            }}
            initialSize={{
                width: DEFAULT_WIDTH,
                height: host ? HOSTED_HEIGHT : DEFAULT_HEIGHT,
            }}
            minWidth={MIN_WIDTH}
            minHeight={MIN_HEIGHT}
            bodyClassName="overflow-auto p-3"
        >
            {/* 評価値サマリー */}
            <div className="flex items-center gap-2 mb-3 p-2 bg-wafuu-washi rounded-lg">
                <span
                    className={`font-medium text-sm ${
                        evalInfo.advantage === "sente"
                            ? "text-wafuu-shu"
                            : evalInfo.advantage === "gote"
                              ? "text-wafuu-ai"
                              : ""
                    }`}
                >
                    {evalInfo.description}
                </span>
                {hasMultiplePv && (
                    <span className="text-xs text-wafuu-sumi-light bg-muted px-1.5 py-0.5 rounded">
                        {t("match.moveDetails.candidatesCount", { count: pvList.length })}
                    </span>
                )}
                <div className="text-wafuu-sumi-light text-xs ml-auto space-x-1.5">
                    {evalInfo.detail && <span>{evalInfo.detail}</span>}
                    {evalInfo.depthText && <span>{evalInfo.depthText}</span>}
                </div>
            </div>

            {showSearchInfo && searchStats && (
                // Desktop の記録には、届かなかった項目が null で入っていることがある。
                <div className="mb-3 grid grid-cols-2 gap-1 text-xs tabular-nums text-wafuu-sumi-light">
                    <span>
                        {t("match.moveDetails.depthValueSpaced", {
                            value: typeof searchStats.depth === "number" ? searchStats.depth : "—",
                        })}
                        {typeof searchStats.seldepth === "number" &&
                            t("match.moveDetails.maxDepthLabel", { depth: searchStats.seldepth })}
                    </span>
                    <span>
                        {typeof searchStats.nodes === "number"
                            ? t("match.moveDetails.nodesLabel", {
                                  nodes: formatNodeCount(searchStats.nodes),
                              })
                            : "—"}
                    </span>
                    <span>
                        {typeof searchStats.nps === "number"
                            ? t("match.moveDetails.nodesPerSecondLabel", {
                                  nodes: formatNodeCount(searchStats.nps),
                              })
                            : "—"}
                    </span>
                    <span>
                        {t("match.moveDetails.elapsedSearchLabel")}{" "}
                        {typeof searchStats.timeMs === "number"
                            ? t("match.moveDetails.elapsedSeconds", {
                                  seconds: formatNumber(searchStats.timeMs / 1000, {
                                      minimumFractionDigits: 1,
                                      maximumFractionDigits: 1,
                                  }),
                              })
                            : "—"}
                    </span>
                    <span>
                        {t("match.moveDetails.timeLimitLabel")}{" "}
                        {typeof searchStats.thinkLimitMs === "number"
                            ? t("match.moveDetails.elapsedSeconds", {
                                  seconds: formatNumber(searchStats.thinkLimitMs / 1000, {
                                      minimumFractionDigits: 1,
                                      maximumFractionDigits: 1,
                                  }),
                              })
                            : "—"}
                    </span>
                </div>
            )}

            {/* 複数PV候補リスト */}
            {hasPv && (
                <div className="space-y-2">
                    {pvList.map((pv) => (
                        <PvCandidateItem
                            key={pv.multipv}
                            pv={pv}
                            position={position}
                            previousMove={move.usiMove}
                            ply={move.ply}
                            onAddBranch={onAddBranch}
                            onPreview={onPreview}
                            isOnMainLine={isOnMainLine}
                            kifuTree={kifuTree}
                        />
                    ))}
                </div>
            )}

            {/* 解析ボタン */}
            {onAnalyze && (
                <div className={hasPv ? "pt-2 border-t border-border mt-2 space-y-2" : "space-y-2"}>
                    {!hasPv && (
                        <div className="text-xs text-wafuu-sumi-light mb-2">
                            {t("match.moveDetails.noVariationsMessage")}
                        </div>
                    )}
                    {showNnueSelector && (
                        <label className="flex flex-col gap-1 text-xs text-wafuu-sumi-light">
                            <span>{t("match.moveDetails.analysisModelLabel")}</span>
                            <NativeSelect
                                value={selectedValue}
                                onChange={(e) =>
                                    onAnalysisNnueSelectionChange?.(
                                        parseNnueSelectionValue(e.target.value),
                                    )
                                }
                                wrapperClassName="w-full"
                                className="text-xs"
                            >
                                <option value="material">
                                    {t("match.batchAnalysis.lightweightAiOption")}
                                </option>
                                {nnueOptions.map((opt) => (
                                    <option key={toOptionValue(opt)} value={toOptionValue(opt)}>
                                        {opt.label}
                                    </option>
                                ))}
                            </NativeSelect>
                        </label>
                    )}
                    <button
                        type="button"
                        onClick={() => onAnalyze(move.ply)}
                        disabled={isThisPlyAnalyzing}
                        className={`
                                w-full px-3 py-2 text-xs
                                disabled:opacity-50 disabled:cursor-not-allowed
                                rounded border border-border
                                transition-colors cursor-pointer
                                ${
                                    hasPv
                                        ? "bg-muted hover:bg-muted/80 text-wafuu-sumi"
                                        : "bg-primary text-primary-foreground hover:bg-primary/90"
                                }
                            `}
                    >
                        {isThisPlyAnalyzing ? (
                            <span>{t("match.aiHint.analyzingMessage")}</span>
                        ) : (
                            <>
                                <span className="mr-1">{hasPv ? "🔄" : "🔍"}</span>
                                {hasPv
                                    ? t("match.moveDetails.analyzeAgainButton")
                                    : t("match.moveDetails.analyzePositionButton")}
                            </>
                        )}
                    </button>
                    {/* 解析エラー表示 */}
                    {analysisError && analysisError.ply === move.ply && (
                        <div className="mt-2 px-2 py-1.5 rounded bg-destructive/10 border border-destructive/30 text-destructive text-xs">
                            {analysisError.message}
                        </div>
                    )}
                </div>
            )}

            {/* 読み筋もなく解析機能もない場合のメッセージ */}
            {!hasPv && !onAnalyze && (
                <div className="text-xs text-wafuu-sumi-light text-center py-4">
                    {t("match.moveDetails.noDetailsMessage")}
                </div>
            )}
        </FloatingWindow>
    );
}
