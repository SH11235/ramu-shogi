import type { NnueMeta, NnueSelection, PresetConfig } from "@shogi/app-core";
import { detectParallelism, resolveWorkerCount } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { useState } from "react";
import { NativeSelect } from "../../native-select";
import { Popover, PopoverContent, PopoverTrigger } from "../../popover";
import type { AnalysisSettings } from "../types";
import {
    buildNnueOptions,
    parseNnueSelectionValue,
    toNnueSelectionValue,
    toOptionValue,
} from "../utils/nnueSelectionUtils";
import { ANALYSIS_TIME_OPTIONS, PARALLEL_WORKER_OPTIONS } from "../utils/threadOptions";
import { BatchParallelismSelect } from "./BatchParallelismSelect";

/** 解析対象の選択肢 */
type AnalysisTarget = "mainOnly" | "includeBranches";

/**
 * 一括解析ドロップダウン
 */
export function BatchAnalysisDropdown({
    movesWithoutPv,
    analysisSettings,
    nativeBatchParallelism,
    onAnalysisSettingsChange,
    onStartBatchAnalysis,
    onStartTreeBatchAnalysis,
    hasBranches,
    isRunning,
    analysisNnueSelection,
    onAnalysisNnueSelectionChange,
    nnueList,
    isNnueListLoading,
    presets,
}: {
    movesWithoutPv: number;
    analysisSettings: AnalysisSettings;
    nativeBatchParallelism?: number;
    onAnalysisSettingsChange: (settings: AnalysisSettings) => void;
    onStartBatchAnalysis: () => void;
    onStartTreeBatchAnalysis?: (options?: { mainLineOnly?: boolean }) => void;
    hasBranches: boolean;
    isRunning?: boolean;
    analysisNnueSelection?: NnueSelection;
    onAnalysisNnueSelectionChange?: (selection: NnueSelection) => void;
    nnueList?: NnueMeta[];
    isNnueListLoading?: boolean;
    presets?: PresetConfig[];
}): ReactElement {
    const [isOpen, setIsOpen] = useState(false);
    const [analysisTarget, setAnalysisTarget] = useState<AnalysisTarget>("mainOnly");
    const parallelismConfig = detectParallelism();

    // NNUE選択肢を構築（プリセット + カスタムNNUE）
    const nnueOptions = buildNnueOptions({ presets, nnueList, isNnueListLoading });

    // 現在の選択値を計算
    const selectedValue = toNnueSelectionValue(analysisNnueSelection);

    const showNnueSelector = analysisNnueSelection !== undefined && !!onAnalysisNnueSelectionChange;

    const handleParallelWorkersChange = (value: number) => {
        onAnalysisSettingsChange({
            ...analysisSettings,
            parallelWorkers: value,
        });
    };

    const handleAnalysisTimeChange = (value: number) => {
        onAnalysisSettingsChange({
            ...analysisSettings,
            batchAnalysisTimeMs: value,
        });
    };

    const handleStart = () => {
        setIsOpen(false);
        if (analysisTarget === "includeBranches" && onStartTreeBatchAnalysis) {
            onStartTreeBatchAnalysis({ mainLineOnly: false });
        } else {
            onStartBatchAnalysis();
        }
    };

    const isDisabled = movesWithoutPv === 0 || isRunning === true;

    return (
        <Popover open={isOpen} onOpenChange={isDisabled ? undefined : setIsOpen}>
            <PopoverTrigger asChild>
                <button
                    type="button"
                    disabled={isDisabled}
                    className={`relative w-7 h-7 flex items-center justify-center text-sm rounded border transition-colors duration-150 ${
                        isDisabled
                            ? "cursor-not-allowed opacity-40 bg-muted text-wafuu-sumi-light border-border"
                            : "cursor-pointer bg-primary/10 text-primary border-primary/30 hover:bg-primary/20"
                    }`}
                    aria-label={
                        isRunning
                            ? t("match.batchAnalysis.runningLabel")
                            : isDisabled
                              ? t("match.batchAnalysis.noMovesLabel")
                              : t("match.batchAnalysis.openButton", { count: movesWithoutPv })
                    }
                >
                    ⚡
                </button>
            </PopoverTrigger>
            <PopoverContent side="bottom" align="end" className="w-64 p-3">
                <div className="space-y-3">
                    <div className="font-medium text-sm">{t("match.batchAnalysis.heading")}</div>
                    <div className="text-xs text-wafuu-sumi-light">
                        {t("match.batchAnalysis.scopeDescription", { count: movesWithoutPv })}
                    </div>
                    {showNnueSelector && (
                        <div className="space-y-1.5">
                            <div className="text-xs font-medium text-wafuu-sumi">
                                {t("match.batchAnalysis.modelLabel")}
                            </div>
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
                        </div>
                    )}

                    {/* 解析対象の選択（分岐がある場合のみ表示） */}
                    {hasBranches && onStartTreeBatchAnalysis && (
                        <div className="space-y-1.5">
                            <div className="text-xs font-medium text-wafuu-sumi">
                                {t("match.batchAnalysis.scopeLabel")}
                            </div>
                            <div className="flex gap-1 flex-wrap">
                                <button
                                    type="button"
                                    onClick={() => setAnalysisTarget("mainOnly")}
                                    className={`px-2 py-1 rounded text-xs transition-colors ${
                                        analysisTarget === "mainOnly"
                                            ? "bg-primary text-primary-foreground"
                                            : "bg-muted text-wafuu-sumi-light hover:bg-muted/80"
                                    }`}
                                >
                                    {t("match.batchAnalysis.mainLineOption")}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setAnalysisTarget("includeBranches")}
                                    className={`px-2 py-1 rounded text-xs transition-colors ${
                                        analysisTarget === "includeBranches"
                                            ? "bg-primary text-primary-foreground"
                                            : "bg-muted text-wafuu-sumi-light hover:bg-muted/80"
                                    }`}
                                >
                                    {t("match.batchAnalysis.includeBranchesOption")}
                                </button>
                            </div>
                        </div>
                    )}

                    {/* 並列数設定 */}
                    <div className="space-y-1.5">
                        <div className="text-xs font-medium text-wafuu-sumi">
                            {t("match.batchAnalysis.parallelismLabel")}
                        </div>
                        {nativeBatchParallelism !== undefined ? (
                            <BatchParallelismSelect
                                limit={nativeBatchParallelism}
                                value={analysisSettings.parallelWorkers}
                                onChange={handleParallelWorkersChange}
                            />
                        ) : (
                            <div className="flex gap-1 flex-wrap">
                                {PARALLEL_WORKER_OPTIONS.map((opt) => (
                                    <button
                                        key={opt.value}
                                        type="button"
                                        onClick={() => handleParallelWorkersChange(opt.value)}
                                        className={`px-2 py-1 rounded text-xs transition-colors ${
                                            analysisSettings.parallelWorkers === opt.value
                                                ? "bg-primary text-primary-foreground"
                                                : "bg-muted text-wafuu-sumi-light hover:bg-muted/80"
                                        }`}
                                    >
                                        {opt.value === 0
                                            ? t("match.batchAnalysis.autoCountOption", {
                                                  count: resolveWorkerCount(0),
                                              })
                                            : opt.label}
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* 解析時間設定 */}
                    <div className="space-y-1.5">
                        <div className="text-xs font-medium text-wafuu-sumi">
                            {t("match.batchAnalysis.timePerMoveLabel")}
                        </div>
                        <div className="flex gap-1 flex-wrap">
                            {ANALYSIS_TIME_OPTIONS.map((opt) => (
                                <button
                                    key={opt.value}
                                    type="button"
                                    onClick={() => handleAnalysisTimeChange(opt.value)}
                                    className={`px-2 py-1 rounded text-xs transition-colors ${
                                        analysisSettings.batchAnalysisTimeMs === opt.value
                                            ? "bg-primary text-primary-foreground"
                                            : "bg-muted text-wafuu-sumi-light hover:bg-muted/80"
                                    }`}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* 候補手数（MultiPV）設定 */}
                    <div className="space-y-1.5">
                        <div className="text-xs font-medium text-wafuu-sumi">
                            {t("match.batchAnalysis.candidateCountLabel")}
                        </div>
                        <div className="flex gap-1 flex-wrap">
                            {[1, 2, 3, 4, 5].map((n) => (
                                <button
                                    key={n}
                                    type="button"
                                    onClick={() =>
                                        onAnalysisSettingsChange({
                                            ...analysisSettings,
                                            multiPv: n,
                                        })
                                    }
                                    className={`px-2 py-1 rounded text-xs transition-colors ${
                                        analysisSettings.multiPv === n
                                            ? "bg-primary text-primary-foreground"
                                            : "bg-muted text-wafuu-sumi-light hover:bg-muted/80"
                                    }`}
                                >
                                    {n}
                                </button>
                            ))}
                        </div>
                        <div className="text-xs text-wafuu-sumi-light">
                            {t("match.batchAnalysis.candidateCountDescription")}
                        </div>
                    </div>

                    <div className="text-xs text-wafuu-sumi-light">
                        {t("match.batchAnalysis.detectedCores", {
                            count: parallelismConfig.detectedConcurrency,
                        })}
                    </div>

                    {/* 開始ボタン */}
                    <button
                        type="button"
                        onClick={handleStart}
                        className="w-full py-2 rounded bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
                    >
                        {t("match.batchAnalysis.startButton")}
                    </button>
                </div>
            </PopoverContent>
        </Popover>
    );
}
