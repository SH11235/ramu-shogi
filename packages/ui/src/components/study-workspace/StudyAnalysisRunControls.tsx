import type { ReactElement } from "react";
import { Button } from "../button";
import { RamRunningIcon } from "../ram-running-icon";
import { AnalyzeIcon } from "./StudyIcons";
import type { StudyAnalysisController } from "./useStudyAnalysis";

/** 全体の解析を始める・続ける・止める操作に要る状態。 */
export interface StudyAnalysisRunState {
    mode: StudyAnalysisController["mode"];
    progress: StudyAnalysisController["progress"];
    fullTargetCount: number;
    locked: boolean;
    /** 表示中の設定の結果が全体の半分に満たない（「全体を解析」を出す）。 */
    needsFullAnalysis: boolean;
    unanalyzedCount: number;
    /**
     * 解析の設定を変えて、表示中とは別の設定になったとき、その設定の名前（例: `RAMU・2 秒`）と、
     * その設定でまだ解析していない局面の数。
     */
    pendingSettings: {
        label: string;
        unanalyzedCount: number;
        /** その設定の結果がすべて済んでいれば、表示をその結果に切り替える。 */
        onShow: (() => void) | null;
    } | null;
    /** 解析を始められない（準備中・詰み探索の途中・解析の途中）。 */
    startDisabled: boolean;
    onStartFull: () => void;
    onResume: () => void;
    /** 全体を解析する前の確認を開く。 */
    onOpenStart: () => void;
    /** 確認を閉じたときにフォーカスを戻す先（確認を開いたボタン）の id。 */
    startButtonId?: string;
    onCancel: () => void;
}

/**
 * 評価値グラフの見出しの行に置く解析の操作（PC・スマートフォン共通）。結果の出るグラフのすぐ上に
 * 置き、どの状態（始める・進み具合と止める・残りを解析）でも同じ場所・同じ高さで中身だけを替える。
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
                    解析中 {run.progress?.completed ?? 0} / {run.progress?.total ?? 0}
                    {wide && " 局面"}
                </output>
                <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-7 px-2 text-xs"
                    onClick={run.onCancel}
                >
                    止める
                </Button>
            </div>
        );
    }
    if (run.locked) return null;
    // 何を・どの設定で解析するかは、押したあとの確認で選ぶ。ここは解析する局面があるかだけを示す。
    if (run.pendingSettings !== null || run.needsFullAnalysis || run.unanalyzedCount > 0) {
        return (
            <Button
                type="button"
                size="sm"
                className="h-7 shrink-0 gap-1 px-2 text-xs"
                id={run.startButtonId}
                onClick={run.onOpenStart}
                aria-haspopup="dialog"
            >
                <AnalyzeIcon />
                全体を解析
            </Button>
        );
    }
    return null;
}
