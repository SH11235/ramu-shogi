/**
 * 棋譜と変化。
 *
 * いま見ている手順（本譜、または選んだ変化）を縦に並べ、枝分かれのある手の下に
 * 他の枝を出す。各手には表示中の解析の設定での評価値を出し、棋譜に元から付いていた
 * 評価値（対局時の評価値）がある棋譜では、別の列として並べる。
 *
 * 「本譜」は開始局面から先頭の子をたどった手順（取り込んだ直後は、対局の手順）を指す。
 * 変化の中の枝分かれは、どの枝も「変化」として個別に消せる。見ている変化は本譜と
 * 入れ替えられ、入れ替えられた元の本譜は変化として残る（ほかの変化と同じく消せる）。
 */

import type { KifuTree, StudyDocument, StudyHighlightKind, StudyScore } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import type { ReactElement, Ref } from "react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { cardVariants } from "../card";
import { formatEval } from "../shogi-match/utils/kifFormat";
import { StudyAiBadge, type StudyAiComparison } from "./StudyAiComparison";
import { StudyIconButton } from "./StudyIconButton";
import { BranchIcon, CommentIcon, PlayIcon, TrashIcon } from "./StudyIcons";
import {
    formatStudyScore,
    studyBestCandidate,
    studyDeletableBranchHead,
    studyMoveLabel,
    studyScoreSide,
    studyVariationLength,
} from "./studyView";

/** 悪手・疑問手の手に添える、1 手前の局面の最善手と、指す前・指した後の評価値。 */
export interface StudyMoveVerdict {
    kind: StudyHighlightKind;
    /** 1 手前の局面の最善手。指した手と同じとき・未解析のときは null。 */
    bestLabel: string | null;
    before: StudyScore | null;
    after: StudyScore | null;
    /** 1 手前の局面から最善手の読み筋を盤で見せる。 */
    onPlayBest?: () => void;
}

/** 見本の比べ（owner に案を選んでもらうための一時の切り替え）。 */
export type StudyVerdictLayout = "selected" | "always" | "band";

interface StudyMoveListProps {
    treeRequests?: readonly string[];
    comparison: StudyAiComparison;
    doc: StudyDocument;
    live?: { nodeId: string; score: StudyScore | null };
    tree: KifuTree;
    mainLineIds: ReadonlySet<string>;
    /** 表示する手順（ルートから末端までのノード ID）。 */
    line: readonly string[];
    currentNodeId: string;
    /** 悪手・疑問手と判定された手（ノード ID → 判定）。 */
    highlightKinds: ReadonlyMap<string, StudyHighlightKind>;
    verdicts?: ReadonlyMap<string, StudyMoveVerdict>;
    verdictLayout?: StudyVerdictLayout;
    /**
     * コメントの書きかけが保存されていない手（ノード ID → 理由）。
     * `over_limit`: 長すぎて保存できない。`conflict`: 別の画面での変更とぶつかり、選択待ち。
     */
    unsavedComments?: ReadonlyMap<string, "over_limit" | "conflict">;
    onSelect: (nodeId: string) => void;
    /** 本譜の表示に戻す。 */
    onBackToMainLine: () => void;
    /** いま見ている手順を本譜にする（元の本譜は変化として残る）。 */
    onPromoteToMainLine?: () => void;
    /** 変化（そのノードと配下）の削除を求める。確認は呼び出し側で行う。 */
    onRequestDeleteVariation?: (nodeId: string, opener: HTMLButtonElement) => void;
    currentMoveButtonRef?: Ref<HTMLButtonElement>;
    treeButtonRef?: Ref<HTMLButtonElement>;
    onOpenTree?: () => void;
    /**
     * 見出しの行を省き、「木で見る」を本譜・変化の行の右端に置く（スマートフォン。表示を切り替える
     * タブが欄の名前を兼ね、盤の下の高さが足りないため）。本譜に戻る操作は局面の移動の行に任せる。
     */
    compact?: boolean;
    className?: string;
}

/**
 * 行の列（手数・印・指し手・解析・対局時）。悪手・疑問手の印は指し手の欄に入れると、狭い列で
 * 指し手に押し出されて切れるので、印だけの列を持つ（印のある手が無ければ列を作らない）。
 */
const ROW_GRIDS = {
    plain: "grid grid-cols-[1.75rem_minmax(0,1fr)_3.75rem] items-baseline gap-x-1",
    source: "grid grid-cols-[1.75rem_minmax(0,1fr)_3.75rem_3.75rem] items-baseline gap-x-1",
    marks: "grid grid-cols-[1.75rem_1.25rem_minmax(0,1fr)_3.75rem] items-baseline gap-x-1",
    marksSource:
        "grid grid-cols-[1.75rem_1.25rem_minmax(0,1fr)_3.75rem_3.75rem] items-baseline gap-x-1",
} as const;

const actionClass =
    "inline-flex h-10 shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded-md border border-border bg-background px-2 text-xs font-medium text-wafuu-sumi hover:bg-muted md:h-8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const chipClass =
    "inline-flex h-7 min-w-0 max-w-full items-center gap-1 rounded-full border px-2 text-xs";
function MissingScore(): ReactElement {
    return (
        <>
            <span aria-hidden="true" className="text-wafuu-sumi-light/60">
                —
            </span>
            <span className="sr-only">{t("study.moveList.noValueLabel")}</span>
        </>
    );
}

const sideClass = (side: "sente" | "gote" | null): string =>
    side === "sente" ? "text-wafuu-shu" : side === "gote" ? "text-wafuu-ai" : "text-wafuu-sumi";

const KIND_MARK: Record<
    StudyHighlightKind,
    { text: SimpleMessageId; label: SimpleMessageId; className: string }
> = {
    blunder: {
        text: "study.moveList.blunderBadge",
        label: "study.moveList.blunderLabel",
        className: "border-study-blunder-border bg-study-blunder-bg text-study-blunder",
    },
    dubious: {
        text: "study.moveList.mistakeBadge",
        label: "study.moveList.mistakeLabel",
        className: "border-study-dubious-border bg-study-dubious-bg text-study-dubious",
    },
};

/** 「悪手。☗6八銀が最善でした（+90 → −250）」の 1 文。押すと最善手の読み筋を盤で見せる。 */
function StudyVerdictSentence({
    verdict,
    className,
}: {
    verdict: StudyMoveVerdict;
    className?: string;
}): ReactElement {
    const before = formatStudyScore(verdict.before);
    const after = formatStudyScore(verdict.after);
    const body = (
        <>
            <span className="min-w-0 truncate">
                <span
                    className={cn(
                        "font-semibold",
                        verdict.kind === "blunder" ? "text-study-blunder" : "text-study-dubious",
                    )}
                >
                    {t("study.moveList.verdictKind", { kind: t(KIND_MARK[verdict.kind].label) })}
                </span>
                {verdict.bestLabel !== null && (
                    <span className="text-wafuu-sumi">
                        {t("study.moveList.verdictBest", {
                            // 移動元の (49) は狭い欄で文を切るので省く（右・上などの区別は手の名前に残る）。
                            move: verdict.bestLabel.replace(/\(\d+\)$/, ""),
                        })}
                    </span>
                )}
            </span>
            {before && after && (
                <span className="shrink-0 whitespace-nowrap font-mono tabular-nums text-wafuu-sumi-light">
                    {t("study.moveList.verdictScores", { before, after })}
                </span>
            )}
            {verdict.onPlayBest && verdict.bestLabel !== null && (
                <PlayIcon className="h-4 w-4 shrink-0 text-wafuu-sumi-light" />
            )}
        </>
    );
    const base = "flex min-w-0 items-center gap-1.5 text-xs";
    if (verdict.onPlayBest && verdict.bestLabel !== null) {
        return (
            <button
                type="button"
                data-usage-action="study.verdict_best_pv"
                onClick={verdict.onPlayBest}
                aria-label={t("study.moveList.verdictPlayLabel", { move: verdict.bestLabel })}
                className={cn(
                    base,
                    "w-full rounded-md text-left transition-colors hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    className,
                )}
            >
                {body}
            </button>
        );
    }
    return <p className={cn(base, className)}>{body}</p>;
}

export function StudyMoveList({
    treeRequests,
    comparison,
    doc,
    live,
    tree,
    mainLineIds,
    line,
    currentNodeId,
    highlightKinds,
    verdicts,
    verdictLayout = "selected",
    unsavedComments,
    onSelect,
    onBackToMainLine,
    onPromoteToMainLine,
    onRequestDeleteVariation,
    currentMoveButtonRef,
    treeButtonRef,
    onOpenTree,
    compact = false,
    className,
}: StudyMoveListProps): ReactElement {
    const hasSource = Object.values(doc.tree.nodes).some((node) => node.source?.score != null);
    const hasMarks = highlightKinds.size > 0;
    const rowGrid =
        ROW_GRIDS[
            hasMarks ? (hasSource ? "marksSource" : "marks") : hasSource ? "source" : "plain"
        ];
    const comparing = comparison.ais.length > 1;
    const panelRef = useRef<HTMLElement>(null);
    const { setLimit } = comparison;
    useLayoutEffect(() => {
        const panel = panelRef.current;
        if (!comparing || !panel) return;
        const measure = () => {
            const width = panel.getBoundingClientRect().width;
            const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
            if (width > 0) setLimit(width < 25 * rem ? 2 : 3);
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(panel);
        return () => observer.disconnect();
    }, [comparing, setLimit]);
    const style = comparing
        ? {
              gridTemplateColumns: `1.25rem ${hasMarks ? "1rem" : ""} minmax(0,1fr) repeat(${comparison.selected.length}, 3rem) ${hasSource ? "3rem" : ""}`,
          }
        : undefined;
    const onMainLine = line.every((nodeId) => mainLineIds.has(nodeId));
    // いま見ている枝の、直近の分岐点から先（本譜は消せないので、本譜の上なら null）。
    const deletableHeadId = studyDeletableBranchHead(doc.tree, currentNodeId, mainLineIds);

    const listRef = useRef<HTMLDivElement | null>(null);
    const headerRef = useRef<HTMLDivElement>(null);
    const currentRowRef = useRef<HTMLLIElement | null>(null);
    // biome-ignore lint/correctness/useExhaustiveDependencies: いま見ている手が変わったら、その行が見える位置まで送る
    useEffect(() => {
        // `scrollIntoView` はページ全体まで動かしてしまうので、一覧の中だけを送る。
        const list = listRef.current;
        // 行の下に分岐が並ぶと <li> は一覧より高くなるので、手そのもののボタンを見える範囲に入れる。
        const row = currentRowRef.current?.querySelector(":scope > [data-move-row]");
        if (!list || !row) return;
        const reveal = (onlyIfHidden: boolean) => {
            const listRect = list.getBoundingClientRect();
            const rowRect = row.getBoundingClientRect();
            // 列見出しは一覧の上端に貼り付くので、見えている範囲はその下から。
            const visibleTop = headerRef.current?.getBoundingClientRect().bottom ?? listRect.top;
            const visibleHeight = listRect.bottom - visibleTop;
            if (visibleHeight <= 0 || !rowRect.height) return;
            // 行の境目に揃えた位置は狙いから 1 行未満ずれるので、大きさが変わっただけで送り直すと
            // 前後へ行き来する。いまの手が見えている限り、そのままにする。
            if (
                onlyIfHidden &&
                rowRect.top >= visibleTop - 0.5 &&
                rowRect.bottom <= listRect.bottom + 0.5
            ) {
                return;
            }
            const margin = Math.max(
                0,
                Math.min(rowRect.height, (visibleHeight - rowRect.height) / 2),
            );
            let delta = 0;
            // 見える範囲が行より低いときは、行の頭 (手の番号と指し手) を見出しのすぐ下に出す。
            if (rowRect.height > visibleHeight) {
                delta = rowRect.top - visibleTop;
            } else if (rowRect.top < visibleTop + margin) {
                delta = rowRect.top - visibleTop - margin;
            } else if (rowRect.bottom > listRect.bottom - margin) {
                delta = rowRect.bottom - listRect.bottom + margin;
            }
            const minDelta = -list.scrollTop;
            const maxDelta = list.scrollHeight - list.clientHeight - list.scrollTop;
            delta = Math.min(maxDelta, Math.max(minDelta, delta));
            if (Math.abs(delta) < 0.5) return;
            // 送った先で見出しの下に行が半分隠れるなら、いまの手が見える範囲で行の境目に揃える。
            const edge = visibleTop + delta;
            const fits = (d: number) =>
                d >= minDelta - 0.5 &&
                d <= maxDelta + 0.5 &&
                rowRect.top - d >= visibleTop - 0.5 &&
                rowRect.bottom - d <= listRect.bottom + 0.5;
            for (const line of list.querySelectorAll("ol > li > [data-move-row], ol ul > li")) {
                const { top, bottom } = line.getBoundingClientRect();
                if (top < edge - 0.5 && edge + 0.5 < bottom) {
                    // 送る向きの先の境目を先に試し、いまの手の前後の行を切らずに残す。
                    const bounds = [top - visibleTop, bottom - visibleTop];
                    if (delta > 0) bounds.reverse();
                    delta = bounds.find(fits) ?? delta;
                    break;
                }
            }
            list.scrollTop += delta;
        };
        reveal(false);
        const observer = new ResizeObserver(() => reveal(true));
        observer.observe(list);
        return () => observer.disconnect();
    }, [currentNodeId]);

    const treeButton = onOpenTree && (
        <button
            data-usage-action="study.tree_view"
            type="button"
            ref={treeButtonRef}
            onClick={onOpenTree}
            title={t("study.moveList.openTreeButtonLabel")}
            className={actionClass}
        >
            <BranchIcon className="h-3.5 w-3.5" />
            {/* 狭い画面で変化の操作と並ぶときは絵だけにし、「変化を表示中」を切らさない。 */}
            <span className={cn(compact && !onMainLine && "sr-only")}>
                {t("study.moveList.openTreeButton")}
            </span>
        </button>
    );

    return (
        <section
            ref={panelRef}
            aria-label={t("study.moveList.heading")}
            className={cn(
                cardVariants({ variant: "wafuu", elevation: "raised" }),
                "flex min-h-0 flex-col gap-2 p-3",
                className,
            )}
        >
            {compact ? (
                <h2 className="sr-only">{t("study.moveList.heading")}</h2>
            ) : (
                <div className="flex shrink-0 items-center justify-between gap-2">
                    <h2 className="font-display text-base font-semibold text-wafuu-sumi">
                        {t("study.moveList.heading")}
                    </h2>
                    {treeButton}
                </div>
            )}
            <div
                className={cn(
                    "flex h-11 shrink-0 items-center justify-between gap-1 rounded px-1 text-xs md:h-10 md:px-1.5",
                    onMainLine
                        ? "bg-wafuu-washi text-wafuu-sumi-light"
                        : "bg-wafuu-washi-warm text-wafuu-sumi",
                )}
            >
                <span className="flex min-w-0 items-center gap-1">
                    {!onMainLine && <BranchIcon className="h-3.5 w-3.5 shrink-0" />}
                    <span className="truncate">
                        {onMainLine
                            ? t("study.moveList.showingMainLineLabel")
                            : t("study.moveList.showingVariationLabel")}
                    </span>
                </span>
                {/* 変化の操作が出入りしても「木で見る」は右端から動かない。 */}
                {(!onMainLine || compact) && (
                    <div className="flex shrink-0 items-center gap-1">
                        {!onMainLine && !compact && (
                            <button
                                data-usage-action="study.back_to_main"
                                type="button"
                                onClick={onBackToMainLine}
                                className={actionClass}
                            >
                                {t("study.moveList.returnToMainLineButton")}
                            </button>
                        )}
                        {!onMainLine && onPromoteToMainLine && (
                            <button
                                data-usage-action="study.promote_variation"
                                type="button"
                                onClick={onPromoteToMainLine}
                                className={actionClass}
                            >
                                {t("study.moveList.promoteVariationButton")}
                            </button>
                        )}
                        {!onMainLine && deletableHeadId && onRequestDeleteVariation && (
                            <StudyIconButton
                                data-usage-action="study.delete_variation"
                                className="border-border bg-background md:h-8 md:w-8"
                                label={t("study.moveList.deleteCurrentVariationButton")}
                                onClick={(event) =>
                                    onRequestDeleteVariation(deletableHeadId, event.currentTarget)
                                }
                            >
                                <TrashIcon />
                            </StudyIconButton>
                        )}
                        {compact && treeButton}
                    </div>
                )}
            </div>
            {comparing && (
                <div className="flex max-h-32 shrink-0 flex-wrap gap-1.5 overflow-y-auto p-0.5">
                    {comparison.ais.map((ai) =>
                        ai.number === 1 ? (
                            <span
                                key={ai.key}
                                className={cn(
                                    chipClass,
                                    ai.badgeClass,
                                    "border-current bg-wafuu-washi",
                                )}
                                title={t("study.moveList.pinnedEngineDescription")}
                            >
                                <StudyAiBadge ai={ai} />
                                <span className="truncate text-wafuu-sumi">{ai.name}</span>
                                <span className="shrink-0 text-xs text-wafuu-sumi-light">
                                    {t("study.moveList.pinnedEngineBadge")}
                                </span>
                            </span>
                        ) : (
                            <label
                                key={ai.key}
                                className={cn(
                                    chipClass,
                                    "relative cursor-pointer has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                                    ai.selected
                                        ? [ai.badgeClass, "border-current bg-wafuu-washi"]
                                        : "border-border text-wafuu-sumi-light",
                                )}
                            >
                                <input
                                    className="sr-only"
                                    type="checkbox"
                                    aria-label={t("study.moveList.compareAiButton", {
                                        name: ai.name,
                                    })}
                                    checked={ai.selected}
                                    onChange={() => comparison.toggle(ai.key)}
                                />
                                <StudyAiBadge ai={ai} />
                                <span className="truncate" title={ai.name}>
                                    {ai.name}
                                </span>
                                <span
                                    aria-hidden="true"
                                    className={ai.selected ? "shrink-0" : "invisible shrink-0"}
                                >
                                    ✓
                                </span>
                            </label>
                        ),
                    )}
                </div>
            )}
            <div
                ref={listRef}
                style={{ scrollbarGutter: "stable" }}
                className="min-h-10 flex-1 scroll-pt-6 overflow-y-auto overscroll-contain md:min-h-0"
            >
                <div
                    ref={headerRef}
                    data-move-list-header=""
                    style={style}
                    className={cn(
                        rowGrid,
                        "sticky top-0 z-10 border border-transparent border-b-border bg-card px-2 pb-1 text-xs text-wafuu-sumi-light",
                    )}
                    aria-hidden={comparing ? undefined : true}
                >
                    <span className="text-right">{t("study.moveList.plyColumn")}</span>
                    {hasMarks && <span />}
                    <span>{t("study.moveList.moveColumn")}</span>
                    {comparing ? (
                        comparison.selected.map((ai) => (
                            <span key={ai.key} className="flex justify-end">
                                <StudyAiBadge ai={ai} includeName />
                            </span>
                        ))
                    ) : (
                        <span className="text-right">{t("study.moveList.analysisColumn")}</span>
                    )}
                    {hasSource && (
                        <span className="text-right">{t("study.moveList.importedColumn")}</span>
                    )}
                </div>

                <ol>
                    {line.map((nodeId, index) => {
                        const node = tree.nodes.get(nodeId);
                        if (!node) return null;
                        const stored = Object.hasOwn(doc.tree.nodes, nodeId)
                            ? doc.tree.nodes[nodeId]
                            : undefined;
                        const isCurrent = nodeId === currentNodeId;
                        const parent = node.parentId ? tree.nodes.get(node.parentId) : undefined;
                        const siblings = parent
                            ? parent.children.filter((childId) => childId !== nodeId)
                            : [];
                        const kind = highlightKinds.get(nodeId);
                        const analysisText =
                            live?.nodeId === nodeId
                                ? formatStudyScore(live.score)
                                : formatEval(node.eval?.scoreCp, node.eval?.scoreMate);
                        // 評価値の色は符号ではなく、その手を指した側で決める (評価値グラフの線と同じ対応)。
                        const mover: "sente" | "gote" | null =
                            node.ply === 0
                                ? null
                                : node.positionAfter.turn === "sente"
                                  ? "gote"
                                  : "sente";
                        const scores = comparison.selected.map((ai) => {
                            if (ai.number === 1 && live?.nodeId === nodeId) return live.score;
                            const result = ai.results.get(nodeId)?.result;
                            return result ? studyBestCandidate(result)?.score : null;
                        });
                        const primarySide = studyScoreSide(scores[0]);
                        const sourceScore = stored?.source?.score ?? null;
                        const label =
                            index === 0
                                ? t("study.position.startLabel")
                                : studyMoveLabel(tree, nodeId);
                        // 悪手・疑問手の行は 2 段目に最善手の文を置く。選んだときの枠は 2 段をまとめて囲む。
                        const hasVerdictSlot =
                            verdicts !== undefined &&
                            verdictLayout !== "band" &&
                            kind !== undefined;
                        const verdict = hasVerdictSlot ? verdicts?.get(nodeId) : undefined;
                        const showVerdict =
                            verdict !== undefined && (verdictLayout === "always" || isCurrent);
                        const rowButton = (
                            <button
                                type="button"
                                data-move-row={hasVerdictSlot ? undefined : ""}
                                style={style}
                                onClick={() => onSelect(nodeId)}
                                ref={isCurrent ? currentMoveButtonRef : undefined}
                                aria-current={isCurrent ? "true" : undefined}
                                className={cn(
                                    rowGrid,
                                    "min-h-10 w-full content-center rounded-md border border-transparent px-2 py-1 text-left text-sm transition-colors md:min-h-0 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                    isCurrent && !hasVerdictSlot && "border-border bg-wafuu-kin/20",
                                )}
                            >
                                <span className="text-right font-mono text-xs tabular-nums text-wafuu-sumi-light">
                                    {index === 0 ? "" : index}
                                </span>
                                {hasMarks && (
                                    <span className="flex justify-center">
                                        {kind && (
                                            <span
                                                role="img"
                                                aria-label={t(KIND_MARK[kind].label)}
                                                title={t(KIND_MARK[kind].label)}
                                                className={cn(
                                                    "flex h-4 w-4 items-center justify-center rounded border text-xs font-semibold leading-none",
                                                    KIND_MARK[kind].className,
                                                )}
                                            >
                                                {t(KIND_MARK[kind].text)}
                                            </span>
                                        )}
                                    </span>
                                )}
                                {/* 指し手は切らずに出し、コメントなどの印は入る分だけ出す。 */}
                                <span className="flex min-w-0 items-center gap-1 overflow-hidden">
                                    <span className="shrink-0 whitespace-nowrap text-wafuu-sumi">
                                        {treeRequests && (
                                            <span
                                                title={
                                                    treeRequests.includes(nodeId)
                                                        ? t("study.moveList.treeMarkLabel")
                                                        : undefined
                                                }
                                                className="inline-block w-5 text-center text-xs text-wafuu-sumi-light"
                                            >
                                                {treeRequests.includes(nodeId)
                                                    ? t("study.moveList.treeMarkBadge")
                                                    : ""}
                                            </span>
                                        )}
                                        {label}
                                    </span>
                                    {unsavedComments?.has(nodeId) && (
                                        <span
                                            role="img"
                                            aria-label={
                                                unsavedComments.get(nodeId) === "conflict"
                                                    ? t("study.moveList.unsavedDraftLabel")
                                                    : t("study.moveList.oversizedCommentLabel")
                                            }
                                            className="shrink-0 rounded border border-status-warning-border bg-status-warning-bg px-1 text-xs font-semibold leading-4 text-status-warning"
                                        >
                                            {t("study.moveList.unsavedBadge")}
                                        </span>
                                    )}
                                    {stored && stored.comment !== "" && (
                                        <span
                                            role="img"
                                            aria-label={t("study.moveList.hasCommentLabel")}
                                            className="shrink-0"
                                        >
                                            <CommentIcon className="h-3.5 w-3.5 text-wafuu-sumi-light" />
                                        </span>
                                    )}
                                </span>
                                {comparing ? (
                                    comparison.selected.map((ai, i) => {
                                        const side = studyScoreSide(scores[i]);
                                        return (
                                            <span
                                                key={ai.key}
                                                className={cn(
                                                    "whitespace-nowrap text-right font-mono text-xs tabular-nums",
                                                    primarySide &&
                                                        side &&
                                                        primarySide !== side &&
                                                        "font-bold",
                                                )}
                                            >
                                                <span className="sr-only">
                                                    {t("study.moveList.aiEvaluationLabel", {
                                                        name: ai.name,
                                                    })}
                                                </span>
                                                {formatStudyScore(scores[i]) || <MissingScore />}
                                            </span>
                                        );
                                    })
                                ) : (
                                    <span
                                        className={cn(
                                            "whitespace-nowrap text-right font-mono text-xs tabular-nums",
                                            sideClass(mover),
                                        )}
                                    >
                                        <span className="sr-only">
                                            {t("study.moveList.evaluationLabel")}{" "}
                                        </span>
                                        {analysisText || <MissingScore />}
                                    </span>
                                )}
                                {hasSource && (
                                    <span
                                        className={cn(
                                            "whitespace-nowrap text-right font-mono text-xs tabular-nums opacity-70",
                                            sideClass(mover),
                                        )}
                                    >
                                        <span className="sr-only">
                                            {t("study.moveList.importedEvaluationLabel")}{" "}
                                        </span>
                                        {formatStudyScore(sourceScore) || <MissingScore />}
                                    </span>
                                )}
                            </button>
                        );
                        return (
                            <li key={nodeId} ref={isCurrent ? currentRowRef : undefined}>
                                {hasVerdictSlot ? (
                                    // 2 段目の高さは常に取り、選んでも行の位置を動かさない。
                                    <div
                                        data-move-row=""
                                        className={cn(
                                            "rounded-md border border-transparent",
                                            isCurrent && "border-border bg-wafuu-kin/20",
                                        )}
                                    >
                                        {rowButton}
                                        <div className="flex h-8 items-center pr-1 pl-8 md:h-6 md:pl-2">
                                            {showVerdict && (
                                                <StudyVerdictSentence
                                                    verdict={verdict}
                                                    className="h-full px-1.5"
                                                />
                                            )}
                                        </div>
                                    </div>
                                ) : (
                                    rowButton
                                )}
                                {siblings.length > 0 && (
                                    // 分岐は同じ手数の別の手なので、親子に見える線は引かず、同じ手数を薄く添えて並べる。
                                    <div>
                                        <ul className="flex flex-col gap-0.5 py-0.5">
                                            {siblings.map((siblingId) => {
                                                // 「本譜」と呼ぶのは対局の本譜だけ。変化の中の枝は、どれも変化。
                                                const isMain = mainLineIds.has(siblingId);
                                                const length = studyVariationLength(
                                                    tree,
                                                    siblingId,
                                                );
                                                const siblingLabel = studyMoveLabel(
                                                    tree,
                                                    siblingId,
                                                );
                                                return (
                                                    <li
                                                        key={siblingId}
                                                        className="flex items-center gap-1 border border-transparent pl-2 text-xs"
                                                    >
                                                        <span
                                                            aria-hidden="true"
                                                            className={cn(
                                                                "shrink-0 text-right font-mono text-xs tabular-nums text-wafuu-sumi-light/60",
                                                                comparing ? "w-5" : "w-7",
                                                            )}
                                                        >
                                                            {index}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => onSelect(siblingId)}
                                                            className="flex min-h-10 min-w-0 flex-1 flex-wrap content-center items-center gap-x-1.5 overflow-hidden rounded-md px-1.5 text-left text-wafuu-sumi-light transition-colors hover:bg-muted/60 hover:text-wafuu-sumi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                        >
                                                            <span className="shrink-0 rounded border border-border bg-wafuu-washi px-1.5 text-xs">
                                                                {isMain
                                                                    ? t(
                                                                          "study.moveList.mainLineBadge",
                                                                      )
                                                                    : t(
                                                                          "study.moveList.variationBadge",
                                                                      )}
                                                            </span>
                                                            <span className="shrink-0 whitespace-nowrap text-wafuu-sumi">
                                                                {treeRequests && (
                                                                    <span
                                                                        title={
                                                                            treeRequests.includes(
                                                                                siblingId,
                                                                            )
                                                                                ? t(
                                                                                      "study.moveList.treeMarkLabel",
                                                                                  )
                                                                                : undefined
                                                                        }
                                                                        className="inline-block w-5 text-center text-xs text-wafuu-sumi-light"
                                                                    >
                                                                        {treeRequests.includes(
                                                                            siblingId,
                                                                        )
                                                                            ? t(
                                                                                  "study.moveList.treeMarkBadge",
                                                                              )
                                                                            : ""}
                                                                    </span>
                                                                )}
                                                                {siblingLabel}
                                                            </span>
                                                            {/* 欄が狭いときは手数を次の行へ送り、右の削除のボタンに文字を重ねない。 */}
                                                            <span className="whitespace-nowrap">
                                                                {t(
                                                                    "study.moveList.variationLengthLabel",
                                                                    { count: length },
                                                                )}
                                                            </span>
                                                        </button>
                                                        {!isMain && onRequestDeleteVariation && (
                                                            <StudyIconButton
                                                                label={t(
                                                                    "study.moveList.deleteVariationButton",
                                                                    { move: siblingLabel },
                                                                )}
                                                                onClick={(event) =>
                                                                    onRequestDeleteVariation(
                                                                        siblingId,
                                                                        event.currentTarget,
                                                                    )
                                                                }
                                                            >
                                                                <TrashIcon />
                                                            </StudyIconButton>
                                                        )}
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </div>
                                )}
                            </li>
                        );
                    })}
                </ol>
            </div>
            {verdicts && verdictLayout === "band" && (
                // 棋譜の欄の下端に高さを常に取り、手を送っても一覧の高さを変えない。
                <div
                    data-verdict-band=""
                    className="flex h-10 shrink-0 items-center border-t border-border pt-1 md:h-8"
                >
                    {verdicts?.has(currentNodeId) && (
                        <StudyVerdictSentence
                            verdict={verdicts.get(currentNodeId) as StudyMoveVerdict}
                            className="h-full px-1.5"
                        />
                    )}
                </div>
            )}
        </section>
    );
}
