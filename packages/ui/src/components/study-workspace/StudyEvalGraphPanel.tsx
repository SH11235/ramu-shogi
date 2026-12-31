import {
    type KifuNode,
    type KifuTree,
    type StudyAnalysisResult,
    type StudyDocument,
    type StudyHighlight,
    type StudyScore,
    studyScoreToKifuEval,
} from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement, ReactNode } from "react";
import { useState } from "react";
import type { MoveDisplayNotation } from "../../notation/moveDisplay";
import { cardVariants } from "../card";
import { ChevronIcon } from "../chevron-icon";
import { EvalChartIcon } from "../line-icons";
import { Popover, PopoverContent, PopoverTrigger } from "../popover";
import { EvalGraph, type EvalGraphMarker } from "../shogi-match/components/EvalGraph";
import { useMediaQuery } from "../shogi-match/hooks/useMediaQuery";
import type { EvalHistory } from "../shogi-match/utils/kifFormat";
import { StudyAiBadge, type StudyAiComparison } from "./StudyAiComparison";
import {
    type StudyAnalysisRunState,
    StudyCompactAnalysisAction,
    StudyDesktopAnalysisAction,
} from "./StudyAnalysisRunControls";
import {
    formatStudyScore,
    isStudySolved,
    studyBestCandidate,
    studyHighlightTitle,
    studyLineEvalHistory,
    studyLineSourceEvalHistory,
    studyScoreSide,
} from "./studyView";

export type StudyGraphSeries = "source" | "analysis";

/** 見出しに出す、いまの局面の値（局面の帯と同じ値）。 */
interface StudyGraphCurrentRead {
    score: StudyScore | null;
    depth: number;
}

interface StudyEvalGraphData {
    /** 主の線にしている評価値。 */
    primary: StudyGraphSeries;
    history: EvalHistory[];
    /** 対局時の評価値と解析の両方があるときの、破線で重ねるもう一方。 */
    secondaryHistory: EvalHistory[] | undefined;
    hasSourceGraph: boolean;
    /** 解析の線に描ける値がある（保存済みの結果か、読んでいる途中の値）。 */
    hasAnalysis: boolean;
    markers: EvalGraphMarker[];
    current: StudyGraphCurrentRead | null;
}

/**
 * 表示中の手順の評価値グラフの線と印。解析の線は、局面ごとに帯と同じ値（表示中の AI のうち、
 * いちばん深く読めた値）をつなぐ。
 * 棋譜に付いていた評価値（対局時）は、解析したあとも消さずに解析の線と重ねる。対局時のほうが長く
 * 読んでいることがある（AI 同士の棋譜など）ので、解析の値で置き換えたことにしない。
 */
export function buildStudyEvalGraph({
    doc,
    tree,
    line,
    highlights,
    hasResults,
    primaryChoice,
    liveRead,
    currentResult,
    notation,
}: {
    doc: StudyDocument;
    tree: KifuTree;
    line: readonly string[];
    highlights: readonly StudyHighlight[];
    hasResults: boolean;
    /** 利用者が選んだ主の線。null なら、表示中の手順を解析が覆っているかで決める。 */
    primaryChoice: StudyGraphSeries | null;
    liveRead: { nodeId: string; result: StudyAnalysisResult } | null;
    currentResult: StudyAnalysisResult | null;
    /** 印の説明に使う、手の表記。 */
    notation?: MoveDisplayNotation;
}): StudyEvalGraphData {
    const sourceHistory = studyLineSourceEvalHistory(doc, tree, line);
    const hasSourceGraph = sourceHistory.some(
        (entry) => entry.evalCp !== null || entry.evalMate !== null,
    );
    const analysisHistory = studyLineEvalHistory(tree, line);
    const liveIndex = liveRead ? line.indexOf(liveRead.nodeId) : -1;
    if (liveRead && liveIndex >= 0) {
        const score = studyScoreToKifuEval(studyBestCandidate(liveRead.result)?.score ?? null);
        analysisHistory[liveIndex] = {
            ...analysisHistory[liveIndex],
            evalCp: score?.scoreCp ?? null,
            evalMate: score?.scoreMate ?? null,
        };
    }
    // 保存済みの結果がまだ無くても、自動で読んでいる途中の値があれば解析の線を出す。
    const hasAnalysis =
        hasResults ||
        analysisHistory.some((entry) => entry.evalCp !== null || entry.evalMate !== null);
    const hasPoint = (entry: EvalHistory | undefined) =>
        entry !== undefined && (entry.evalCp !== null || entry.evalMate !== null);
    // 読み途中の解析は点がまばらなので、棋譜の値のある局面すべてに解析の値がそろうまでは棋譜の値を主の線にする。
    const automatic: StudyGraphSeries = sourceHistory.every(
        (entry, index) => !hasPoint(entry) || hasPoint(analysisHistory[index]),
    )
        ? "analysis"
        : "source";
    const primary: StudyGraphSeries = !hasSourceGraph
        ? "analysis"
        : !hasAnalysis
          ? "source"
          : (primaryChoice ?? automatic);
    const history = primary === "source" ? sourceHistory : analysisHistory;
    const secondaryHistory =
        hasSourceGraph && hasAnalysis
            ? primary === "source"
                ? analysisHistory
                : sourceHistory
            : undefined;
    const markers: EvalGraphMarker[] = [];
    for (const highlight of highlights) {
        // 手数は開始局面を 0 とする手順の添字。同じ手数の別の枝には印を出さない。
        const index = highlight.ply;
        if (highlight.kind === null || line[index] !== highlight.nodeId) continue;
        const position = studyHighlightTitle(tree, highlight, notation);
        markers.push({
            ply: index,
            tone: highlight.kind,
            label:
                highlight.kind === "blunder"
                    ? t("study.evalGraph.blunderMarkerLabel", { position })
                    : t("study.evalGraph.dubiousMarkerLabel", { position }),
            // 悪手・疑問手は解析の値で決めるので、印は解析の線に載せる。
            series: primary === "analysis" ? "primary" : "secondary",
        });
    }
    // 悪手の印を疑問手の印より上に重ねる（同じ辺りに並んだとき、悪手が隠れないように）。
    markers.sort((x, y) => (x.tone === y.tone ? 0 : x.tone === "dubious" ? -1 : 1));
    return {
        primary,
        history,
        secondaryHistory,
        hasSourceGraph,
        hasAnalysis,
        markers,
        current: currentResult
            ? {
                  score: studyBestCandidate(currentResult)?.score ?? null,
                  depth: currentResult.depth,
              }
            : null,
    };
}

const sideTextClass = (side: "sente" | "gote" | null): string =>
    side === "sente" ? "text-wafuu-shu" : side === "gote" ? "text-wafuu-ai" : "text-wafuu-sumi";

/** 主の線（手番で色分けした実線）の見本。 */
function PrimaryLineSwatch(): ReactElement {
    return (
        <span aria-hidden="true" className="flex h-0.5 w-4 shrink-0">
            <span className="flex-1 bg-wafuu-shu" />
            <span className="flex-1 bg-wafuu-ai" />
        </span>
    );
}

/**
 * スマートフォンの見出しの代わりに出す、いまの手の評価値と解析の操作（盤の下に別の行を取らない
 * ため）。値の欄は幅を固定する（桁数で右の表示が動かないように）。
 */
function MobileGraphHeader({
    doc,
    currentNode,
    graph,
    analysisLabel,
    run,
    retryButton,
}: {
    doc: StudyDocument;
    currentNode: KifuNode;
    graph: StudyEvalGraphData;
    analysisLabel: string;
    run: StudyAnalysisRunState;
    retryButton?: ReactNode;
}): ReactElement {
    const mover: "sente" | "gote" | null =
        currentNode.ply === 0
            ? null
            : currentNode.positionAfter.turn === "sente"
              ? "gote"
              : "sente";
    const current = graph.current;
    const storedNode = Object.hasOwn(doc.tree.nodes, currentNode.id)
        ? doc.tree.nodes[currentNode.id]
        : undefined;
    const sourceText = formatStudyScore(storedNode?.source?.score ?? null);
    // 対局時の評価値がある棋譜では、どの手でもその欄を出す（値の無い手で欄が消えると、左の表示が動く）。
    const noteHasSource = Object.values(doc.tree.nodes).some((node) => node.source?.score != null);
    return (
        <div className="flex h-7 min-w-0 items-center gap-1.5 text-xs text-wafuu-sumi-light">
            <h2 className="sr-only">{t("study.evalGraph.heading")}</h2>
            <div className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_max-content] items-center gap-x-1 whitespace-nowrap leading-[14px] tabular-nums">
                <span className="@container/mobile-graph-read flex min-w-0 items-baseline gap-1 overflow-hidden">
                    <span
                        className={cn(
                            "min-w-0 truncate",
                            current && "@max-[4.75rem]/mobile-graph-read:sr-only",
                        )}
                        title={analysisLabel}
                    >
                        {analysisLabel}
                    </span>
                    {current && (
                        <span className="max-w-full shrink-0 truncate">
                            {isStudySolved(current)
                                ? t("study.candidates.solvedLabel")
                                : t("study.evalGraph.depthLabel", { depth: current.depth })}
                        </span>
                    )}
                </span>
                <span
                    className={cn(
                        "text-right font-mono",
                        sideTextClass(studyScoreSide(current?.score ?? null)),
                    )}
                >
                    {formatStudyScore(current?.score ?? null) || "—"}
                </span>
                {noteHasSource && (
                    <>
                        <span className="truncate">{t("study.moveList.recordedValueLabel")}</span>
                        <span
                            className={cn("text-right font-mono opacity-80", sideTextClass(mover))}
                        >
                            {sourceText || "—"}
                        </span>
                    </>
                )}
            </div>
            {retryButton}
            <StudyCompactAnalysisAction run={run} />
        </div>
    );
}

function DesktopGraphHeader({
    selected,
    graph,
    hasResults,
    analysisLabel,
    onPrimaryChange,
    run,
    counts,
    isWide,
    showRun = true,
}: {
    graph: StudyEvalGraphData;
    selected: StudyAiComparison["selected"];
    hasResults: boolean;
    analysisLabel: string;
    onPrimaryChange: (series: StudyGraphSeries) => void;
    run: StudyAnalysisRunState;
    counts?: ReactNode;
    isWide: boolean;
    showRun?: boolean;
}): ReactElement {
    const comparing = selected.length > 1;
    // 件数・解析の操作・比べる AI の数で段数が変わらないよう、2 段にする条件を先に決め、載せるものが無い段も場所を取る。
    // 3 列にならない幅では、比べる AI が増えると欄の幅も変わるので、いつも 2 段にする。
    const twoRows = graph.hasSourceGraph || !isWide;
    return (
        <div className="@container">
            <div
                className={cn(
                    "grid items-center gap-x-2 gap-y-1 @min-[26rem]:gap-x-3",
                    "@max-[26rem]:grid-rows-[1.75rem_1.75rem]",
                    twoRows ? "grid-rows-[1.75rem_1.75rem]" : "min-h-7",
                    twoRows || comparing
                        ? "grid-cols-[minmax(0,1fr)_auto]"
                        : "grid-cols-[minmax(0,1fr)_auto_auto] @max-[26rem]:grid-cols-[minmax(0,1fr)_auto]",
                )}
            >
                <div
                    className={cn(
                        "flex min-w-0 items-center gap-x-3",
                        (comparing || !showRun) && "@max-[26rem]:col-span-2",
                    )}
                >
                    <h2 className="sr-only">{t("study.evalGraph.heading")}</h2>
                    {selected.length > 1 ? (
                        selected.map((ai) => (
                            <span key={ai.key} className="flex min-w-0 items-center gap-1 text-xs">
                                <span
                                    aria-hidden="true"
                                    className={cn(
                                        "w-4 shrink-0 border-t-2 border-current",
                                        ai.badgeClass,
                                    )}
                                />
                                <StudyAiBadge ai={ai} />
                                <span title={ai.name} className="max-w-28 truncate">
                                    {ai.name}
                                </span>
                            </span>
                        ))
                    ) : graph.secondaryHistory ? (
                        // 押した側を主の線（手番で色分けした実線）にし、もう一方は破線で重ねる。
                        // ボタンの線の見本が、そのまま凡例になる。
                        <fieldset className="m-0 flex min-w-0 items-center gap-1 border-0 p-0">
                            <legend className="sr-only">{t("study.evalGraph.seriesLegend")}</legend>
                            {(
                                [
                                    { series: "analysis", label: analysisLabel },
                                    {
                                        series: "source",
                                        label: t("study.moveList.recordedValueLabel"),
                                    },
                                ] as const
                            ).map(({ series, label }) => {
                                const isPrimary = graph.primary === series;
                                return (
                                    <button
                                        key={series}
                                        type="button"
                                        aria-pressed={isPrimary}
                                        title={label}
                                        onClick={() => onPrimaryChange(series)}
                                        className={cn(
                                            "flex min-w-0 items-center gap-1.5 rounded px-1.5 py-0.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                            isPrimary
                                                ? "bg-muted font-medium text-wafuu-sumi"
                                                : "text-wafuu-sumi-light hover:bg-muted/60",
                                        )}
                                    >
                                        {isPrimary ? (
                                            <PrimaryLineSwatch />
                                        ) : (
                                            <span
                                                aria-hidden="true"
                                                className="w-4 shrink-0 border-t-[1.5px] border-dashed border-wafuu-sumi-light"
                                            />
                                        )}
                                        <span className="truncate">{label}</span>
                                    </button>
                                );
                            })}
                        </fieldset>
                    ) : (
                        // 線が 1 本だけのときも、2 本のときの切り替えと同じ見本で、何の線かを示す。
                        <span className="flex min-w-0 items-center gap-1.5 text-xs text-wafuu-sumi-light">
                            {(graph.hasSourceGraph || hasResults) && <PrimaryLineSwatch />}
                            <span className="truncate">
                                {graph.hasSourceGraph
                                    ? t("study.moveList.recordedValueLabel")
                                    : hasResults
                                      ? analysisLabel
                                      : t("study.evalGraph.emptyLabel")}
                            </span>
                        </span>
                    )}
                </div>
                {comparing && (
                    <div
                        className={cn(
                            "flex min-w-0 items-center gap-1 whitespace-nowrap text-xs",
                            twoRows
                                ? "@min-[26rem]:order-last @min-[26rem]:col-span-2"
                                : "@min-[26rem]:hidden",
                        )}
                    >
                        {graph.secondaryHistory && (
                            <>
                                <span
                                    aria-hidden="true"
                                    className="w-4 border-t border-dashed border-wafuu-sumi-light"
                                />
                                {t("study.moveList.recordedValueLabel")}
                            </>
                        )}
                    </div>
                )}
                {counts && (
                    <div
                        className={cn(
                            "flex items-center justify-between gap-1.5 @min-[26rem]:gap-3",
                            "@max-[26rem]:order-last @max-[26rem]:col-span-2",
                            twoRows && "order-last col-span-2 justify-start",
                        )}
                    >
                        {counts}
                    </div>
                )}
                {showRun && (
                    <StudyDesktopAnalysisAction
                        run={run}
                        // 件数がまだ無い間も右端の列に置く（最初の結果が届いたときに、押すボタンが動かないように）。
                        className={twoRows || comparing ? undefined : "@min-[26rem]:col-start-3"}
                    />
                )}
            </div>
        </div>
    );
}

/** スマートフォンのグラフの線の高さ。欄の高さから、見出し・手数の行・余白の分を引く。 */
const mobilePlotHeight = (slotHeight: number | null, low: boolean): number =>
    slotHeight === null ? 40 : Math.max(40, Math.floor(slotHeight - (low ? 54 : 62)));

/** 評価値グラフの欄。グラフの手・悪手の印を押すと、その局面へ移る。 */
export function StudyEvalGraphPanel({
    selected,
    line,
    doc,
    currentNode,
    currentPly,
    buildGraph,
    displayLayerLabel,
    onPrimaryChange,
    run,
    isMobile,
    isWide,
    mobileSlotHeight,
    compactDesktop = false,
    counts,
    mobileRetryButton,
    onPlySelect,
}: {
    doc: StudyDocument;
    currentNode: KifuNode;
    selected: StudyAiComparison["selected"];
    line: readonly string[];
    /** 表示中の手順での、いまの局面の位置。 */
    currentPly: number;
    buildGraph: () => StudyEvalGraphData;
    displayLayerLabel: string | null;
    onPrimaryChange: (series: StudyGraphSeries) => void;
    run: StudyAnalysisRunState;
    isMobile: boolean;
    isWide: boolean;
    /** スマートフォンでグラフに使える場所の高さ。 */
    mobileSlotHeight: number | null;
    compactDesktop?: boolean;
    /** PC の見出しに出す、先手・後手ごとの悪手・疑問手の件数。 */
    counts?: ReactNode;
    /** スマートフォンの見出しに出す「解き直す」。PC では件数の欄に含める。 */
    mobileRetryButton?: ReactNode;
    onPlySelect: (ply: number) => void;
}): ReactElement {
    const [graphOpen, setGraphOpen] = useState(false);
    const lowPhone = useMediaQuery("(max-height: 600px)") && isMobile;
    const selectPly = (ply: number) => {
        if (compactDesktop) setGraphOpen(false);
        onPlySelect(ply);
    };
    // 閉じている間は主系列の集計も、比較する AI ごとの手順の走査も行わない。
    const graph = !compactDesktop || graphOpen ? buildGraph() : null;
    const desktopHeader = graph && (
        <DesktopGraphHeader
            selected={selected}
            graph={graph}
            hasResults={graph.hasAnalysis}
            analysisLabel={
                displayLayerLabel !== null
                    ? t("study.evalGraph.analysisWithLayerLabel", {
                          layer: displayLayerLabel,
                      })
                    : t("study.evalGraph.analysisLabel")
            }
            onPrimaryChange={onPrimaryChange}
            run={run}
            counts={selected.length > 1 ? undefined : counts}
            isWide={isWide}
            showRun={!compactDesktop}
        />
    );
    const plot = graph && (
        <div className="relative">
            <EvalGraph
                compact
                primaryColor={selected.length > 1 ? selected[0].color : undefined}
                additionalHistories={selected.slice(1).map((ai) => ({
                    key: ai.key,
                    color: ai.color ?? "currentColor",
                    history: line.map((id, ply) => {
                        const result = ai.results.get(id)?.result;
                        const score = result
                            ? studyScoreToKifuEval(studyBestCandidate(result)?.score ?? null)
                            : null;
                        return {
                            ply,
                            evalCp: score?.scoreCp ?? null,
                            evalMate: score?.scoreMate ?? null,
                        };
                    }),
                }))}
                evalHistory={graph.history}
                secondaryHistory={graph.secondaryHistory}
                // PC は見出しの切り替えに破線の見本があるので、凡例には破線を出さない。
                secondaryLabel={
                    !isMobile
                        ? undefined
                        : graph.primary === "analysis"
                          ? t("study.moveList.recordedValueLabel")
                          : (displayLayerLabel ?? t("study.evalGraph.analysisLabel"))
                }
                currentPly={currentPly}
                height={isMobile ? mobilePlotHeight(mobileSlotHeight, lowPhone) : 96}
                onPlySelect={selectPly}
                markers={graph.markers}
                onMarkerSelect={(marker) => selectPly(marker.ply)}
            />
        </div>
    );
    // 低い 2 列画面では、解析結果の有無にかかわらず 1 行。グラフを開いても棋譜欄を押し下げない。
    if (compactDesktop) {
        const heading = t("study.evalGraph.heading");
        return (
            <section
                aria-label={heading}
                className={cn(
                    cardVariants({ variant: "wafuu", elevation: "raised" }),
                    "flex h-11 items-center justify-between gap-2 px-3",
                )}
            >
                <Popover open={graphOpen} onOpenChange={setGraphOpen}>
                    <PopoverTrigger
                        data-study-graph-trigger
                        className="flex min-w-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                        <EvalChartIcon className="h-4 w-4 shrink-0" />
                        <span className="truncate">{heading}</span>
                        <ChevronIcon expanded={graphOpen} />
                    </PopoverTrigger>
                    <PopoverContent
                        align="start"
                        aria-label={heading}
                        className="w-80 max-w-[calc(100vw-2rem)] space-y-1 p-3"
                    >
                        {desktopHeader}
                        {plot}
                    </PopoverContent>
                </Popover>
                <StudyDesktopAnalysisAction run={run} compact />
            </section>
        );
    }
    return (
        <section
            aria-label={t("study.evalGraph.heading")}
            className={cn(
                cardVariants({ variant: "wafuu", elevation: "raised" }),
                "flex flex-col",
                lowPhone ? "px-2 py-0.5" : isMobile ? "gap-1 px-2 py-1" : "gap-1 px-3 py-2",
            )}
        >
            {isMobile && graph ? (
                <MobileGraphHeader
                    doc={doc}
                    currentNode={currentNode}
                    graph={graph}
                    analysisLabel={displayLayerLabel ?? t("study.evalGraph.analysisLabel")}
                    run={run}
                    retryButton={mobileRetryButton}
                />
            ) : (
                desktopHeader
            )}
            {plot}
        </section>
    );
}
