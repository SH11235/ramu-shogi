import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { Button } from "../button";
import { RamRunningIcon } from "../ram-running-icon";
import { AnalyzeIcon } from "./StudyIcons";
import type { StudyAnalysisController } from "./useStudyAnalysis";

/** 全体の解析を始める・続ける・止める操作に要る状態。 */
export interface StudyAnalysisRunState {
    mode: StudyAnalysisController["mode"];
    progress: StudyAnalysisController["progress"];
    fullTargetCount: number | null;
    locked: boolean;
    /** 全体を解析する前の確認を開く。 */
    onOpenStart: () => void;
    /** 確認を閉じたときにフォーカスを戻す先（確認を開いたボタン）の id。 */
    startButtonId?: string;
    onCancel: () => void;
}

/**
 * 評価値グラフの見出しの行に置く解析の操作（PC・スマートフォン共通）。結果の出るグラフのすぐ上に
 * 置き、どの状態（始める・進み具合と止める）でも同じ場所・同じ高さで中身だけを替える。
 */
export function StudyCompactAnalysisAction({
    run,
    wide = false,
}: {
    run: StudyAnalysisRunState;
    /** 幅に余裕がある（PC）。文言を略さずに出す。 */
    wide?: boolean;
}): ReactElement | null {
    if (run.mode === "full") {
        return (
            <div className="flex shrink-0 items-center gap-2">
                <RamRunningIcon />
                <output aria-live="polite" className="font-mono tabular-nums">
                    {wide
                        ? t("study.analysisRun.progressLabel", {
                              completed: run.progress?.completed ?? 0,
                              total: run.progress?.total ?? 0,
                          })
                        : t("study.analysisRun.compactProgressLabel", {
                              completed: run.progress?.completed ?? 0,
                              total: run.progress?.total ?? 0,
                          })}
                </output>
                <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    onClick={run.onCancel}
                >
                    {t("study.analysisRun.stopButton")}
                </Button>
            </div>
        );
    }
    if (run.locked) return null;
    // 何を・どの設定で解析するかは、押したあとの確認で選ぶ。ここは解析する局面があるかだけを示す。
    if (run.fullTargetCount !== 0) {
        return (
            <Button
                data-usage-action="study.full_analysis_open"
                type="button"
                size="sm"
                className="h-7 shrink-0 gap-1 px-2 text-xs"
                id={run.startButtonId}
                onClick={run.onOpenStart}
                aria-haspopup="dialog"
            >
                <AnalyzeIcon />
                {t("study.analysisRun.startButton")}
            </Button>
        );
    }
    return null;
}
