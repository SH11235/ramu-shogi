import {
    compareStudyAnalysisPriority,
    type KifuNode,
    type StudyCandidate,
    type StudyScore,
    type StudySource,
} from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t, tRich } from "@shogi/i18n";
import type { FocusEvent, ReactElement, ReactNode } from "react";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { convertPvToDisplay } from "../../notation/moveDisplay";
import { Button } from "../button";
import { cardVariants } from "../card";
import { RamRunningIcon } from "../ram-running-icon";
import type { ShogiBoardArrow, ShogiBoardArrowEmphasis } from "../shogi-board-arrows";
import { useMoveDisplayNotation } from "../shogi-match/hooks/useMoveNotation";
import { Tooltip, TooltipContent, TooltipTrigger } from "../tooltip";
import { StudyArrowSwatch } from "./StudyArrowSwatch";
import { StudyIconButton } from "./StudyIconButton";
import { AddBranchIcon, AnalyzeIcon, BranchIcon, CheckIcon, PlayIcon } from "./StudyIcons";
import {
    StudyMateResult,
    studyMateProgressText,
    studyShortestProgressText,
} from "./StudyMateSection";
import type { StudyReadKind } from "./StudyReadModeGroup";
import { StudyRetryButton } from "./StudyVerdictCounts";
import type { StudyCandidatesEmpty } from "./studyCandidatesEmpty";
import { visibleStudyPv } from "./studyPassVisibility";
import {
    formatStudyElapsed,
    formatStudyNodes,
    formatStudyNps,
    isStudyCandidateStale,
    type StudyLastLive,
    studyElapsedAt,
    studyReadingDepth,
    studyReadingNodes,
    studyReadingNps,
    useStudyReadingClock,
} from "./studyReadingProgress";
import {
    formatStudyScore,
    isSameStudyAi,
    isStudySolved,
    type StudyPositionResult,
    studyBestCandidate,
    studyFirstMoveLabel,
    studyScoreSide,
    unbrokenMoveText,
} from "./studyView";
import {
    hasStudyLiveStarted,
    isStudyAutoReadLayer,
    type StudyLiveSearch,
    studyLayerAiName,
} from "./useStudyAnalysis";
import type { StudyMateState, StudyShortestState } from "./useStudyMate";

/** 読み筋を盤で見る・変化として足すときに渡す内容。 */
export interface StudyPvRequest {
    /** 読み筋の始まる局面のノード。 */
    nodeId: string;
    pv: string[];
    score: StudyScore | null;
}

/**
 * 別の局面で動いている解析・詰み探索。この局面からは見えないので、何がどこで動いているかと、
 * その局面へ戻る・止める手段を出す。
 */
export type StudyElsewhereActivity =
    | {
          kind: "deep";
          /** 解析している局面の短い表記（例: `12手目`）。 */
          positionLabel: string;
          /** 指し手まで含めた表記（例: `12手目 ☗7六歩`）。マウスを載せると出す。 */
          positionTitle: string;
          live: StudyLiveSearch;
          onGo: () => void;
          onStop: () => void;
      }
    | {
          kind: "mate";
          positionLabel: string;
          positionTitle: string;
          state: StudyMateState | undefined;
          /** 最短手順を求めているときの途中経過。 */
          shortest?: StudyShortestState;
          onGo: () => void;
          onStop: () => void;
      }
    | {
          kind: "full";
          progress: { completed: number; total: number } | null;
          onStop: () => void;
      }
    | {
          /** 別の局面で動いていたものが終わった（局面を移る・閉じるまで残す）。 */
          kind: "finished";
          what: "deep" | "mate" | "shortest" | "full";
          /** 全体の解析では null。 */
          position: { positionLabel: string; positionTitle: string; onGo: () => void } | null;
          /** 全体の解析で見つかった悪手・疑問手を解き直す。解ける手が無ければ渡さない。 */
          retry?: { retrying: boolean; onRetry: () => void };
          onDismiss: () => void;
      };

/** ある局面の候補手のまとまり。 */
interface StudyCandidatesPanelProps {
    treeRequest?: { enabled: boolean; toggle: () => void };
    visibleMainLine?: ReadonlySet<string> | null;
    /** いま見ている局面のノード。 */
    node: KifuNode;
    /** いま見ている局面の解析結果。無ければ null。 */
    positionResult: StudyPositionResult | null;
    /** いま見ている手に棋譜から付いていた評価値・読み筋（対局時の評価値）。 */
    source: StudySource | null;
    analysisMode: "full" | "deep" | null;
    isPreparing: boolean;
    /** この局面を深く解析している途中経過。別の局面を解析中・解析していなければ undefined。 */
    live: StudyLiveSearch | undefined;
    showLivePreview: boolean;
    /** 読み方の「読む」を選んでいる（局面を移るまで読み続けるので、止めるボタンも残りの時間も出さない）。 */
    autoAnalyze?: { enabled: boolean };
    /** 盤に出している候補の矢印。同じ手から始まる行にだけ、見本の矢印を添える。 */
    boardArrows?: ReadonlyArray<{ usi: string; arrow: ShogiBoardArrow }>;
    /**
     * 「読む」がこの局面を読み始めるところ（前の局面の読みを止めている間など）。局面の帯と同じく、
     * まだ解析していないとは出さない。
     */
    readingSoon?: boolean;
    /**
     * 読み方の「停止」を選んでいる。この局面の読みを止めたら、止めた時点の読みの行と見出しを残す（局面を
     * 移るまで）。
     */
    readingStopped?: boolean;
    /** いま見ている局面の最後の読み（`useStudyLastLive`）。止めたあとに残す見出しと行に使う。 */
    lastLive?: StudyLastLive<StudyLiveSearch> | null;
    /** 合法手が指定の候補手数より少ないとき、段の読み終わりを判定するために使う。 */
    rootMoveCount?: number | null;
    /**
     * 欄のいちばん上に置く、局面の帯と読み方のグループ（PC）。スマートフォンは局面の移動の下に置くので
     * 渡さない。
     */
    band?: ReactNode;
    onCancel: () => void;
    onDisabledReason: (reason: string) => void;
    onPreviewPv: (request: StudyPvRequest) => void;
    onAddPvAsVariation?: (request: StudyPvRequest) => void;
    /** フォーカスのある候補手の行が、代わりの行も無く消えたとき。 */
    onRowFocusLost?: () => void;
    /** 詰み探索。使えないエンジンでは渡さない。 */
    mate?: {
        /** この局面の結果（調べていなければ undefined）。 */
        state: StudyMateState | undefined;
        /** この局面に至った手の表記。開始局面は null。 */
        moveLabel: string | null;
        /** この局面の最短手順の操作と結果。 */
        shortest: {
            state: StudyShortestState | undefined;
            onStart: () => void;
            onStop: () => void;
        };
    };
    /** 別の局面で動いている解析・詰み探索（無ければ undefined）。 */
    elsewhere?: StudyElsewhereActivity;
    /** 選んでいる読み方。欄の本体には、選んでいる方の答え（候補手か詰みの結果）だけを出す。 */
    readKind?: StudyReadKind;
    /** 開いている局面の詰みを、これから自動で読むか。始まるまでの間に候補手を挟まないために使う。 */
    mateStarting?: boolean;
    /** 先に場所を取っておく候補手の行の数（設定の候補手の数）。 */
    rowCount?: number;
    /** 棋譜の値を持つ手がノートにある。値の無い手でも、その行の場所を空けておく。 */
    reservesSource?: boolean;
    /** 棋譜の値を、一覧の後ろの段でなく見出しの右端に出す（低い窓で 3 本目の候補手を隠さない）。 */
    sourceInHeader?: boolean;
    /** 出す答えが無いときの文と操作。 */
    empty?: StudyCandidatesEmpty;
    /** 盤と同じ画面に候補手を何行も見せるため、欄の余白を詰める（スマートフォン）。 */
    compact?: boolean;
    /** 欄の下に別の欄が続く並びで、答えの長さや知らせの出入りで欄の高さを変えない。 */
    fixedHeight?: boolean;
    /** 背の低い 2 列画面で、候補手が届いても棋譜を押し下げない。 */
    scrollable?: boolean;
    className?: string;
}

const sideClass = (side: "sente" | "gote" | null): string =>
    side === "sente" ? "text-wafuu-shu" : side === "gote" ? "text-wafuu-ai" : "text-wafuu-sumi";

function resultNote({ layer, result }: StudyPositionResult): string {
    const source = (
        layer.spec.version === 2
            ? result.request?.mode === "read"
            : isStudyAutoReadLayer(layer)
    )
        ? t("study.candidates.readSourceLabel")
        : t("study.candidates.fullRunSourceLabel");
    return [
        studyLayerAiName(layer),
        isStudySolved(studyBestCandidate(result))
            ? t("study.candidates.resultSourceSolvedLabel", { source })
            : t("study.candidates.resultSourceLabel", { source, depth: result.depth }),
        ...(result.timeMs != null
            ? [t("study.readingProgress.secondsLabel", { count: Math.round(result.timeMs / 1000) })]
            : []),
        ...(result.nodes != null ? [formatStudyNodes(result.nodes)] : []),
    ].join(t("study.readingProgress.statSeparator"));
}

/** 別の局面で読んでいるときの「・1 分 23 秒」。 */
function ElsewhereReadingClock({ live }: { live: StudyLiveSearch }): string | null {
    const elapsedMs = useStudyReadingClock(live, true);
    return elapsedMs === null
        ? null
        : t("study.candidates.elsewhereElapsedLabel", { elapsed: formatStudyElapsed(elapsedMs) });
}

/** 何を読んでいるかと進み具合の 1 行（収まらない分は省き、全文はマウスを載せると出す）。 */
function ReadingHeader({
    live,
    stopped,
    solved,
    elapsedMs,
    rootMoveCount,
    recordLabel = null,
}: {
    /** 読み始める前（AI の準備中）は null。 */
    live: StudyLiveSearch | null;
    stopped: boolean;
    /** 今の読みの最善手が、詰みまで読み切ったもの。 */
    solved: boolean;
    elapsedMs: number | null;
    rootMoveCount: number | null;
    /**
     * 下に今の読みではなく記録の候補手を並べているときの、その記録の呼び名。見出しの頭に出し、進み具合と
     * 別の読みの値だと分かるようにする。
     */
    recordLabel?: string | null;
}): ReactElement {
    const started = live !== null && hasStudyLiveStarted(live);
    const headingId = useId();
    const depth = live && started ? studyReadingDepth(live, rootMoveCount) : null;
    const nodes = live ? studyReadingNodes(live) : null;
    const nps = live && !stopped ? studyReadingNps(live) : null;
    const what = !started
        ? t("study.candidates.preparingLabel")
        : solved
          ? t("study.candidates.readingSolvedLabel")
          : stopped
            ? depth === null
                ? t("study.candidates.stoppedLabel")
                : t("study.candidates.stoppedAtDepthLabel", { depth })
            : depth === null
              ? t("study.candidates.readingLabel")
              : t("study.candidates.readingDepthLabel", { depth });
    const text = [
        ...(recordLabel !== null ? [recordLabel] : []),
        what,
        ...(elapsedMs !== null ? [formatStudyElapsed(elapsedMs)] : []),
        ...(nodes !== null ? [formatStudyNodes(nodes)] : []),
        ...(nps !== null ? [formatStudyNps(nps)] : []),
    ].join(t("study.readingProgress.statSeparator"));
    // 毎秒変わるので、読み上げの領域にはしない（読み続ける間ずっと読み上げられてしまう）。今の読みで
    // あることは、帯で走るラムで分かる。
    return (
        <section aria-labelledby={headingId} className="flex min-w-0 tabular-nums">
            <p className="truncate text-wafuu-sumi" title={text}>
                <span id={headingId} className="sr-only">
                    {t("study.candidates.liveReadingLabel")}
                </span>
                {text}
            </p>
        </section>
    );
}

/**
 * 別の局面で動いているもの・終わったものの 1 行。終わっても行を消さずに知らせに替えるので、裏の
 * 解析が終わった瞬間に下の候補手が動かない。1 行に収めるため、局面の表記だけを省略し、何をして
 * いるか・残りの時間は省略しない。
 */
function ElsewhereActivityLine({ activity }: { activity: StudyElsewhereActivity }): ReactElement {
    if (activity.kind === "finished") {
        const { position } = activity;
        const values = {
            position: position?.positionLabel ?? "",
            positionLabel: (chunks: ReactNode[]) => (
                <span key="position" className="truncate">
                    {chunks}
                </span>
            ),
            status: (chunks: ReactNode[]) => (
                <span key="status" className="shrink-0">
                    {chunks}
                </span>
            ),
        };
        return (
            <div className="flex h-8 items-center gap-1 rounded-md bg-muted/40 pl-2 pr-0.5 text-xs text-wafuu-sumi-light">
                <output
                    aria-live="polite"
                    className="flex min-w-0 flex-1 whitespace-nowrap"
                    title={position?.positionTitle}
                >
                    {activity.what === "full" ? (
                        <span className="truncate">
                            {t("study.candidates.fullRunFinishedNotice")}
                        </span>
                    ) : (
                        tRich<"study.candidates.elsewhereFinishedNotice", ReactElement>(
                            "study.candidates.elsewhereFinishedNotice",
                            {
                                ...values,
                                kind: activity.what,
                            },
                        )
                    )}
                </output>
                {activity.retry && <StudyRetryButton {...activity.retry} fullLabel />}
                {position && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 shrink-0 px-2 text-xs"
                        onClick={position.onGo}
                    >
                        {t("study.candidates.goToPositionButton")}
                    </Button>
                )}
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={t("study.candidates.dismissNoticeButton")}
                    className="h-7 w-7 shrink-0 p-0 text-xs"
                    onClick={activity.onDismiss}
                >
                    ×
                </Button>
            </div>
        );
    }
    const fullProgress = activity.kind === "full" ? activity.progress : null;
    const mateStatus =
        activity.kind === "mate"
            ? activity.shortest?.status === "running"
                ? studyShortestProgressText(activity.shortest, { short: true })
                : activity.state?.status === "running"
                  ? studyMateProgressText(activity.state, { short: true })
                  : t("study.candidates.checkingMateLabel")
            : "";
    const status =
        activity.kind === "full" ? (
            <span className="shrink-0">
                {fullProgress
                    ? t("study.candidates.fullRunProgressLabel", {
                          completed: fullProgress.completed,
                          total: fullProgress.total,
                      })
                    : t("study.candidates.fullRunActiveLabel")}
            </span>
        ) : (
            tRich<"study.candidates.elsewhereProgressLabel", ReactElement>(
                "study.candidates.elsewhereProgressLabel",
                {
                    position: activity.positionLabel,
                    kind: activity.kind,
                    mateStatus,
                    positionLabel: (chunks) => (
                        <span key="position" className="truncate">
                            {chunks}
                        </span>
                    ),
                    status: (chunks) => (
                        <span key="status" className="shrink-0">
                            {chunks}
                        </span>
                    ),
                },
            )
        );
    return (
        <div className="flex h-8 items-center gap-1 rounded-md bg-muted/40 pl-1 pr-0.5 text-xs text-wafuu-sumi-light">
            <RamRunningIcon />
            <output
                aria-live="polite"
                className="flex min-w-0 whitespace-nowrap tabular-nums"
                title={activity.kind === "full" ? undefined : activity.positionTitle}
            >
                {status}
            </output>
            {/* 時間は毎秒変わるので、読み上げの領域の外に置く。 */}
            <span className="flex-1 whitespace-nowrap tabular-nums">
                {activity.kind === "deep" && <ElsewhereReadingClock live={activity.live} />}
            </span>
            {activity.kind !== "full" && (
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 shrink-0 px-2 text-xs"
                    onClick={activity.onGo}
                >
                    {t("study.candidates.goToPositionButton")}
                </Button>
            )}
            <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 shrink-0 px-2 text-xs"
                onClick={activity.onStop}
            >
                {t("study.candidates.stopButton")}
            </Button>
        </div>
    );
}

const PV_WALK_ACTION = { usageAction: "study.pv_walk" };

function StudyPvAction({
    label,
    icon,
    hiddenPass,
    onDisabledReason,
    onClick,
    "data-usage-action": usageAction,
}: {
    label: string;
    icon?: ReactElement;
    hiddenPass: boolean;
    onDisabledReason: (reason: string) => void;
    onClick: () => void;
    "data-usage-action": string | undefined;
}): ReactElement {
    const reasonId = useId();
    const description = hiddenPass ? reasonId : undefined;
    const button = icon ? (
        <StudyIconButton
            data-usage-action={usageAction}
            label={label}
            disabled={hiddenPass}
            aria-describedby={description}
            onClick={onClick}
        >
            {icon}
        </StudyIconButton>
    ) : (
        <button
            data-usage-action={usageAction}
            type="button"
            disabled={hiddenPass}
            aria-describedby={description}
            onClick={onClick}
            className="rounded-sm text-wafuu-ai underline underline-offset-2 hover:text-wafuu-ai-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:text-wafuu-sumi-light disabled:no-underline"
        >
            {label}
        </button>
    );
    if (!hiddenPass) return button;
    const reason = t("study.candidates.hiddenPassReason", { label });
    return (
        <span className="relative inline-flex">
            {button}
            <span id={reasonId} className="sr-only">
                {reason}
            </span>
            <Tooltip>
                <TooltipTrigger asChild>
                    <button
                        type="button"
                        aria-label={t("study.candidates.disabledReasonButton", { label })}
                        onClick={() => onDisabledReason(reason)}
                        aria-describedby={reasonId}
                        className="absolute inset-0 cursor-help rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    />
                </TooltipTrigger>
                <TooltipContent>{reason}</TooltipContent>
            </Tooltip>
        </span>
    );
}

/** 候補手の 1 行の高さ。届いた読み筋の長さで行を伸び縮みさせず、まだ届いていない行の場所も同じ高さで取る。 */
const candidateRowClass = (compact: boolean): string =>
    compact ? "h-[3.6875rem] py-0.5" : "h-[3.875rem] py-1 [@media(max-height:700px)]:h-[2.875rem]";

function CandidateRow({
    node,
    candidate,
    visibleMainLine,
    inProgress = false,
    arrowEmphasis,
    stale = false,
    onDisabledReason,
    onPreviewPv,
    onAddPvAsVariation,
    compact = false,
}: {
    node: KifuNode;
    candidate: StudyCandidate;
    visibleMainLine: ReadonlySet<string> | null;
    /** 前の段の値のまま残っている候補（薄く出し、深さに「（前の段）」を添える）。 */
    stale?: boolean;
    /** 盤に矢印を出している候補なら、その太さ・濃さ（行に同じ見た目の小さな矢印を添える）。 */
    arrowEmphasis?: ShogiBoardArrowEmphasis;
    /** ボタンの読み上げで、どの局面の候補かを区別するための言葉。 */
    inProgress?: boolean;
    onDisabledReason: (reason: string) => void;
    onPreviewPv: (request: StudyPvRequest) => void;
    onAddPvAsVariation?: (request: StudyPvRequest) => void;
    compact?: boolean;
}): ReactElement {
    const pv = visibleStudyPv(node.id, candidate.pv, visibleMainLine);
    const hiddenPass = candidate.pv.length > 0 && pv.length === 0;
    const notation = useMoveDisplayNotation();
    const display = convertPvToDisplay(pv, node.positionAfter, notation);
    const [, ...rest] = display;
    const hasPv = display.length > 0;
    // 最初の手は、棋譜と同じ表記にする（直前の手と同じマスなら「同」）。
    const firstLabel = studyFirstMoveLabel(node, pv, notation);
    const origin = firstLabel?.match(/\(\d\d\)$/)?.[0];
    const request: StudyPvRequest = { nodeId: node.id, pv, score: candidate.score };
    const restText = rest.map(unbrokenMoveText).join(" ");
    const move = origin ? firstLabel?.slice(0, -origin.length) : firstLabel;
    const side = move?.match(/^[☗☖]/)?.[0];
    const mate = candidate.score?.kind === "mate" ? candidate.score : null;
    return (
        <li
            data-candidate-rank={candidate.rank}
            className={cn(
                "flex items-baseline gap-2 rounded-md px-1 transition-opacity motion-reduce:transition-none",
                candidateRowClass(compact),
                stale && "opacity-55",
            )}
        >
            <span className="w-4 shrink-0 text-center font-mono text-xs tabular-nums text-wafuu-sumi-light">
                {candidate.rank}
            </span>
            <div className="@container/line flex min-w-0 flex-1 flex-col gap-0.5">
                <div className="flex min-w-0 items-baseline gap-x-1.5">
                    {/* 見本の有無で指し手が動かないよう、出さない行でも場所を取る。 */}
                    <span className="flex w-5 shrink-0 self-center">
                        {arrowEmphasis && (
                            <StudyArrowSwatch
                                emphasis={arrowEmphasis}
                                side={node.positionAfter.turn}
                            />
                        )}
                    </span>
                    {/* 1 段に入らないときは、折り返した移動元を高さで隠し、移動先と「成」までを残す。
                        いちばん狭い欄では、どの候補も同じ手番の印と、移動元を省いて、評価値の位置を揃える。 */}
                    <span
                        className="flex h-5 min-w-0 flex-wrap overflow-hidden text-sm font-medium text-wafuu-sumi"
                        title={firstLabel ?? undefined}
                    >
                        <span className="max-w-full truncate">
                            {side && <span className="@max-[8.75rem]/line:sr-only">{side}</span>}
                            {move ? move.slice(side?.length) : t("study.candidates.noPvLabel")}
                        </span>
                        {origin && <span className="@max-[8.75rem]/line:sr-only">{origin}</span>}
                    </span>
                    <span
                        className={cn(
                            "shrink-0 whitespace-nowrap font-mono text-sm tabular-nums",
                            sideClass(studyScoreSide(candidate.score)),
                        )}
                    >
                        {mate ? (
                            <>
                                <span className="@max-[12rem]/line:sr-only">
                                    {formatStudyScore(mate)}
                                </span>
                                <span aria-hidden="true" className="@[12rem]/line:hidden">
                                    {t("study.positionBand.shortMateScore", {
                                        winner: mate.winner,
                                        plies: String(mate.plies || ""),
                                    })}
                                </span>
                            </>
                        ) : (
                            formatStudyScore(candidate.score)
                        )}
                    </span>
                </div>
                {/* 深さは読み筋の頭に置き、手と評価値の段を狭い欄でも折り返さない。途中で止めた読みでは
                    候補ごとに深さが違うことがあるので、どの候補にも添える。 */}
                <p
                    className={cn(
                        "line-clamp-2 text-xs text-wafuu-sumi-light",
                        !compact && "[@media(max-height:700px)]:line-clamp-1",
                    )}
                >
                    <span className="whitespace-nowrap">
                        {stale
                            ? t("study.candidates.previousDepthLabelWithDepth", {
                                  depth: candidate.depth,
                              })
                            : isStudySolved(candidate)
                              ? t("study.candidates.solvedLabel")
                              : t("study.candidates.depthLabel", { depth: candidate.depth })}
                    </span>
                    {rest.length > 0 && ` ${restText}`}
                </p>
            </div>
            {(hasPv || hiddenPass) && (
                <div className="flex shrink-0 items-center self-start">
                    <StudyPvAction
                        data-usage-action={PV_WALK_ACTION.usageAction}
                        label={t("study.candidates.previewCandidateButton", {
                            stage: inProgress ? "live" : "recorded",
                            rank: candidate.rank,
                        })}
                        onDisabledReason={onDisabledReason}
                        hiddenPass={hiddenPass}
                        onClick={() => onPreviewPv(request)}
                        icon={<PlayIcon />}
                    />
                    {onAddPvAsVariation && (
                        <StudyPvAction
                            // 足したことは、確認のダイアログで決めたときに記録する。
                            data-usage-action={undefined}
                            label={t("study.candidates.addCandidateButton", {
                                stage: inProgress ? "live" : "recorded",
                                rank: candidate.rank,
                            })}
                            onDisabledReason={onDisabledReason}
                            hiddenPass={hiddenPass}
                            onClick={() => onAddPvAsVariation(request)}
                            icon={<AddBranchIcon />}
                        />
                    )}
                </div>
            )}
        </li>
    );
}

/** 途中の候補と記録の候補が入れ替わってフォーカスのある行が消えたら、同じ順位の行へ移す。 */
function useCandidateFocus(nodeId: string, onLost: (() => void) | undefined) {
    const panelRef = useRef<HTMLElement>(null);
    const focused = useRef<{
        button: HTMLElement;
        nodeId: string;
        rank: string;
        index: number;
    } | null>(null);
    useLayoutEffect(() => {
        const lost = focused.current;
        if (!lost || lost.button.isConnected) return;
        focused.current = null;
        const active = document.activeElement;
        if (lost.nodeId !== nodeId || (active && active !== document.body)) return;
        const next = panelRef.current?.querySelectorAll<HTMLElement>(
            `[data-candidate-rank="${lost.rank}"] button`,
        )[lost.index];
        next?.focus({ preventScroll: true });
        if (!next || document.activeElement !== next) onLost?.();
    });
    const onFocus = ({ target: button }: FocusEvent<HTMLElement>): void => {
        const row = button.closest<HTMLElement>("[data-candidate-rank]");
        focused.current = row
            ? {
                  button,
                  nodeId,
                  rank: row.dataset.candidateRank ?? "",
                  index: Array.from<HTMLElement>(row.querySelectorAll("button")).indexOf(button),
              }
            : null;
    };
    const onBlur = (): void => {
        focused.current = null;
    };
    return { ref: panelRef, onFocus, onBlur };
}

export function StudyCandidatesPanel({
    treeRequest,
    node,
    visibleMainLine = null,
    positionResult,
    source,
    analysisMode,
    isPreparing,
    live,
    showLivePreview,
    autoAnalyze,
    boardArrows = [],
    readingSoon = false,
    readingStopped = false,
    lastLive = null,
    rootMoveCount = null,
    band,
    onCancel,
    onDisabledReason,
    onPreviewPv,
    onAddPvAsVariation,
    onRowFocusLost,
    mate,
    elsewhere,
    readKind = "read",
    mateStarting = false,
    rowCount = 1,
    reservesSource = false,
    sourceInHeader = false,
    empty,
    compact = false,
    fixedHeight = false,
    scrollable = false,
    className,
}: StudyCandidatesPanelProps): ReactElement {
    const candidateFocus = useCandidateFocus(node.id, onRowFocusLost);
    const autoOn = autoAnalyze?.enabled ?? false;
    const isDeepHere = live !== undefined;
    /**
     * 「読む」を入れてから、この局面の読みが始まるまで（AI の読み込みなど）。止まって見えないよう、
     * ラムを走らせ、今の読みの枠を先に出す。
     */
    const autoPreparing = readingSoon && !isDeepHere;
    /** 「止める」を押した読み（読み始めた時刻で見分ける）。 */
    const [stopRequested, setStopRequested] = useState<{
        nodeId: string;
        startedAt: number | null;
    } | null>(null);
    const lastRead = lastLive?.live.nodeId === node.id ? lastLive.live : null;
    const stoppedLive =
        !live &&
        !autoPreparing &&
        lastRead !== null &&
        hasStudyLiveStarted(lastRead) &&
        (readingStopped ||
            (stopRequested?.nodeId === lastRead.nodeId &&
                stopRequested.startedAt === lastRead.startedAt))
            ? lastRead
            : null;
    // 止めた読みの行は、保存した結果が同じ探索のものなら、そちらを出す（写す間隔の間に届いた本も入る）。
    const stoppedRunId = stoppedLive?.runId ?? stoppedLive?.preview?.runId;
    const savedStopped =
        positionResult?.result.runId === stoppedRunId ? positionResult?.result : null;
    const stoppedView =
        stoppedLive &&
        savedStopped &&
        (!stoppedLive.preview ||
            compareStudyAnalysisPriority(savedStopped, stoppedLive.preview) >= 0)
            ? { ...stoppedLive, preview: savedStopped }
            : stoppedLive;
    const active = live ?? stoppedView;
    const showLiveCandidates =
        !!active?.preview &&
        (live
            ? showLivePreview
            : !positionResult ||
              (active.layer && !isSameStudyAi(active.layer, positionResult.layer)) ||
              compareStudyAnalysisPriority(active.preview, positionResult.result) >= 0);
    const shownLive = active ?? undefined;
    // 止めたら、画面の時計をその値のまま残す（欄を付け直したときは、止めた時刻から求め直す）。
    const shownClockMs = useStudyReadingClock(live ?? stoppedLive, live !== undefined);
    const elapsedMs =
        shownClockMs ??
        (stoppedLive ? studyElapsedAt(stoppedLive, lastLive?.endedAt ?? Date.now()) : null);
    // 別の局面の深い解析・詰み探索は、押せばそれを止めて切り替える。全体の解析の途中だけは始めない。
    const startDisabled = isPreparing || analysisMode === "full";
    const sourcePv = visibleStudyPv(node.id, source?.pv ?? [], visibleMainLine);
    const sourceText = formatStudyScore(source?.score);
    const hasSource = source && (sourceText !== "" || (source.pv?.length ?? 0) > 0);
    const shownResult =
        shownLive && showLiveCandidates ? shownLive.preview : (positionResult?.result ?? null);
    const isLiveResult = showLiveCandidates && !!shownLive;
    const arrowEmphasisOf = ({ pv }: StudyCandidate): ShogiBoardArrowEmphasis | undefined =>
        boardArrows.find(({ usi }) => usi === pv[0])?.arrow.emphasis;

    // 候補手の数を変えた直後や別の設定の記録では、設定より多い本数が並ぶ。合法手の少ない局面では、
    // 届くことのない行の場所を空けない。
    const shownCount = shownResult?.candidates.length ?? 0;
    const slotCount = Math.max(
        1,
        shownCount,
        Math.min(rowCount, rootMoveCount ?? Number.POSITIVE_INFINITY),
    );
    const headerClass = cn(
        "flex shrink-0 items-center gap-2 px-1 text-xs text-wafuu-sumi-light",
        compact || sourceInHeader ? "h-6" : "h-7",
    );
    const sourceValue = hasSource && (
        <>
            <span title={t("study.moveList.recordedValueDescription")}>
                {t("study.moveList.recordedValueLabel")}
            </span>
            {sourceText !== "" && (
                <span
                    className={cn(
                        "font-mono tabular-nums",
                        sideClass(studyScoreSide(source.score)),
                    )}
                >
                    {sourceText}
                </span>
            )}
            {source.pv && source.pv.length > 0 && (
                <StudyPvAction
                    data-usage-action={PV_WALK_ACTION.usageAction}
                    label={t("study.moveList.viewRecordedLineButton")}
                    icon={compact || sourceInHeader ? <PlayIcon /> : undefined}
                    onDisabledReason={onDisabledReason}
                    hiddenPass={sourcePv.length === 0}
                    onClick={() =>
                        onPreviewPv({ nodeId: node.id, pv: sourcePv, score: source.score })
                    }
                />
            )}
        </>
    );
    // 低い欄では、一覧の後ろに置くと候補手か棋譜の値のどちらかが隠れるので、見出しの右端に出す。
    const headerSource = (compact || sourceInHeader) && sourceValue && (
        <div className="-my-2 ml-auto flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap">
            {sourceValue}
        </div>
    );
    const recordLabel = (): string | null => {
        if (isLiveResult || !positionResult) return null;
        return isStudySolved(studyBestCandidate(positionResult.result))
            ? t("study.candidates.recordedSolvedListLabel")
            : t("study.candidates.recordedListLabel", { depth: positionResult.result.depth });
    };
    const recordNote = positionResult ? resultNote(positionResult) : null;
    const header =
        shownLive || autoPreparing ? (
            <>
                <div className="min-w-0 flex-1">
                    <ReadingHeader
                        live={shownLive ?? null}
                        stopped={shownLive !== undefined && live === undefined}
                        solved={isStudySolved(
                            shownLive?.preview ? studyBestCandidate(shownLive.preview) : null,
                        )}
                        elapsedMs={shownLive ? elapsedMs : null}
                        rootMoveCount={rootMoveCount}
                        recordLabel={recordLabel()}
                    />
                </div>
                {/* 読み方の「読む」でない読みは、ここで止める。読む・パスの間は「停止」で止める。 */}
                {live && !autoOn && (
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        // 出入りで見出しの高さを変えない。
                        className="-my-1 h-7 shrink-0 px-2 text-xs"
                        onClick={() => {
                            setStopRequested({ nodeId: live.nodeId, startedAt: live.startedAt });
                            onCancel();
                        }}
                    >
                        {t("study.candidates.stopButton")}
                    </Button>
                )}
            </>
        ) : (
            recordNote !== null && (
                // 1 行に収まらないときは省略し、全文はマウスを載せると見られるようにする。
                <p className="min-w-0 truncate" title={recordNote}>
                    {recordNote}
                </p>
            )
        );
    const emptyView = empty && (
        <div className="flex flex-col items-start gap-2 px-1 py-1">
            <p className="text-xs text-wafuu-sumi-light">{empty.text}</p>
            {empty.start && (
                <Button
                    data-usage-action="study.full_analysis_open"
                    type="button"
                    variant="outline"
                    className="h-10 gap-1 px-3 text-sm"
                    id={empty.start.id}
                    onClick={empty.start.onOpen}
                    aria-haspopup="dialog"
                >
                    <AnalyzeIcon />
                    {t("study.analysisRun.startButton")}
                </Button>
            )}
        </div>
    );
    // 一覧の後ろに置くと送らないと押せないので、いつも答えの右上に出す。
    const treeToggle = treeRequest && (
        <div className={cn("-my-2 flex h-10 shrink-0 items-center", !headerSource && "ml-auto")}>
            <Button
                data-usage-action="study.tree_read"
                type="button"
                variant="outline"
                size="sm"
                aria-pressed={treeRequest.enabled}
                aria-label={
                    treeRequest.enabled
                        ? t("study.candidates.markedForTreeButton")
                        : t("study.candidates.markForTreeButton")
                }
                title={t("study.candidates.markForTreeButton")}
                className={cn("h-7 gap-1 px-1.5 text-xs", treeRequest.enabled && "bg-secondary")}
                onClick={treeRequest.toggle}
            >
                {treeRequest.enabled ? (
                    <CheckIcon className="h-3.5 w-3.5" />
                ) : (
                    <BranchIcon className="h-3.5 w-3.5" />
                )}
                {!headerSource && t("study.candidates.treeReadShortButton")}
            </Button>
        </div>
    );
    /** 見出しの行の無い答え。印のボタンを、見出しがあるときと同じ右上に添える。 */
    const withTreeToggle = (content: ReactNode): ReactNode =>
        treeToggle ? (
            <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">{content}</div>
                {treeToggle}
            </div>
        ) : (
            content
        );
    // 詰みの結果が無い局面では、保存した候補手を「詰み」を選んだだけで隠さない。
    const showsMateAnswer = readKind === "mate" && (mate?.state !== undefined || mateStarting);
    const answer = showsMateAnswer ? (
        withTreeToggle(
            mate?.state && onAddPvAsVariation ? (
                <StudyMateResult
                    node={node}
                    moveLabel={mate.moveLabel}
                    state={mate.state}
                    allowThreatVariation={visibleMainLine === null}
                    shortest={{ ...mate.shortest, disabled: startDisabled }}
                    onPreviewPv={onPreviewPv}
                    onAddPvAsVariation={onAddPvAsVariation}
                />
            ) : (
                emptyView
            ),
        )
    ) : header || headerSource ? (
        <>
            <div className={headerClass}>
                {header}
                {headerSource}
                {treeToggle}
            </div>
            {!header && emptyView}
            {shownResult && (
                // 今の読みと記録は同じ場所の同じ行に出し、入れ替わっても行を動かさない。
                <ol className="flex flex-col">
                    {shownResult.candidates.map((candidate) => (
                        <CandidateRow
                            compact={compact}
                            key={candidate.rank}
                            node={node}
                            candidate={candidate}
                            visibleMainLine={visibleMainLine}
                            stale={isStudyCandidateStale(shownResult, candidate)}
                            inProgress={isLiveResult}
                            arrowEmphasis={arrowEmphasisOf(candidate)}
                            onDisabledReason={onDisabledReason}
                            onPreviewPv={onPreviewPv}
                            onAddPvAsVariation={onAddPvAsVariation}
                        />
                    ))}
                </ol>
            )}
        </>
    ) : (
        withTreeToggle(emptyView)
    );
    // 見出しと行の場所。読み始め・手を送った直後・詰みの結果の間も、この高さは空けておく。
    const slots = (
        <div aria-hidden="true" className="pointer-events-none invisible">
            <div className={headerClass} />
            {Array.from({ length: slotCount }, (_, index) => index + 1).map((rank) => (
                <div key={rank} data-candidate-slot={rank} className={candidateRowClass(compact)} />
            ))}
        </div>
    );
    const sourceRow = !compact && !sourceInHeader && (hasSource || reservesSource) && (
        <div
            className={cn(
                "flex h-8 shrink-0 items-center gap-2 whitespace-nowrap border-t px-1 pt-1 text-xs text-wafuu-sumi-light",
                hasSource ? "border-border" : "border-transparent",
            )}
        >
            {sourceValue}
        </div>
    );
    // 別の局面の進みと知らせは答えの後ろに置き、出入りで候補手を動かさない。
    const elsewhereLine = elsewhere && (
        <div className="shrink-0">
            <ElsewhereActivityLine activity={elsewhere} />
        </div>
    );
    return (
        <section
            {...candidateFocus}
            aria-label={t("study.candidates.groupLabel")}
            // キーボードでも欄の中を送って読み筋まで見られるようにする。
            tabIndex={scrollable ? 0 : undefined}
            data-kifu-scroll={scrollable ? "" : undefined}
            className={cn(
                cardVariants({ variant: "wafuu", elevation: "raised" }),
                "flex flex-col",
                compact ? "gap-1 px-2 pt-2" : "gap-3 p-3 [@media(max-height:700px)]:gap-2",
                scrollable
                    ? "h-32 overflow-y-auto overscroll-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&>*]:shrink-0"
                    : compact
                      ? "min-h-24"
                      : "min-h-52",
                className,
            )}
        >
            <h2 className="sr-only">{t("study.candidates.groupLabel")}</h2>
            {band && <div className="shrink-0">{band}</div>}
            {/* 置き場所より答えが長いときは、読み方と知らせを残して、答えだけを送る。 */}
            {fixedHeight ? (
                <div className="relative">
                    {slots}
                    <div className="absolute inset-0 flex flex-col gap-1">
                        <div
                            data-study-answer=""
                            className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain"
                        >
                            {answer}
                        </div>
                        {elsewhereLine}
                    </div>
                </div>
            ) : (
                <div
                    data-study-answer=""
                    // 見出しの右端のボタンは見出しより高い。はみ出す分を、送る箱の内側に取る。
                    className="-mt-2 flex min-h-0 flex-col gap-1 overflow-y-auto overflow-x-hidden overscroll-contain pt-2"
                >
                    <div className="grid shrink-0 grid-cols-[minmax(0,1fr)] [&>*]:col-start-1 [&>*]:row-start-1">
                        {slots}
                        <div>{answer}</div>
                    </div>
                </div>
            )}
            {sourceRow}
            {!fixedHeight && elsewhereLine}
        </section>
    );
}
