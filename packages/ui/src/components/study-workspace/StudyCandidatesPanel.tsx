import type {
    KifuNode,
    StudyAnalysisResult,
    StudyCandidate,
    StudyScore,
    StudySource,
} from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { ReactElement, ReactNode } from "react";
import { useId, useState } from "react";
import { Button } from "../button";
import { cardVariants } from "../card";
import { RamRunningIcon } from "../ram-running-icon";
import { convertPvToDisplay } from "../shogi-match/utils/kifFormat";
import { Switch } from "../switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "../tooltip";
import { StudyIconButton } from "./StudyIconButton";
import { AddBranchIcon, PlayIcon } from "./StudyIcons";
import {
    COMPACT_BUTTON_CLASS,
    StudyMateResult,
    studyMateProgressText,
    studyShortestProgressText,
} from "./StudyMateSection";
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
    type StudyPositionResult,
    studyBestCandidate,
    studyCandidateArrowPlan,
    studyFirstMoveLabel,
    studyScoreSide,
} from "./studyView";
import { hasStudyLiveStarted, type StudyLiveSearch, studyLayerAiName } from "./useStudyAnalysis";

/** 「読む」で、続きから読めずに読み終えたときの知らせ。 */
export const STUDY_AUTO_ANALYZE_FINISHED = "この局面は読み終えました。局面を移ると読みます";
/** 局面の帯に出す、読み終えた知らせの短い言い方（帯はこの局面のことなので「この局面は」を省く）。 */
export const STUDY_AUTO_ANALYZE_FINISHED_SHORT = "読み終えました。局面を移ると読みます";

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
          onDismiss: () => void;
      };

/** ある局面の候補手のまとまり。 */
interface StudyCandidatesPanelProps {
    visibleMainLine?: ReadonlySet<string> | null;
    /** いま見ている局面のノード。 */
    node: KifuNode;
    /** いま見ている局面の解析結果。無ければ null。 */
    positionResult: StudyPositionResult | null;
    /**
     * いま見ている局面を、表示中の設定より深く読んだ結果（同じ AI で、探索の上限が大きい設定）。
     * 候補手は差し替えず、別の段として添える。
     */
    deeperResult?: StudyPositionResult | null;
    /** いま見ている手に棋譜から付いていた評価値・読み筋（対局時の評価値）。 */
    source: StudySource | null;
    analysisMode: "full" | "deep" | null;
    isPreparing: boolean;
    /** この局面を深く解析している途中経過。別の局面を解析中・解析していなければ undefined。 */
    live: StudyLiveSearch | undefined;
    /** 読み方の「読む」を選んでいる（局面を移るまで読み続けるので、止めるボタンも残りの時間も出さない）。 */
    autoAnalyze?: { enabled: boolean };
    /** 盤の矢印（上から `count` 個の候補）。渡さなければスイッチも見本の矢印も出さない。 */
    arrows?: {
        enabled: boolean;
        count: number;
        onChange: (enabled: boolean) => void;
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
    /** この局面の合法手の数（いま調べている手の「12 / 87 手」に使う）。分からなければ null。 */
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
    className?: string;
}

const PREPARING_TEXT = "AI を準備しています…";

const sideClass = (side: "sente" | "gote" | null): string =>
    side === "sente" ? "text-wafuu-shu" : side === "gote" ? "text-wafuu-ai" : "text-foreground";

/** どの結果かの注記（例: `RAMU・深さ 15・1 秒・48 万局面`）。 */
function resultNote(result: StudyPositionResult): string {
    return [
        // 設定の名前（「RAMU・30 秒」）の時間は、実際に読んだ時間と紛らわしいので、AI の名前だけを出す。
        studyLayerAiName(result.layer),
        // 上限の前に止めたかどうかは出さない（止めるのは利用者が満足したときで、どこまで読んだかは
        // 深さ・時間で分かる）。
        searchStats(result.result),
    ].join("・");
}

/** 読みの深さ・読んだ時間・読んだ局面の数（続けて読んだ分も足した値）。取れないものは出さない。 */
function searchStats(result: StudyAnalysisResult): string {
    return [
        `深さ ${result.depth}`,
        ...(result.timeMs != null ? [`${Math.round(result.timeMs / 1000)} 秒`] : []),
        ...(result.nodes != null ? [formatStudyNodes(result.nodes)] : []),
    ].join("・");
}

/** 別の局面で読んでいるときの「・1 分 23 秒」。 */
function ElsewhereReadingClock({ live }: { live: StudyLiveSearch }): ReactElement | null {
    const elapsedMs = useStudyReadingClock(live, true);
    return elapsedMs === null ? null : <>・{formatStudyElapsed(elapsedMs)}</>;
}

/**
 * 今の読みの見出し（3 行）。1 行目は読んでいる段、2 行目は時間と局面数、3 行目はいま調べている手。
 * 3 行目はエンジンが送ってくるまで空けておき、送られ始めても下の候補が動かないよう高さを取っておく。
 */
function ReadingHeader({
    node,
    live,
    stopped,
    elapsedMs,
    rootMoveCount,
}: {
    node: KifuNode;
    /** 読み始める前（AI の準備中）は null。 */
    live: StudyLiveSearch | null;
    stopped: boolean;
    elapsedMs: number | null;
    rootMoveCount: number | null;
}): ReactElement {
    const started = live !== null && hasStudyLiveStarted(live);
    const depth = live && started ? studyReadingDepth(live, rootMoveCount) : null;
    const nodes = live ? studyReadingNodes(live) : null;
    const nps = live && !stopped ? studyReadingNps(live) : null;
    const stats = [
        ...(elapsedMs !== null ? [formatStudyElapsed(elapsedMs)] : []),
        ...(nodes !== null ? [formatStudyNodes(nodes)] : []),
        ...(nps !== null ? [formatStudyNps(nps)] : []),
    ].join("・");
    const reportedMove = !stopped ? (live?.status?.currMove ?? null) : null;
    // 段が揃って次の段の見出しに進んだら、前の段で調べていた手は出さない。
    const currMove =
        reportedMove &&
        (reportedMove.depth === null || depth === null || reportedMove.depth >= depth)
            ? reportedMove
            : null;
    const lines = live?.layer?.spec.multiPv ?? live?.preview?.candidates.length ?? 1;
    const currMoveText =
        currMove &&
        [
            lines > 1 || currMove.line > 1 ? `${currMove.line} 本目・` : "",
            rootMoveCount !== null
                ? `${currMove.number} / ${rootMoveCount} 手`
                : `${currMove.number} 手目`,
            // 移動元（「(77)」）は省く（毎秒変わる 1 行なので短くする）。
            `（${(studyFirstMoveLabel(node, [currMove.move]) ?? currMove.move).replace(/\(\d\d\)$/, "")}）`,
        ].join("");
    const what = !started
        ? PREPARING_TEXT
        : stopped
          ? depth === null
              ? "途中で止めました"
              : `深さ ${depth} の途中で止めました`
          : depth === null
            ? "読んでいます"
            : `深さ ${depth} を読んでいます`;
    // 毎秒変わるので、読み上げの領域にはしない（読み続ける間ずっと読み上げられてしまう）。今の読みで
    // あることは、帯で走るラムで分かる。
    return (
        <div className="flex min-w-0 flex-col text-xs tabular-nums">
            <p className="h-5 truncate leading-5 text-wafuu-sumi">
                <span className="sr-only">今の読み</span>
                {what}
            </p>
            <p className="h-5 truncate leading-5 text-muted-foreground">{stats}</p>
            <p className="h-5 truncate leading-5 text-muted-foreground">{currMoveText}</p>
        </div>
    );
}

const FINISHED_TEXT = {
    deep: "を読み終えました",
    mate: "の詰み探索が終わりました",
    shortest: "の最短手順の探索が終わりました",
};

/**
 * 別の局面で動いているもの・終わったものの 1 行。終わっても行を消さずに知らせに替えるので、裏の
 * 解析が終わった瞬間に下の候補手が動かない。1 行に収めるため、局面の表記だけを省略し、何をして
 * いるか・残りの時間は省略しない。
 */
function ElsewhereActivityLine({ activity }: { activity: StudyElsewhereActivity }): ReactElement {
    if (activity.kind === "finished") {
        const { position } = activity;
        return (
            <div className="flex h-8 items-center gap-1 rounded-md bg-muted/40 pl-2 pr-0.5 text-xs text-muted-foreground">
                <output
                    aria-live="polite"
                    className="flex min-w-0 flex-1 whitespace-nowrap"
                    title={position?.positionTitle}
                >
                    {position && <span className="truncate">{position.positionLabel}</span>}
                    <span className="shrink-0">
                        {activity.what === "full"
                            ? "全体の解析が終わりました"
                            : FINISHED_TEXT[activity.what]}
                    </span>
                </output>
                {position && (
                    <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 shrink-0 px-2 text-xs"
                        onClick={position.onGo}
                    >
                        その局面へ
                    </Button>
                )}
                <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label="知らせを閉じる"
                    className="h-7 w-7 shrink-0 p-0 text-xs"
                    onClick={activity.onDismiss}
                >
                    ×
                </Button>
            </div>
        );
    }
    const label = activity.kind === "full" ? null : activity.positionLabel;
    const status =
        activity.kind === "full" ? (
            <>
                全体を解析中
                {activity.progress && (
                    <>
                        （{activity.progress.completed} / {activity.progress.total} 局面）
                    </>
                )}
            </>
        ) : activity.kind === "deep" ? (
            <>を読んでいます</>
        ) : (
            <>
                ：
                {activity.shortest?.status === "running"
                    ? studyShortestProgressText(activity.shortest, { short: true })
                    : activity.state?.status === "running"
                      ? studyMateProgressText(activity.state, { short: true })
                      : // 調べ始めた直後で、途中経過がまだ届いていない
                        "詰みを調べ中"}
            </>
        );
    return (
        <div className="flex h-8 items-center gap-1 rounded-md bg-muted/40 pl-1 pr-0.5 text-xs text-muted-foreground">
            <RamRunningIcon />
            <output
                aria-live="polite"
                className="flex min-w-0 whitespace-nowrap tabular-nums"
                title={activity.kind === "full" ? undefined : activity.positionTitle}
            >
                {label !== null && <span className="truncate">{label}</span>}
                <span className="shrink-0">{status}</span>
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
                    その局面へ
                </Button>
            )}
            <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 shrink-0 px-2 text-xs"
                onClick={activity.onStop}
            >
                止める
            </Button>
        </div>
    );
}

/** 盤の矢印と同じ色・太さ・濃さの小さな矢印。どの矢印がどの候補かを示す。 */
function ArrowSwatch({
    emphasis,
    side,
}: {
    emphasis: "primary" | "secondary";
    side: "sente" | "gote";
}): ReactElement {
    const primary = emphasis === "primary";
    return (
        <svg
            aria-hidden="true"
            data-arrow-swatch={emphasis}
            viewBox="0 0 20 10"
            className={cn(
                "h-2.5 w-5 shrink-0 self-center",
                side === "sente" ? "fill-wafuu-shu" : "fill-wafuu-ai",
            )}
            fillOpacity={primary ? 0.8 : 0.45}
        >
            <path
                d={
                    primary
                        ? "M0 3.4 L13 3.4 L13 0.5 L20 5 L13 9.5 L13 6.6 L0 6.6 Z"
                        : "M0 4 L14 4 L14 1.6 L20 5 L14 8.4 L14 6 L0 6 Z"
                }
            />
        </svg>
    );
}

const HIDDEN_PASS_REASON = "パスの変化は隠しています（解析の設定の「パスを使う」で表示）";

function StudyPvAction({
    label,
    icon,
    hiddenPass,
    onDisabledReason,
    onClick,
}: {
    label: string;
    icon?: ReactElement;
    hiddenPass: boolean;
    onDisabledReason: (reason: string) => void;
    onClick: () => void;
}): ReactElement {
    const reasonId = useId();
    const description = hiddenPass ? reasonId : undefined;
    const button = icon ? (
        <StudyIconButton
            label={label}
            disabled={hiddenPass}
            aria-describedby={description}
            onClick={onClick}
        >
            {icon}
        </StudyIconButton>
    ) : (
        <button
            type="button"
            disabled={hiddenPass}
            aria-describedby={description}
            onClick={onClick}
            className="rounded-sm text-wafuu-ai underline underline-offset-2 hover:text-wafuu-ai-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:text-muted-foreground disabled:no-underline"
        >
            {label}
        </button>
    );
    if (!hiddenPass) return button;
    const reason = `${label}（${HIDDEN_PASS_REASON}）`;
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
                        aria-label={`${label}を使えない理由`}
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
    groupLabel,
    arrowEmphasis,
    stale = false,
    onDisabledReason,
    onPreviewPv,
    onAddPvAsVariation,
}: {
    node: KifuNode;
    candidate: StudyCandidate;
    visibleMainLine: ReadonlySet<string> | null;
    /** 前の段の値のまま残っている候補（薄く出し、深さに「（前の段）」を添える）。 */
    stale?: boolean;
    /** 盤に矢印を出している候補なら、その太さ・濃さ（行に同じ見た目の小さな矢印を添える）。 */
    arrowEmphasis?: "primary" | "secondary";
    /** ボタンの読み上げで、どの局面の候補かを区別するための言葉。 */
    groupLabel: string;
    onDisabledReason: (reason: string) => void;
    onPreviewPv: (request: StudyPvRequest) => void;
    onAddPvAsVariation?: (request: StudyPvRequest) => void;
}): ReactElement {
    const pv = visibleStudyPv(node.id, candidate.pv, visibleMainLine);
    const hiddenPass = candidate.pv.length > 0 && pv.length === 0;
    const display = convertPvToDisplay(pv, node.positionAfter);
    const [, ...rest] = display;
    const hasPv = display.length > 0;
    // 最初の手は、棋譜と同じ表記にする（直前の手と同じマスなら「同」）。
    const firstLabel = studyFirstMoveLabel(node, pv);
    const request: StudyPvRequest = { nodeId: node.id, pv, score: candidate.score };
    return (
        <li
            className={cn(
                "flex items-baseline gap-2 rounded-md px-1 py-1 transition-opacity motion-reduce:transition-none",
                stale && "opacity-55",
            )}
        >
            <span className="w-4 shrink-0 text-center font-mono text-xs tabular-nums text-muted-foreground">
                {candidate.rank}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    {arrowEmphasis && (
                        <ArrowSwatch emphasis={arrowEmphasis} side={node.positionAfter.turn} />
                    )}
                    <span className="truncate text-sm font-medium text-wafuu-sumi">
                        {firstLabel ?? "（読み筋なし）"}
                    </span>
                    <span
                        className={cn(
                            "shrink-0 whitespace-nowrap font-mono text-sm tabular-nums",
                            sideClass(studyScoreSide(candidate.score)),
                        )}
                    >
                        {formatStudyScore(candidate.score)}
                    </span>
                    {/* 途中で止めた読みでは候補ごとに深さが違うことがあるので、どの候補にも添える。 */}
                    <span className="shrink-0 text-xs text-muted-foreground">
                        深さ {candidate.depth}
                        {stale && "（前の段）"}
                    </span>
                </div>
                {rest.length > 0 && (
                    <p className="line-clamp-2 text-xs text-muted-foreground">
                        {rest.map((move) => move.displayText).join(" ")}
                    </p>
                )}
            </div>
            {(hasPv || hiddenPass) && (
                <div className="flex shrink-0 items-center self-start">
                    <StudyPvAction
                        label={`${groupLabel}候補 ${candidate.rank} の読み筋を盤で見る`}
                        onDisabledReason={onDisabledReason}
                        hiddenPass={hiddenPass}
                        onClick={() => onPreviewPv(request)}
                        icon={<PlayIcon />}
                    />
                    {onAddPvAsVariation && (
                        <StudyPvAction
                            label={`${groupLabel}候補 ${candidate.rank} の読み筋を変化として追加`}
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

/**
 * より深く読んだ結果の段。ふだんは 1 行（最善手と評価値）に畳み、押すと候補手と読み筋を出す。
 * 利用者がいま深く解析して得た結果は、開いた状態で目立たせる。
 */
/** 深く解析した局面に添える、全体の解析の最善手（1 行）。 */
function ShallowResultLine({
    visibleMainLine,
    node,
    result,
}: {
    node: KifuNode;
    result: StudyPositionResult;
    visibleMainLine: ReadonlySet<string> | null;
}): ReactElement | null {
    const best = studyBestCandidate(result.result);
    if (!best) return null;
    return (
        <p className="flex flex-wrap items-baseline gap-x-1.5 border-t border-border px-1 pt-1.5 text-xs text-muted-foreground">
            <span>全体の解析（深さ {result.result.depth}）</span>
            <span className="text-sm text-wafuu-sumi">
                {studyFirstMoveLabel(node, visibleStudyPv(node.id, best.pv, visibleMainLine))}
            </span>
            <span
                className={cn(
                    "font-mono text-sm tabular-nums",
                    sideClass(studyScoreSide(best.score)),
                )}
            >
                {formatStudyScore(best.score)}
            </span>
        </p>
    );
}

export function StudyCandidatesPanel({
    node,
    visibleMainLine = null,
    positionResult,
    deeperResult = null,
    source,
    analysisMode,
    isPreparing,
    live,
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
    mate,
    elsewhere,
    controlsLast = false,
    className,
}: StudyCandidatesPanelProps): ReactElement {
    const arrowSwitchId = useId();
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
        stoppedRunId == null
            ? null
            : ([deeperResult, positionResult].find((saved) => saved?.result.runId === stoppedRunId)
                  ?.result ?? null);
    const stoppedView =
        stoppedLive && savedStopped ? { ...stoppedLive, preview: savedStopped } : stoppedLive;
    const shownLive = live ?? stoppedView ?? undefined;
    // 止めたら、画面の時計をその値のまま残す（欄を付け直したときは、止めた時刻から求め直す）。
    const shownClockMs = useStudyReadingClock(live ?? stoppedLive, live !== undefined);
    const elapsedMs =
        shownClockMs ??
        (stoppedLive ? studyElapsedAt(stoppedLive, lastLive?.endedAt ?? Date.now()) : null);
    // 別の局面の深い解析・詰み探索は、押せばそれを止めて切り替える。全体の解析の途中だけは始めない。
    const startDisabled = isPreparing || analysisMode === "full";
    const sourcePv = visibleStudyPv(node.id, source?.pv ?? [], visibleMainLine);
    const sourceText = formatStudyScore(source?.score);
    const mainResult = deeperResult ?? positionResult;
    const mainNote = mainResult ? resultNote(mainResult) : null;

    const shownCandidates = shownLive
        ? (shownLive.preview?.candidates ?? [])
        : (mainResult?.result.candidates ?? []);
    const arrowPlan =
        arrows?.enabled === true
            ? studyCandidateArrowPlan(node, shownCandidates, arrows.count)
            : [];
    const arrowEmphasisOf = (rank: number): "primary" | "secondary" | undefined =>
        arrowPlan.find((entry) => entry.rank === rank)?.arrow.emphasis;
    const arrowToggle = (label: string) =>
        arrows && (
            <div className="flex shrink-0 items-center gap-2">
                <label htmlFor={arrowSwitchId} className="text-xs text-muted-foreground">
                    {label}
                </label>
                <Switch
                    id={arrowSwitchId}
                    aria-label="矢印を表示"
                    checked={arrows.enabled}
                    onCheckedChange={arrows.onChange}
                />
            </div>
        );
    /**
     * 結果の見出しの 1 行（深さ・秒・局面数など）。盤の矢印のスイッチを右端に置く（見出しの文が長ければ
     * 折り返し、スイッチは押しやすい大きさのまま）。
     */
    const resultHeader = (meta: ReactNode, action?: ReactNode) => (
        <div className="flex min-h-7 items-center gap-2 px-1">
            <div className="min-w-0 flex-1 text-xs text-muted-foreground">{meta}</div>
            {action}
            {shownCandidates.length > 0 && arrowToggle("矢印")}
        </div>
    );

    const controls = (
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

    return (
        <section
            aria-label="候補手"
            className={cn(
                cardVariants({ variant: "wafuu", elevation: "raised" }),
                "flex flex-col gap-3 p-3",
                className,
            )}
        >
            {/* 欄の名前は見出しとして画面に出さない（PC は欄の並び、スマートフォンはタブで分かる）。 */}
            <h2 className="sr-only">候補手</h2>
            {band}
            {!controlsLast && controls}
            {/* 読んでいる途中の候補。満足したら「止める」で、その時点の結果を残せる。止めたあとは、止めた
                時点の見出しと行を、局面を移るまで残す。読み始める前（AI の準備中）も同じ高さの枠を先に出す。 */}
            {(shownLive || autoPreparing) && (
                <div className="flex flex-col gap-1 rounded-lg bg-wafuu-washi px-2 py-2">
                    {resultHeader(
                        <ReadingHeader
                            node={node}
                            live={shownLive ?? null}
                            stopped={shownLive !== undefined && live === undefined}
                            elapsedMs={shownLive ? elapsedMs : null}
                            rootMoveCount={rootMoveCount}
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
                                止める
                            </Button>
                        ),
                    )}
                    {shownLive?.preview && (
                        <ol className="flex flex-col">
                            {shownLive.preview.candidates.map((candidate) => (
                                <CandidateRow
                                    key={candidate.rank}
                                    node={node}
                                    candidate={candidate}
                                    visibleMainLine={visibleMainLine}
                                    stale={
                                        shownLive.preview !== null &&
                                        isStudyCandidateStale(shownLive.preview, candidate)
                                    }
                                    groupLabel="途中の"
                                    arrowEmphasis={arrowEmphasisOf(candidate.rank)}
                                    onDisabledReason={onDisabledReason}
                                    onPreviewPv={onPreviewPv}
                                    onAddPvAsVariation={onAddPvAsVariation}
                                />
                            ))}
                        </ol>
                    )}
                </div>
            )}

            {/* 深く解析した結果があれば、それを候補手の一覧にする（同じ局面をより深く読んだ結果なので）。
                全体の解析の結果は、最善手だけを 1 行で添える。読んでいる間は今の読みだけを出す（前に深く
                読んだ記録は帯に出す）。 */}
            {!shownLive && !autoPreparing && (
                <div className="flex flex-col gap-1">
                    {mainResult &&
                        resultHeader(
                            // 1 行に収まらないときは省略し、全文はマウスを載せると見られるようにする。
                            <p className="truncate" title={mainNote ?? undefined}>
                                {mainNote}
                            </p>,
                        )}
                    {mainResult ? (
                        <ol className="flex flex-col">
                            {mainResult.result.candidates.map((candidate) => (
                                <CandidateRow
                                    key={candidate.rank}
                                    node={node}
                                    candidate={candidate}
                                    visibleMainLine={visibleMainLine}
                                    stale={isStudyCandidateStale(mainResult.result, candidate)}
                                    groupLabel=""
                                    arrowEmphasis={arrowEmphasisOf(candidate.rank)}
                                    onDisabledReason={onDisabledReason}
                                    onPreviewPv={onPreviewPv}
                                    onAddPvAsVariation={onAddPvAsVariation}
                                />
                            ))}
                        </ol>
                    ) : (
                        <p className="px-1 text-sm text-muted-foreground">
                            この局面はまだ解析していません。
                        </p>
                    )}
                    {deeperResult && positionResult && (
                        <ShallowResultLine
                            visibleMainLine={visibleMainLine}
                            node={node}
                            result={positionResult}
                        />
                    )}
                </div>
            )}

            {source && (sourceText !== "" || source.pv) && (
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 border-t border-border pt-2 text-xs text-muted-foreground">
                    <span>対局時の評価値</span>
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
                            label="対局時の読み筋を見る"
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
            {controlsLast && (
                <div className="flex flex-col gap-3 border-t border-border pt-3">{controls}</div>
            )}
        </section>
    );
}
