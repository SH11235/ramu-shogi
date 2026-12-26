/**
 * 候補手の欄に出す詰み探索。操作（調べるボタン・止める）は「この局面を深く解析」と並べ、途中経過と
 * 結果は、調べた局面の詰み探索の枠に出す。結果は「☗玉の詰み」「☖玉に詰めろ」のように、どちらの玉の
 * 話かで言う（詰み・詰めろという言葉に慣れていなくても、どちらが危ないかが分かるように）。
 */

import { type KifuNode, STUDY_PASS_MOVE } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import type { MateResult } from "@shogi/engine-client";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { convertPvToDisplay, type MoveDisplayNotation } from "../../notation/moveDisplay";
import { Button } from "../button";
import { RamRunningIcon } from "../ram-running-icon";
import { useMoveDisplayNotation } from "../shogi-match/hooks/useMoveNotation";
import { sidesWithoutKing } from "../shogi-match/utils/boardUtils";
import { StudyAddVariationButton } from "./StudyAddVariationButton";
import type { StudyPvRequest } from "./StudyCandidatesPanel";
import { StudyIconButton } from "./StudyIconButton";
import { PlayIcon } from "./StudyIcons";
import { studyFirstMoveLabel, unbrokenMoveText } from "./studyView";
import {
    betterShortestLine,
    STUDY_MATE_TIME_MS,
    STUDY_SHORTEST_MATE_TIME_MS,
    type StudyMateState,
    type StudyShortestLine,
    type StudyShortestState,
} from "./useStudyMate";

type Side = "sente" | "gote";

const sideClass = (side: Side): string => (side === "sente" ? "text-wafuu-shu" : "text-wafuu-ai");
const sideMark = (side: Side): string => (side === "sente" ? "☗" : "☖");
const opponent = (side: Side): Side => (side === "sente" ? "gote" : "sente");
const king = (side: Side): string => t("study.mate.kingLabel", { side: sideMark(side) });

const LIMIT_SECONDS = STUDY_MATE_TIME_MS / 1000;
const SHORTEST_LIMIT_SECONDS = STUDY_SHORTEST_MATE_TIME_MS / 1000;

const sameMoves = (a: readonly string[], b: readonly string[]): boolean =>
    a.length === b.length && a.every((move, index) => move === b[index]);

// 名前と操作で約 11rem を取るので、枠が 28rem 未満（PC の候補手の列・スマホ・タブレット）で名前の
// 列に手順を置くと結論や説明が細かく折れる。その幅では結論を操作の上へ、手順と説明を名前の下へ広げる。
const RESULT_ROW_CLASS =
    "grid grid-cols-[5rem_minmax(0,1fr)_auto] items-baseline gap-x-2 gap-y-0.5";
const RESULT_HEADLINE_CLASS = "col-span-2 col-start-2 row-start-1 min-w-0 @md:col-span-1";
// 名前の無い行（最短手順の段）の 1 段目。狭い枠では名前の列から使う
const RESULT_UNLABELED_HEADLINE_CLASS =
    "col-span-3 col-start-1 row-start-1 min-w-0 @md:col-span-1 @md:col-start-2";
const RESULT_DETAIL_CLASS =
    "col-span-2 col-start-1 row-start-2 flex min-w-0 flex-col gap-0.5 @md:col-span-1 @md:col-start-2";
// 広い枠では 2 段にまたがせ、ボタンの高さで 1 段目が伸びて手順が下がらないようにする
const RESULT_ACTIONS_CLASS = "col-start-3 row-start-2 self-start @md:row-span-2 @md:row-start-1";

/**
 * 調べている途中の表示（例: `詰みを調べています（3 / 10 秒）`）。上限も出し、すぐ終わったのが
 * 打ち切りではないと分かるようにする。狭い列でも 1 行に収まる長さにする。`short` は、局面の表記と
 * 並べる別の局面の行に使う短い言い方（`詰みを調べ中`）。
 */
export function studyMateProgressText(
    state: StudyMateState & { status: "running" },
    { short = false }: { short?: boolean } = {},
): string {
    const width = short ? "short" : "wide";
    if (state.nodes === 0) return t("study.mate.matePendingLabel", { phase: state.phase, width });
    return t("study.mate.mateProgressLabel", {
        phase: state.phase,
        width,
        elapsed: Math.floor(state.elapsedMs / 1000),
        limit: LIMIT_SECONDS,
    });
}

/** 最短手順を求めている途中の表示（例: `最短手順を求めています（3 / 120 秒）`）。 */
export function studyShortestProgressText(
    state: StudyShortestState & { status: "running" },
    { short = false }: { short?: boolean } = {},
): string {
    const width = short ? "short" : "wide";
    if (state.nodes === 0) return t("study.mate.shortestPendingLabel", { width });
    return t("study.mate.shortestProgressLabel", {
        width,
        elapsed: Math.floor(state.elapsedMs / 1000),
        limit: SHORTEST_LIMIT_SECONDS,
    });
}

/** 調べるのに掛かった時間。一瞬で終わっても、調べ終えたことが分かるように 0 秒とは書かない。 */
function formatMateSeconds(elapsedMs: number): string {
    if (elapsedMs < 100) return t("study.mate.belowTenthSecondLabel");
    return t("study.mate.elapsedSecondsLabel", { seconds: (elapsedMs / 1000).toFixed(1) });
}

/** 候補手の欄の操作のボタン。1 行に並べて候補手の場所を空けるため、小さめにする。 */
export const COMPACT_BUTTON_CLASS = "h-8 gap-1 whitespace-nowrap px-2 text-xs";

function MateLine({
    label,
    mover,
    result,
    elapsedMs,
    caption,
    moves,
    note,
    unsupportedText,
    actions,
}: {
    /** どちらの玉の話か（例: `☗玉の詰み`）。 */
    label: string;
    /** 詰ませる側。 */
    mover: Side;
    result: MateResult;
    /** 調べるのに掛かった時間（ミリ秒）。 */
    elapsedMs: number;
    /** 見つけた手順の前に添える、何の手順かの説明。 */
    caption: string;
    moves: string[];
    note?: string;
    /** 扱えない局面のときの文言（詰めろの行は扱えない局面を出さないので省く）。 */
    unsupportedText?: string;
    /** 手順の操作。手順があるときだけ出す。 */
    actions?: ReactElement;
}): ReactElement {
    return (
        <div className={cn(RESULT_ROW_CLASS, "px-1 py-1")}>
            <span className="col-start-1 row-start-1 text-xs text-wafuu-sumi-light">{label}</span>
            <div className={RESULT_HEADLINE_CLASS}>
                {result.kind === "mate" ? (
                    // 見つけた手順は最短とも、受けの最善とも限らないので「N 手詰め」とは言わない
                    <span className="flex flex-wrap items-baseline gap-x-1.5">
                        <span className={cn("text-sm font-medium", sideClass(mover))}>
                            {t("study.mate.foundLabel")}
                        </span>
                        <span className="text-xs text-wafuu-sumi-light">
                            {t("study.mate.foundDetailsLabel", {
                                count: result.pv.length,
                                elapsed: formatMateSeconds(elapsedMs),
                            })}
                        </span>
                    </span>
                ) : result.kind === "noMate" ? (
                    // 「なし」は打ち切りではなく、王手を続けて詰む手順が無いと読み切った結論
                    <span className="flex flex-wrap items-baseline gap-x-1.5">
                        <span className="text-sm text-wafuu-sumi">
                            {t("study.mate.absentLabel")}
                        </span>
                        <span className="text-xs text-wafuu-sumi-light">
                            {t("study.mate.absentDetailsLabel", {
                                elapsed: formatMateSeconds(elapsedMs),
                            })}
                        </span>
                    </span>
                ) : (
                    <span className="text-sm text-wafuu-sumi">
                        {result.kind === "unknown"
                            ? t("study.mate.timeoutLabel", { count: LIMIT_SECONDS })
                            : unsupportedText}
                    </span>
                )}
            </div>
            {result.kind === "mate" && (
                <>
                    <div className={RESULT_DETAIL_CLASS}>
                        <p className="text-xs text-wafuu-sumi">{caption}</p>
                        <p className="line-clamp-2 text-xs text-wafuu-sumi-light">
                            {moves.join(" ")}
                        </p>
                        {note && <p className="text-xs text-wafuu-sumi-light">{note}</p>}
                    </div>
                    <div className={RESULT_ACTIONS_CLASS}>{actions}</div>
                </>
            )}
        </div>
    );
}

/**
 * 調べた局面の詰み探索の枠（調べていない局面は何も出さない）。見出しに途中経過を出し、調べ直して
 * いる間は前の結果を薄く出しておく（欄が消えて下の内容が動かないように）。
 */
export function StudyMateResult({
    allowThreatVariation = true,
    node,
    moveLabel,
    state,
    shortest,
    onPreviewPv,
    onAddPvAsVariation,
}: {
    node: KifuNode;
    /** この局面に至った手の表記（例: `☗7六歩(77)`）。開始局面は null。 */
    moveLabel: string | null;
    allowThreatVariation?: boolean;
    state: StudyMateState | undefined;
    /** 最短手順。詰みがあると分かった局面で出す（渡さなければ出さない）。 */
    shortest?: StudyShortestProps;
    onPreviewPv: (request: StudyPvRequest) => void;
    onAddPvAsVariation: (request: StudyPvRequest) => void;
}): ReactElement | null {
    if (state === undefined) return null;
    if (state.status === "error") {
        return (
            <p role="alert" className="px-1 text-xs text-destructive">
                {state.message}
            </p>
        );
    }
    const done = state.status === "done" ? state : (state.previous ?? null);
    const shortestState = shortest?.state;
    // 最短と証明した手順が詰みの手順と同じなら、同じ手順を 2 度並べず、詰みの行に最短だと書き添える
    const mateIsProvenShortest =
        done?.mate.kind === "mate" &&
        shortestState?.status === "done" &&
        shortestState.line?.stage === "proven" &&
        sameMoves(shortestState.line.pv, done.mate.pv);
    return (
        <section
            aria-label={t("study.mate.heading")}
            className="@container flex flex-col rounded-lg border border-border px-1 py-1"
        >
            {/* ラムが出入りしても下が動かないよう、高さを取っておく。 */}
            <div className="flex min-h-7 flex-wrap items-center gap-x-1.5 px-1 text-xs text-wafuu-sumi-light">
                <h3 className="shrink-0 font-medium text-wafuu-sumi">{t("study.mate.heading")}</h3>
                {state.status === "running" ? (
                    <output aria-live="polite" className="flex items-center gap-1.5 tabular-nums">
                        <RamRunningIcon />
                        {studyMateProgressText(state)}
                    </output>
                ) : (
                    <span>{t("study.mate.searchLimitLabel", { limit: LIMIT_SECONDS })}</span>
                )}
            </div>
            {done && (
                <div
                    aria-busy={state.status === "running" ? true : undefined}
                    className={cn("flex flex-col", state.status === "running" && "opacity-50")}
                >
                    <MateResults
                        allowThreatVariation={allowThreatVariation}
                        node={node}
                        moveLabel={moveLabel}
                        state={done}
                        mateIsProvenShortest={mateIsProvenShortest}
                        onPreviewPv={onPreviewPv}
                        onAddPvAsVariation={onAddPvAsVariation}
                    />
                    {shortest && done.mate.kind === "mate" && !mateIsProvenShortest && (
                        <StudyShortestMate
                            node={node}
                            shortest={{
                                ...shortest,
                                disabled: shortest.disabled || state.status === "running",
                            }}
                            onPreviewPv={onPreviewPv}
                            onAddPvAsVariation={onAddPvAsVariation}
                        />
                    )}
                </div>
            )}
            <MateGlossary />
        </section>
    );
}

/** 言葉の説明。詰み・詰めろに慣れていない人向けなので、開いたときだけ出す。 */
function MateGlossary(): ReactElement {
    return (
        <details className="px-1 py-0.5 text-xs text-wafuu-sumi-light">
            <summary className="cursor-pointer select-none">
                {t("study.mate.glossaryHeading")}
            </summary>
            <dl className="flex flex-col gap-1 pt-1 leading-relaxed">
                <div>
                    <dt className="inline font-medium text-wafuu-sumi">
                        {t("study.mate.mateTerm")}
                    </dt>
                    <dd className="inline">{t("study.mate.mateDefinition")}</dd>
                </div>
                <div>
                    <dt className="inline font-medium text-wafuu-sumi">
                        {t("study.mate.threatTerm")}
                    </dt>
                    <dd className="inline">{t("study.mate.threatDefinition")}</dd>
                </div>
                <div>
                    <dt className="inline font-medium text-wafuu-sumi">
                        {t("study.mate.absenceTerm")}
                    </dt>
                    <dd className="inline">{t("study.mate.absenceDefinition")}</dd>
                </div>
            </dl>
        </details>
    );
}

function MateResults({
    allowThreatVariation = true,
    node,
    moveLabel,
    state,
    mateIsProvenShortest,
    onPreviewPv,
    onAddPvAsVariation,
}: {
    node: KifuNode;
    moveLabel: string | null;
    allowThreatVariation?: boolean;
    state: StudyMateState & { status: "done" };
    mateIsProvenShortest: boolean;
    onPreviewPv: (request: StudyPvRequest) => void;
    onAddPvAsVariation: (request: StudyPvRequest) => void;
}): ReactElement {
    const turn = node.positionAfter.turn;
    const { mate, mateMs, threat, threatMs } = state;
    const notation = useMoveDisplayNotation();
    const mateMoves = mate.kind === "mate" ? mateMovesText(node, mate.pv, notation) : [];
    const threatMoves =
        threat?.kind === "mate"
            ? convertPvToDisplay(
                  threat.pv,
                  { ...node.positionAfter, turn: opponent(turn) },
                  notation,
              ).map(unbrokenMoveText)
            : [];
    const request: StudyPvRequest | null =
        mate.kind === "mate" ? { nodeId: node.id, pv: mate.pv, score: null } : null;
    // 詰めろの手順は手番を相手に渡した局面から始まるので、盤で見る・変化に足すときはパスを先に置く
    const threatRequest: StudyPvRequest | null =
        threat?.kind === "mate"
            ? { nodeId: node.id, pv: [STUDY_PASS_MOVE, ...threat.pv], score: null }
            : null;
    // 開始局面は直前の手が無いので、どの手が詰めろかは言わない
    return (
        <>
            <MateLine
                label={t("study.mate.mateResultLabel", { king: king(opponent(turn)) })}
                mover={turn}
                result={mate}
                elapsedMs={mateMs}
                caption={
                    mateIsProvenShortest
                        ? t("study.mate.provenShortestCaption")
                        : t("study.mate.mateLineCaption", { side: sideMark(turn) })
                }
                moves={mateMoves}
                note={mateIsProvenShortest ? t("study.mate.ruleNote") : undefined}
                unsupportedText={
                    sidesWithoutKing(node.positionAfter).includes(opponent(turn))
                        ? t("study.mate.missingKingReason")
                        : t("study.mate.illegalCheckReason")
                }
                actions={
                    request ? (
                        <PvActions
                            kind="mate"
                            request={request}
                            onPreviewPv={onPreviewPv}
                            onAddPvAsVariation={onAddPvAsVariation}
                        />
                    ) : undefined
                }
            />
            {threat && threatMs !== null && (
                <MateLine
                    label={t("study.mate.threatResultLabel", { king: king(turn) })}
                    mover={opponent(turn)}
                    result={threat}
                    elapsedMs={threatMs}
                    caption={
                        moveLabel
                            ? t("study.mate.threatAfterMoveCaption", {
                                  move: moveLabel,
                                  side: sideMark(turn),
                              })
                            : t("study.mate.threatCaption", { side: sideMark(turn) })
                    }
                    moves={threatMoves}
                    actions={
                        threatRequest ? (
                            <PvActions
                                kind="threat"
                                request={threatRequest}
                                onPreviewPv={onPreviewPv}
                                onAddPvAsVariation={
                                    allowThreatVariation ? onAddPvAsVariation : undefined
                                }
                            />
                        ) : undefined
                    }
                />
            )}
        </>
    );
}

/** 手番側の詰み手順の表記（1 手目は局面に至った手との同・不同を見て書く）。 */
function mateMovesText(node: KifuNode, pv: string[], notation: MoveDisplayNotation): string[] {
    return [
        studyFirstMoveLabel(node, pv, notation) ?? "",
        ...convertPvToDisplay(pv, node.positionAfter, notation).slice(1).map(unbrokenMoveText),
    ];
}

/** 詰み手順を盤で見る・変化として足すボタン。 */
function PvActions({
    kind,
    request,
    onPreviewPv,
    onAddPvAsVariation,
}: {
    kind: "mate" | "threat";
    request: StudyPvRequest;
    onPreviewPv: (request: StudyPvRequest) => void;
    onAddPvAsVariation?: (request: StudyPvRequest) => void;
}): ReactElement {
    return (
        <div className="flex items-center">
            <StudyIconButton
                label={t("study.mate.previewLineButton", { kind })}
                onClick={() => onPreviewPv(request)}
            >
                <PlayIcon />
            </StudyIconButton>
            {onAddPvAsVariation && (
                <StudyAddVariationButton
                    label={t("study.mate.addLineButton", { kind })}
                    request={request}
                    onAdd={onAddPvAsVariation}
                />
            )}
        </div>
    );
}

/** 最短手順の段階ごとの言い方。推定・上限の手順は最短と言わない。 */
function shortestLineText({ stage, pv }: StudyShortestLine): string {
    switch (stage) {
        case "estimated":
            return t("study.mate.estimatedLineLabel", { count: pv.length });
        case "bounded":
            return t("study.mate.provenBoundLabel", { count: pv.length });
        case "proven":
            return t("study.mate.provenShortestLabel", { count: pv.length });
    }
}

/** 最短手順の操作と結果を出す。 */
export interface StudyShortestProps {
    /** この局面の最短手順（求めていなければ undefined）。 */
    state: StudyShortestState | undefined;
    /** 準備中か、全体の解析・この局面の詰み探索の途中。 */
    disabled: boolean;
    onStart: () => void;
    onStop: () => void;
}

/**
 * 詰みのある局面の最短手順（詰将棋のルールで無駄合いを数えない）。求めている間は、途中で分かった手順
 * （推定 → N 手以内の証明）を順に出す。時間切れや中止で求め終わらなくても、分かった手順は残す。
 */
function StudyShortestMate({
    node,
    shortest,
    onPreviewPv,
    onAddPvAsVariation,
}: {
    node: KifuNode;
    shortest: StudyShortestProps;
    onPreviewPv: (request: StudyPvRequest) => void;
    onAddPvAsVariation: (request: StudyPvRequest) => void;
}): ReactElement {
    const { state, disabled, onStart, onStop } = shortest;
    const line = state && state.status !== "error" ? state.line : null;
    const finished = line?.stage === "proven";
    // 調べ直している間は、今回の手順が前の手順より進むまで前の手順を薄く出しておく
    const previousLine =
        state?.status === "running" &&
        state.previous?.line &&
        betterShortestLine(state.previous.line, line) === state.previous.line
            ? state.previous.line
            : null;
    return (
        <div className="flex flex-col gap-0.5 px-1 py-1">
            <div className="flex items-center gap-2">
                <span className="w-20 shrink-0 text-xs text-wafuu-sumi-light">
                    {t("study.mate.shortestLineLabel")}
                </span>
                <div className="flex min-w-0 flex-1 items-baseline">
                    {state?.status === "running" ? (
                        <output
                            aria-live="polite"
                            className="flex items-center gap-1.5 text-xs text-wafuu-sumi-light tabular-nums"
                        >
                            <RamRunningIcon />
                            {studyShortestProgressText(state)}
                        </output>
                    ) : state?.status === "done" && state.message ? (
                        <span role="alert" className="text-xs text-destructive">
                            {state.message}
                        </span>
                    ) : state?.status === "done" && !finished ? (
                        <span className="text-xs text-wafuu-sumi-light">
                            {t("study.mate.shortestUnresolvedLabel")}
                        </span>
                    ) : state?.status === "error" ? (
                        <span role="alert" className="text-xs text-destructive">
                            {state.message}
                        </span>
                    ) : null}
                </div>
                {state?.status === "running" ? (
                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={t("study.mate.stopShortestButtonLabel")}
                        className={COMPACT_BUTTON_CLASS}
                        onClick={onStop}
                    >
                        {t("study.mate.stopShortestButton")}
                    </Button>
                ) : (
                    !finished && (
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            title={t("study.mate.findShortestTooltip", {
                                count: SHORTEST_LIMIT_SECONDS,
                            })}
                            className={COMPACT_BUTTON_CLASS}
                            onClick={onStart}
                            disabled={disabled}
                        >
                            {t("study.mate.findShortestButton")}
                        </Button>
                    )
                )}
            </div>
            {previousLine ? (
                <div aria-busy={true} className="opacity-50">
                    <ShortestLineBlock
                        node={node}
                        line={previousLine}
                        onPreviewPv={onPreviewPv}
                        onAddPvAsVariation={onAddPvAsVariation}
                    />
                </div>
            ) : line ? (
                <ShortestLineBlock
                    node={node}
                    line={line}
                    onPreviewPv={onPreviewPv}
                    onAddPvAsVariation={onAddPvAsVariation}
                />
            ) : (
                state !== undefined && (
                    // 手順が届いたとき・手順なしで終わったときに下の候補手がずれないよう、一度求め始めた
                    // 局面では手順の欄の高さを空けておく
                    <div aria-hidden="true" className="invisible">
                        <ShortestLineBlock
                            node={node}
                            line={{ stage: "estimated", pv: [] }}
                            onPreviewPv={onPreviewPv}
                            onAddPvAsVariation={onAddPvAsVariation}
                        />
                    </div>
                )
            )}
        </div>
    );
}

/** 最短手順の段階と手順。手順は 2 行分の高さを取り、届いた手順の長さで欄の高さを変えない。 */
function ShortestLineBlock({
    node,
    line,
    onPreviewPv,
    onAddPvAsVariation,
}: {
    node: KifuNode;
    line: StudyShortestLine;
    onPreviewPv: (request: StudyPvRequest) => void;
    onAddPvAsVariation: (request: StudyPvRequest) => void;
}): ReactElement {
    const notation = useMoveDisplayNotation();
    return (
        <div className={RESULT_ROW_CLASS}>
            <p className={cn(RESULT_UNLABELED_HEADLINE_CLASS, "text-xs text-wafuu-sumi")}>
                {shortestLineText(line)}
            </p>
            <div className={RESULT_DETAIL_CLASS}>
                <p className="line-clamp-2 min-h-8 text-xs text-wafuu-sumi-light">
                    {line.pv.length > 0 ? mateMovesText(node, line.pv, notation).join(" ") : null}
                </p>
                <p className="text-xs text-wafuu-sumi-light">{t("study.mate.ruleNote")}</p>
            </div>
            <div className={RESULT_ACTIONS_CLASS}>
                <PvActions
                    kind="mate"
                    request={{ nodeId: node.id, pv: line.pv, score: null }}
                    onPreviewPv={onPreviewPv}
                    onAddPvAsVariation={onAddPvAsVariation}
                />
            </div>
        </div>
    );
}
