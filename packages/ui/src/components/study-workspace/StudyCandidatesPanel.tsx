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
import { SECTION_TITLE_CLASS } from "../heading-styles";
import { RamRunningIcon } from "../ram-running-icon";
import type { ShogiBoardArrowEmphasis } from "../shogi-board-arrows";
import { useMoveDisplayNotation } from "../shogi-match/hooks/useMoveNotation";
import { Tooltip, TooltipContent, TooltipTrigger } from "../tooltip";
import { StudyArrowSwatch } from "./StudyArrowSwatch";
import { StudyIconButton } from "./StudyIconButton";
import { AddBranchIcon, PauseIcon, PlayIcon } from "./StudyIcons";
import {
    COMPACT_BUTTON_CLASS,
    StudyMateResult,
    studyMateProgressText,
    studyShortestProgressText,
} from "./StudyMateSection";
import { StudyRetryButton } from "./StudyVerdictCounts";
import { visibleStudyPv } from "./studyPassVisibility";
import { isSameStudyPv } from "./studyPvWalk";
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
    type StudyPositionResult,
    studyCandidateArrowPlan,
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

/** 主の盤でたどっている読み筋と、その何手目にいるか。 */
export interface StudyWalkingPv {
    nodeId: string;
    pv: readonly string[];
    index: number;
    playing: boolean;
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
    /** 盤の矢印（上から `count` 個の候補）。渡さなければスイッチも見本の矢印も出さない。 */
    arrows?: {
        enabled: boolean;
        count: number;
    };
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
    walkingPv?: StudyWalkingPv;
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
    /**
     * 読む操作（「読む」・深く解析など）を候補手の下に置く。狭い画面では、答え（候補手）を
     * 欄の上に出すため。
     */
    controlsLast?: boolean;
    /**
     * 盤と同じ画面に候補手を何行も見せるため、欄の余白を詰め、読みの見出しと、候補手の手・評価値・深さを
     * それぞれ 1 段にする（スマートフォン）。
     */
    compact?: boolean;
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
        t("study.candidates.resultSourceLabel", { source, depth: result.depth }),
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

function ReadingHeader({
    live,
    stopped,
    elapsedMs,
    rootMoveCount,
    singleLine = false,
    recordDepth = null,
}: {
    /** 読み始める前（AI の準備中）は null。 */
    live: StudyLiveSearch | null;
    stopped: boolean;
    elapsedMs: number | null;
    rootMoveCount: number | null;
    /** 何を読んでいるかと進み具合を 1 段に続けて出す（収まらない分は省き、全文はマウスを載せると出す）。 */
    singleLine?: boolean;
    /**
     * `singleLine` の見出しの下に、今の読みではなく記録の候補手を並べているときの、その記録の深さ。
     * 見出しの頭に記録であることを出し、進み具合と別の読みの値だと分かるようにする。
     */
    recordDepth?: number | null;
}): ReactElement {
    const started = live !== null && hasStudyLiveStarted(live);
    const headingId = useId();
    const depth = live && started ? studyReadingDepth(live, rootMoveCount) : null;
    const nodes = live ? studyReadingNodes(live) : null;
    const nps = live && !stopped ? studyReadingNps(live) : null;
    const stats = [
        ...(elapsedMs !== null ? [formatStudyElapsed(elapsedMs)] : []),
        ...(nodes !== null ? [formatStudyNodes(nodes)] : []),
        ...(nps !== null ? [formatStudyNps(nps)] : []),
    ].join(t("study.readingProgress.statSeparator"));
    const what = !started
        ? t("study.candidates.preparingLabel")
        : stopped
          ? depth === null
              ? t("study.candidates.stoppedLabel")
              : t("study.candidates.stoppedAtDepthLabel", { depth })
          : depth === null
            ? t("study.candidates.readingLabel")
            : t("study.candidates.readingDepthLabel", { depth });
    // 毎秒変わるので、読み上げの領域にはしない（読み続ける間ずっと読み上げられてしまう）。今の読みで
    // あることは、帯で走るラムで分かる。
    const heading = (
        <span id={headingId} className="sr-only">
            {t("study.candidates.liveReadingLabel")}
        </span>
    );
    if (singleLine) {
        const separator = t("study.readingProgress.statSeparator");
        const text = [
            ...(recordDepth !== null
                ? [t("study.candidates.recordedListLabel", { depth: recordDepth })]
                : []),
            what,
            ...(stats === "" ? [] : [stats]),
        ].join(separator);
        return (
            <section aria-labelledby={headingId} className="flex min-w-0 text-xs tabular-nums">
                <p className="h-5 truncate leading-5 text-wafuu-sumi" title={text}>
                    {heading}
                    {text}
                </p>
            </section>
        );
    }
    return (
        <section aria-labelledby={headingId} className="flex min-w-0 flex-col text-xs tabular-nums">
            <p className="h-5 truncate leading-5 text-wafuu-sumi">
                {heading}
                {what}
            </p>
            <p className="h-5 truncate leading-5 text-wafuu-sumi-light">{stats}</p>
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
    coversRow = false,
    "data-usage-action": usageAction,
}: {
    label: string;
    icon?: ReactElement;
    hiddenPass: boolean;
    onDisabledReason: (reason: string) => void;
    onClick: () => void;
    /** 押せる範囲を、`relative` を付けた行の全体に広げる。 */
    coversRow?: boolean;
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
            // 行の全体を覆うボタンの上に、ほかのボタンを重ねて押せるようにする。
            className={coversRow ? "after:absolute after:inset-0" : "relative"}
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
    walkingPv,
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
    walkingPv?: StudyWalkingPv;
    /** 手・評価値・深さを 1 段に収める（読み筋は 2 段まで。行の高さの上限をそろえて行数を見積もれるように）。 */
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
    const request: StudyPvRequest = { nodeId: node.id, pv, score: candidate.score };
    const walking = hasPv && walkingPv && isSameStudyPv(walkingPv, request) ? walkingPv : null;
    const walkingIndex = walking?.index ?? null;
    // 盤に出している手だけを、読み筋の文字の中で目立たせる（1 手目は行の頭の手）。
    const restText = rest.map(unbrokenMoveText);
    const at = walkingIndex !== null && walkingIndex >= 2 ? walkingIndex - 2 : restText.length;
    const [before, current, after] = [restText.slice(0, at), restText[at], restText.slice(at + 1)];
    // 途中で止めた読みでは候補ごとに深さが違うことがあるので、どの候補にも添える。
    const depthEl = (
        <span className="shrink-0 whitespace-nowrap text-xs text-wafuu-sumi-light">
            {stale
                ? t("study.candidates.previousDepthLabelWithDepth", { depth: candidate.depth })
                : t("study.candidates.depthLabel", { depth: candidate.depth })}
        </span>
    );
    return (
        <li
            data-candidate-rank={candidate.rank}
            aria-current={walkingIndex !== null || undefined}
            className={cn(
                "relative flex items-baseline gap-2 rounded-md px-1 transition-opacity motion-reduce:transition-none",
                compact ? "py-0.5" : "py-1",
                hasPv && "hover:bg-muted/60",
                walkingIndex !== null && "bg-wafuu-kin/20 hover:bg-wafuu-kin/20",
                stale && "opacity-55",
            )}
        >
            <span className="w-4 shrink-0 text-center font-mono text-xs tabular-nums text-wafuu-sumi-light">
                {candidate.rank}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div
                    className={cn(
                        "flex items-baseline gap-y-0.5",
                        compact ? "min-w-0 gap-x-1.5" : "flex-wrap gap-x-2",
                    )}
                >
                    {arrowEmphasis && (
                        <StudyArrowSwatch emphasis={arrowEmphasis} side={node.positionAfter.turn} />
                    )}
                    <span
                        className={cn(
                            "truncate text-sm font-medium text-wafuu-sumi",
                            walkingIndex === 1 && "rounded-sm bg-wafuu-kin/40",
                        )}
                        title={firstLabel ?? undefined}
                    >
                        {firstLabel ?? t("study.candidates.noPvLabel")}
                    </span>
                    <span
                        className={cn(
                            "shrink-0 whitespace-nowrap font-mono text-sm tabular-nums",
                            sideClass(studyScoreSide(candidate.score)),
                        )}
                    >
                        {formatStudyScore(candidate.score)}
                    </span>
                    {!compact && depthEl}
                </div>
                {/* 詰めた行では深さを読み筋の頭に置き、手と評価値の段を狭い画面でも切らさない。 */}
                {(rest.length > 0 || compact) && (
                    <p className="line-clamp-2 text-xs text-wafuu-sumi-light">
                        {compact && depthEl}
                        {compact && rest.length > 0 && " "}
                        {before.join(" ")}
                        {current && (
                            <>
                                {before.length > 0 && " "}
                                <span className="rounded-sm bg-wafuu-kin/40 text-wafuu-sumi">
                                    {current}
                                </span>{" "}
                            </>
                        )}
                        {after.join(" ")}
                    </p>
                )}
            </div>
            {(hasPv || hiddenPass) && (
                <div className="flex shrink-0 items-center self-start">
                    <StudyPvAction
                        data-usage-action={walking ? undefined : PV_WALK_ACTION.usageAction}
                        label={
                            walking
                                ? t(
                                      walking.playing
                                          ? "study.pvWalk.pauseButton"
                                          : "study.pvWalk.playButton",
                                  )
                                : t("study.candidates.previewCandidateButton", {
                                      stage: inProgress ? "live" : "recorded",
                                      rank: candidate.rank,
                                  })
                        }
                        onDisabledReason={onDisabledReason}
                        hiddenPass={hiddenPass}
                        onClick={() => onPreviewPv(request)}
                        icon={walking?.playing ? <PauseIcon /> : <PlayIcon />}
                        coversRow
                    />
                    {onAddPvAsVariation && (
                        <StudyPvAction
                            data-usage-action="study.pv_add_variation"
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
    arrows,
    readingSoon = false,
    readingStopped = false,
    lastLive = null,
    rootMoveCount = null,
    band,
    onCancel,
    onDisabledReason,
    onPreviewPv,
    onAddPvAsVariation,
    walkingPv,
    onRowFocusLost,
    mate,
    elsewhere,
    controlsLast = false,
    compact = false,
    scrollable = false,
    className,
}: StudyCandidatesPanelProps): ReactElement | null {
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
    const mainResult = positionResult;
    const mainNote = mainResult ? resultNote(mainResult) : null;

    const shownCandidates =
        shownLive && showLiveCandidates
            ? (shownLive.preview?.candidates ?? [])
            : (mainResult?.result.candidates ?? []);
    const arrowPlan =
        arrows?.enabled === true
            ? studyCandidateArrowPlan(node, shownCandidates, arrows.count)
            : [];
    const arrowEmphasisOf = (rank: number): ShogiBoardArrowEmphasis | undefined =>
        arrowPlan.find((entry) => entry.rank === rank)?.arrow.emphasis;
    const resultHeader = (meta: ReactNode, action?: ReactNode) => (
        <div className="flex min-h-7 items-center gap-2 px-1">
            <div className="min-w-0 flex-1 text-xs text-wafuu-sumi-light">{meta}</div>
            {action}
        </div>
    );

    const controls = (elsewhere || (mate?.state && onAddPvAsVariation)) && (
        <>
            {elsewhere && <ElsewhereActivityLine activity={elsewhere} />}

            {/* 詰み探索の結果は押したボタンの真下に出す（候補手が多い局面でも、列を送らずに見えるように）。 */}
            {mate && onAddPvAsVariation && (
                <StudyMateResult
                    node={node}
                    moveLabel={mate.moveLabel}
                    state={mate.state}
                    allowThreatVariation={visibleMainLine === null}
                    shortest={{ ...mate.shortest, disabled: startDisabled }}
                    onPreviewPv={onPreviewPv}
                    onAddPvAsVariation={onAddPvAsVariation}
                />
            )}
        </>
    );

    const hasSource = source && (sourceText !== "" || (source.pv?.length ?? 0) > 0);
    // 読んでいる途中の候補をまだ出さず、保存した結果を出している間は、見出しを今の読みの 1 段にまとめ、
    // 頭に記録の深さを出す（詰めた欄で見出しを 2 段重ねない）。保存した結果の説明は、今の読みの見出しが
    // 消えると出る。
    const mergedHeader =
        compact && (!!shownLive || autoPreparing) && !showLiveCandidates && !!mainResult;
    const treeRequestRow = treeRequest && (
        <div
            className={cn(
                "flex items-center justify-between gap-2",
                compact && "border-t border-border pt-1.5",
            )}
        >
            <h2 className={SECTION_TITLE_CLASS}>{t("study.candidates.readingGroupLabel")}</h2>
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
                // 印は見ている局面に付くので、盤に読み筋の先を出している間は付けられない。
                disabled={walkingPv !== undefined}
                onClick={treeRequest.toggle}
            >
                <span className={treeRequest.enabled ? undefined : "invisible"}>✓</span>
                {t("study.candidates.markForTreeButton")}
            </Button>
        </div>
    );
    if (
        !treeRequest &&
        !band &&
        !controls &&
        !shownLive &&
        !autoPreparing &&
        !mainResult &&
        !hasSource
    ) {
        return null;
    }
    return (
        <section
            {...candidateFocus}
            aria-label={t("study.candidates.groupLabel")}
            // キーボードでも欄の中を送って読み筋まで見られるようにする。
            tabIndex={scrollable ? 0 : undefined}
            // 読み筋をたどっている間は、上下・先頭・末尾のキーも読み筋の送りに使う。
            data-kifu-scroll={scrollable && !walkingPv ? "" : undefined}
            className={cn(
                cardVariants({ variant: "wafuu", elevation: "raised" }),
                compact ? "flex flex-col gap-1 px-2 py-1.5" : "flex flex-col gap-3 p-3",
                scrollable &&
                    "h-32 overflow-y-auto overscroll-contain focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&>*]:shrink-0",
                className,
            )}
        >
            {treeRequest && !compact ? (
                treeRequestRow
            ) : (
                <h2 className="sr-only">{t("study.candidates.groupLabel")}</h2>
            )}
            {band}
            {!controlsLast && controls}
            {/* 読んでいる途中の候補。満足したら「止める」で、その時点の結果を残せる。止めたあとは、止めた
                時点の見出しと行を、局面を移るまで残す。読み始める前（AI の準備中）も同じ高さの枠を先に出す。 */}
            {(shownLive || autoPreparing) && (
                <div
                    className={
                        compact
                            ? "flex flex-col"
                            : "flex flex-col gap-1 rounded-lg bg-wafuu-washi px-2 py-2"
                    }
                >
                    {resultHeader(
                        <ReadingHeader
                            live={shownLive ?? null}
                            stopped={shownLive !== undefined && live === undefined}
                            elapsedMs={shownLive ? elapsedMs : null}
                            rootMoveCount={rootMoveCount}
                            singleLine={compact}
                            recordDepth={mergedHeader ? (mainResult?.result.depth ?? null) : null}
                        />,
                        // 読み方の「読む」でない読みは、ここで止める。読む・パスの間は「停止」で止める。
                        live && !autoOn && (
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className={COMPACT_BUTTON_CLASS}
                                onClick={() => {
                                    setStopRequested({
                                        nodeId: live.nodeId,
                                        startedAt: live.startedAt,
                                    });
                                    onCancel();
                                }}
                            >
                                {t("study.candidates.stopButton")}
                            </Button>
                        ),
                    )}
                    {showLiveCandidates && shownLive?.preview && (
                        <ol className="flex flex-col">
                            {shownLive.preview.candidates.map((candidate) => (
                                <CandidateRow
                                    compact={compact}
                                    key={candidate.rank}
                                    node={node}
                                    candidate={candidate}
                                    visibleMainLine={visibleMainLine}
                                    stale={
                                        shownLive.preview !== null &&
                                        isStudyCandidateStale(shownLive.preview, candidate)
                                    }
                                    inProgress
                                    arrowEmphasis={arrowEmphasisOf(candidate.rank)}
                                    onDisabledReason={onDisabledReason}
                                    onPreviewPv={onPreviewPv}
                                    onAddPvAsVariation={onAddPvAsVariation}
                                    walkingPv={walkingPv}
                                />
                            ))}
                        </ol>
                    )}
                </div>
            )}

            {mainResult && ((!shownLive && !autoPreparing) || !showLiveCandidates) && (
                <div className="flex flex-col gap-1">
                    {!mergedHeader &&
                        resultHeader(
                            // 1 行に収まらないときは省略し、全文はマウスを載せると見られるようにする。
                            <p className="truncate" title={mainNote ?? undefined}>
                                {mainNote}
                            </p>,
                        )}
                    <ol className="flex flex-col">
                        {mainResult.result.candidates.map((candidate) => (
                            <CandidateRow
                                compact={compact}
                                key={candidate.rank}
                                node={node}
                                candidate={candidate}
                                visibleMainLine={visibleMainLine}
                                stale={isStudyCandidateStale(mainResult.result, candidate)}
                                arrowEmphasis={arrowEmphasisOf(candidate.rank)}
                                onDisabledReason={onDisabledReason}
                                onPreviewPv={onPreviewPv}
                                onAddPvAsVariation={onAddPvAsVariation}
                                walkingPv={walkingPv}
                            />
                        ))}
                    </ol>
                </div>
            )}

            {/* 詰めた欄では、候補手の行を盤と同じ画面に残すため、定跡の木への印は一覧の後ろに置く。 */}
            {compact && treeRequestRow}
            {hasSource && (
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-border pt-2 text-xs text-wafuu-sumi-light">
                    <span>{t("study.candidates.importedEvaluationLabel")}</span>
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
                            data-usage-action={
                                walkingPv &&
                                isSameStudyPv(walkingPv, { nodeId: node.id, pv: sourcePv })
                                    ? undefined
                                    : PV_WALK_ACTION.usageAction
                            }
                            label={t("study.candidates.viewImportedPvButton")}
                            onDisabledReason={onDisabledReason}
                            hiddenPass={sourcePv.length === 0}
                            onClick={() =>
                                onPreviewPv({
                                    nodeId: node.id,
                                    pv: sourcePv,
                                    score: source.score,
                                })
                            }
                        />
                    )}
                </div>
            )}
            {controlsLast && controls && (
                <div className="flex flex-col gap-3 border-t border-border pt-3">{controls}</div>
            )}
        </section>
    );
}
