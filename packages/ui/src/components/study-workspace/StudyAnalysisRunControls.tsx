import { formatNumber, t } from "@shogi/i18n";
import { type ReactElement, useLayoutEffect, useRef } from "react";
import { Button } from "../button";
import { Popover, PopoverContent, PopoverTrigger } from "../popover";
import { RamRunningIcon } from "../ram-running-icon";
import { AnalyzeIcon } from "./StudyIcons";
import type { StudyAnalysisController } from "./useStudyAnalysis";

/** 全体の解析を始める・続ける・止める操作に要る状態。 */
export interface StudyAnalysisRunState {
    fullOutcome?: StudyAnalysisController["fullOutcome"];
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
 * 評価値グラフの見出しの行に置く解析の操作（スマートフォン）。結果の出るグラフのすぐ上に
 * 置き、どの状態（始める・進み具合と止める）でも同じ場所・同じ高さで中身だけを替える。
 */
export function StudyCompactAnalysisAction({
    run,
}: {
    run: StudyAnalysisRunState;
}): ReactElement | null {
    if (run.mode === "full") {
        const completed = run.progress?.completed ?? 0;
        const total = run.progress?.total ?? 0;
        const progressLabel = t("study.analysisRun.compactProgressLabel", { completed, total });
        const done = formatNumber(completed);
        const count = formatNumber(total);
        // 読み上げの文はそのまま使い、表示は既存の文の見出しと数に分ける。
        const spokenCount = `${done} / ${count}`;
        const status = progressLabel.endsWith(spokenCount)
            ? progressLabel.slice(0, -spokenCount.length).trim()
            : t("study.candidates.fullRunActiveLabel");
        return (
            <div className="flex shrink-0 items-center gap-1">
                <span className="flex max-[359px]:hidden">
                    <RamRunningIcon />
                </span>
                <span className="hidden max-[359px]:flex">
                    <RamRunningIcon dotSize={1} />
                </span>
                <output
                    aria-live="polite"
                    className="grid min-w-[5ch] justify-items-center whitespace-nowrap leading-[14px]"
                >
                    <span className="sr-only">{progressLabel}</span>
                    <span aria-hidden="true">{status}</span>
                    <span aria-hidden="true" className="font-mono tabular-nums">
                        {done}/{count}
                    </span>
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

/** PC は候補手の上にグラフが常にあるため、全体解析の通知もここだけに出す。 */
export function StudyDesktopAnalysisAction({
    run,
    compact = false,
}: {
    run: StudyAnalysisRunState;
    compact?: boolean;
}): ReactElement | null {
    const active = run.mode === "full";
    const outcome = active ? undefined : run.fullOutcome;
    const canStart = !run.locked && run.fullTargetCount !== 0;
    const details = useRef<HTMLButtonElement>(null);
    const restore = useRef(false);
    // 最後の局面を読み切ると開始ボタンもなくなる。そのときだけ操作中のフォーカスを結果に移す。
    const trackButton = (button: HTMLButtonElement | null) => {
        if (!button) return;
        return () => {
            restore.current = document.activeElement === button;
        };
    };
    useLayoutEffect(() => {
        if (restore.current && outcome && !canStart)
            details.current?.focus({ preventScroll: true });
        restore.current = false;
    }, [outcome, canStart]);
    if (!active && run.locked) return null;
    const completed = run.progress?.completed ?? 0;
    const total = run.progress?.total ?? 0;
    const progress = t("study.candidates.fullRunProgressLabel", { completed, total });
    const short = compact && total > 999;
    const result = outcome?.saveFailed
        ? t("study.saveStatus.failedLabel")
        : outcome?.kind === "completed"
          ? t("study.analysisRun.completed")
          : outcome?.kind === "failed"
            ? t("study.analysisRun.failed")
            : t("study.analysisRun.interrupted");
    return (
        <div className="flex h-7 shrink-0 items-center gap-1 whitespace-nowrap text-xs">
            {active && (
                <>
                    {!short && (
                        <span className="@max-[26rem]:hidden">
                            <RamRunningIcon />
                        </span>
                    )}
                    <output aria-live="polite" className="tabular-nums" title={progress}>
                        <span className="sr-only">{progress}</span>
                        {!short && (
                            <span aria-hidden="true" className="@max-[26rem]:hidden">
                                {t("study.analysisRun.compactProgressLabel", { completed, total })}
                            </span>
                        )}
                        <span
                            aria-hidden="true"
                            className={short ? undefined : "hidden @max-[26rem]:inline"}
                        >
                            {completed}/{total}
                        </span>
                    </output>
                </>
            )}
            {outcome && (
                <Popover>
                    <PopoverTrigger
                        ref={details}
                        className="h-7 rounded px-1 underline decoration-dotted underline-offset-4 focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <span
                            role="status"
                            className={
                                outcome.saveFailed || outcome.kind === "failed"
                                    ? "text-destructive"
                                    : outcome.kind === "completed"
                                      ? "text-status-success"
                                      : "text-status-warning"
                            }
                        >
                            <span className="sr-only">
                                {t("study.candidates.fullRunSourceLabel")}{" "}
                            </span>
                            {result}
                        </span>
                    </PopoverTrigger>
                    <PopoverContent
                        aria-label={result}
                        align="end"
                        className="w-64 whitespace-normal p-3 text-sm"
                    >
                        {outcome.detail}
                        {outcome.saveFailed && <p>{t("study.saveStatus.failedLabel")}</p>}
                    </PopoverContent>
                </Popover>
            )}
            {(active || canStart) && (
                <Button
                    ref={trackButton}
                    type="button"
                    size="sm"
                    variant={active ? "outline" : undefined}
                    id={run.startButtonId}
                    data-usage-action={active ? undefined : "study.full_analysis_open"}
                    aria-haspopup={active ? undefined : "dialog"}
                    className="h-7 shrink-0 gap-1 px-2 text-xs"
                    onClick={active ? run.onCancel : run.onOpenStart}
                >
                    {active ? (
                        t("study.analysisRun.stopButton")
                    ) : (
                        <>
                            <AnalyzeIcon />
                            {t("study.analysisRun.startButton")}
                        </>
                    )}
                </Button>
            )}
        </div>
    );
}
