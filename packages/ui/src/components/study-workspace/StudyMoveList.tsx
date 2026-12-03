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
import type { ReactElement, Ref } from "react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { cardVariants } from "../card";
import { formatEval } from "../shogi-match/utils/kifFormat";
import { StudyAiBadge, type StudyAiComparison } from "./StudyAiComparison";
import { StudyIconButton } from "./StudyIconButton";
import { BranchIcon, CommentIcon, TrashIcon } from "./StudyIcons";
import {
    formatStudyScore,
    studyBestCandidate,
    studyDeletableBranchHead,
    studyMoveLabel,
    studyScoreSide,
    studyVariationLength,
} from "./studyView";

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
const missingScore = (
    <>
        <span aria-hidden="true" className="text-muted-foreground/60">
            —
        </span>
        <span className="sr-only">値なし</span>
    </>
);

const sideClass = (side: "sente" | "gote" | null): string =>
    side === "sente" ? "text-wafuu-shu" : side === "gote" ? "text-wafuu-ai" : "text-foreground";

const KIND_MARK: Record<StudyHighlightKind, { text: string; label: string; className: string }> = {
    blunder: {
        text: "悪",
        label: "悪手",
        className: "border-study-blunder-border bg-study-blunder-bg text-study-blunder",
    },
    dubious: {
        text: "疑",
        label: "疑問手",
        className: "border-study-dubious-border bg-study-dubious-bg text-study-dubious",
    },
};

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
    unsavedComments,
    onSelect,
    onBackToMainLine,
    onPromoteToMainLine,
    onRequestDeleteVariation,
    currentMoveButtonRef,
    treeButtonRef,
    onOpenTree,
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
        const row = currentRowRef.current?.querySelector(":scope > button");
        if (!list || !row) return;
        const reveal = () => {
            const listRect = list.getBoundingClientRect();
            const rowRect = row.getBoundingClientRect();
            // 列見出しは一覧の上端に貼り付くので、見えている範囲はその下から。
            const visibleTop = headerRef.current?.getBoundingClientRect().bottom ?? listRect.top;
            const visibleHeight = listRect.bottom - visibleTop;
            if (visibleHeight <= 0 || !rowRect.height) return;
            const margin = Math.max(
                0,
                Math.min(rowRect.height, (visibleHeight - rowRect.height) / 2),
            );
            if (rowRect.top < visibleTop + margin) {
                list.scrollTop -= visibleTop + margin - rowRect.top;
            } else if (rowRect.bottom > listRect.bottom - margin) {
                list.scrollTop += rowRect.bottom - listRect.bottom + margin;
            }
        };
        reveal();
        const observer = new ResizeObserver(reveal);
        observer.observe(list);
        return () => observer.disconnect();
    }, [currentNodeId]);

    return (
        <section
            ref={panelRef}
            aria-label="棋譜と変化"
            className={cn(
                cardVariants({ variant: "wafuu", elevation: "raised" }),
                "flex min-h-0 flex-col gap-2 p-3",
                className,
            )}
        >
            <div className="flex shrink-0 items-center justify-between gap-2">
                <h2 className="font-display text-base font-semibold text-wafuu-sumi">棋譜と変化</h2>
                {onOpenTree && (
                    <button
                        data-usage-action="study.tree_view"
                        type="button"
                        ref={treeButtonRef}
                        onClick={onOpenTree}
                        title="本譜と変化を木の図で画面いっぱいに見る"
                        className={actionClass}
                    >
                        <BranchIcon className="h-3.5 w-3.5" />
                        木で見る
                    </button>
                )}
            </div>
            <div
                className={cn(
                    "flex h-11 shrink-0 items-center justify-between gap-1 rounded px-1 text-xs md:h-10 md:px-1.5",
                    onMainLine
                        ? "bg-wafuu-washi text-muted-foreground"
                        : "bg-wafuu-washi-warm text-wafuu-sumi",
                )}
            >
                <span className="flex min-w-0 items-center gap-1">
                    {!onMainLine && <BranchIcon className="h-3.5 w-3.5 shrink-0" />}
                    <span className="truncate">{onMainLine ? "本譜を表示中" : "変化を表示中"}</span>
                </span>
                {!onMainLine && (
                    <div className="flex shrink-0 items-center gap-1">
                        <button
                            data-usage-action="study.back_to_main"
                            type="button"
                            onClick={onBackToMainLine}
                            className={actionClass}
                        >
                            本譜に戻る
                        </button>
                        {onPromoteToMainLine && (
                            <button
                                data-usage-action="study.promote_variation"
                                type="button"
                                onClick={onPromoteToMainLine}
                                className={actionClass}
                            >
                                本譜と入れ替える
                            </button>
                        )}
                        {deletableHeadId && onRequestDeleteVariation && (
                            <StudyIconButton
                                data-usage-action="study.delete_variation"
                                className="border-border bg-background md:h-8 md:w-8"
                                label="いま見ている変化を削除"
                                onClick={(event) =>
                                    onRequestDeleteVariation(deletableHeadId, event.currentTarget)
                                }
                            >
                                <TrashIcon />
                            </StudyIconButton>
                        )}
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
                                title="解析の設定で選んだ AI。外せず、いつも並べます"
                            >
                                <StudyAiBadge ai={ai} />
                                <span className="truncate text-wafuu-sumi">{ai.name}</span>
                                <span className="shrink-0 text-[10px] text-muted-foreground">
                                    固定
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
                                        : "border-border text-muted-foreground",
                                )}
                            >
                                <input
                                    className="sr-only"
                                    type="checkbox"
                                    aria-label={`${ai.name} を並べる`}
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
                        "sticky top-0 z-10 border border-transparent border-b-border bg-card px-2 pb-1 text-[11px] text-muted-foreground",
                    )}
                    aria-hidden={comparing ? undefined : true}
                >
                    <span className="text-right">手</span>
                    {hasMarks && <span />}
                    <span>指し手</span>
                    {comparing ? (
                        comparison.selected.map((ai) => (
                            <span key={ai.key} className="flex justify-end">
                                <StudyAiBadge ai={ai} includeName />
                            </span>
                        ))
                    ) : (
                        <span className="text-right">解析</span>
                    )}
                    {hasSource && <span className="text-right">取込値</span>}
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
                        const label = index === 0 ? "開始局面" : studyMoveLabel(tree, nodeId);
                        return (
                            <li key={nodeId} ref={isCurrent ? currentRowRef : undefined}>
                                <button
                                    type="button"
                                    style={style}
                                    onClick={() => onSelect(nodeId)}
                                    ref={isCurrent ? currentMoveButtonRef : undefined}
                                    aria-current={isCurrent ? "true" : undefined}
                                    className={cn(
                                        rowGrid,
                                        "min-h-10 w-full content-center rounded-md border border-transparent px-2 py-1 text-left text-sm transition-colors md:min-h-0 hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                        isCurrent && "border-border bg-wafuu-kin/20",
                                    )}
                                >
                                    <span className="text-right font-mono text-xs tabular-nums text-muted-foreground">
                                        {index === 0 ? "" : index}
                                    </span>
                                    {hasMarks && (
                                        <span className="flex justify-center">
                                            {kind && (
                                                <span
                                                    role="img"
                                                    aria-label={KIND_MARK[kind].label}
                                                    title={KIND_MARK[kind].label}
                                                    className={cn(
                                                        "flex h-4 w-4 items-center justify-center rounded border text-[10px] font-semibold leading-none",
                                                        KIND_MARK[kind].className,
                                                    )}
                                                >
                                                    {KIND_MARK[kind].text}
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
                                                            ? "木で読む印"
                                                            : undefined
                                                    }
                                                    className="inline-block w-5 text-center text-xs text-muted-foreground"
                                                >
                                                    {treeRequests.includes(nodeId) ? "木" : ""}
                                                </span>
                                            )}
                                            {label}
                                        </span>
                                        {unsavedComments?.has(nodeId) && (
                                            <span
                                                role="img"
                                                aria-label={
                                                    unsavedComments.get(nodeId) === "conflict"
                                                        ? "コメントの書きかけがあります（保存されていません）"
                                                        : "コメントが長すぎて保存されていません"
                                                }
                                                className="shrink-0 rounded border border-status-warning-border bg-status-warning-bg px-1 text-[10px] font-semibold leading-4 text-status-warning"
                                            >
                                                未保存
                                            </span>
                                        )}
                                        {stored && stored.comment !== "" && (
                                            <span
                                                role="img"
                                                aria-label="コメントあり"
                                                className="shrink-0"
                                            >
                                                <CommentIcon className="h-3.5 w-3.5 text-muted-foreground" />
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
                                                        {ai.name}の評価値{" "}
                                                    </span>
                                                    {formatStudyScore(scores[i]) || missingScore}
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
                                            <span className="sr-only">解析の評価値 </span>
                                            {analysisText || missingScore}
                                        </span>
                                    )}
                                    {hasSource && (
                                        <span
                                            className={cn(
                                                "whitespace-nowrap text-right font-mono text-xs tabular-nums opacity-70",
                                                sideClass(mover),
                                            )}
                                        >
                                            <span className="sr-only">取り込んだ評価値 </span>
                                            {formatStudyScore(sourceScore) || missingScore}
                                        </span>
                                    )}
                                </button>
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
                                                                "shrink-0 text-right font-mono text-[11px] tabular-nums text-muted-foreground/60",
                                                                comparing ? "w-5" : "w-7",
                                                            )}
                                                        >
                                                            {index}
                                                        </span>
                                                        <button
                                                            type="button"
                                                            onClick={() => onSelect(siblingId)}
                                                            className="flex min-h-10 min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 text-left text-muted-foreground transition-colors hover:bg-muted/60 hover:text-wafuu-sumi focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                                        >
                                                            <BranchIcon className="h-3.5 w-3.5" />
                                                            <span className="shrink-0 rounded border border-border bg-wafuu-washi px-1.5 text-[10px]">
                                                                {isMain ? "本譜" : "変化"}
                                                            </span>
                                                            <span className="shrink-0 whitespace-nowrap text-wafuu-sumi">
                                                                {treeRequests && (
                                                                    <span
                                                                        title={
                                                                            treeRequests.includes(
                                                                                siblingId,
                                                                            )
                                                                                ? "木で読む印"
                                                                                : undefined
                                                                        }
                                                                        className="inline-block w-5 text-center text-xs text-muted-foreground"
                                                                    >
                                                                        {treeRequests.includes(
                                                                            siblingId,
                                                                        )
                                                                            ? "木"
                                                                            : ""}
                                                                    </span>
                                                                )}
                                                                {siblingLabel}
                                                            </span>
                                                            <span className="shrink-0">
                                                                {length} 手
                                                            </span>
                                                        </button>
                                                        {!isMain && onRequestDeleteVariation && (
                                                            <StudyIconButton
                                                                label={`変化 ${siblingLabel} を削除`}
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
        </section>
    );
}
