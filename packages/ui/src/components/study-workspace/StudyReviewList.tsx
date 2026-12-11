import type {
    KifuTree,
    StudyDocument,
    StudyHighlight,
    StudyHighlightKind,
    StudyScore,
} from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { cardVariants } from "../card";
import { visibleStudyPv } from "./studyPassVisibility";
import { type StudyPositionResult, studyFirstMoveLabel, studyMoveLabel } from "./studyView";

const STUDY_KIND_BADGE: Record<StudyHighlightKind, { label: SimpleMessageId; className: string }> =
    {
        blunder: {
            label: "study.reviewList.blunderBadge",
            className: "border-study-blunder-border bg-study-blunder-bg text-study-blunder",
        },
        dubious: {
            label: "study.reviewList.mistakeBadge",
            className: "border-study-dubious-border bg-study-dubious-bg text-study-dubious",
        },
    };

export interface StudyReviewItem {
    nodeId: string;
    /** 表示中の手順での位置（グラフの横軸と同じ）。 */
    ply: number;
    moveLabel: string;
    kind: StudyHighlightKind | null;
    /** 1 手前の局面の最善手。指した手と同じとき・未解析のときは null。 */
    bestLabel: string | null;
    comment: string;
}

/**
 * 悪手・疑問手の 1 手前の局面の最善手（読み筋つき）。指した手と同じとき・未解析のときは null。
 * 読み筋は盤で見せられる範囲（隠したパスの手前まで）に切る。
 */
export function studyHighlightBest({
    highlight,
    tree,
    shownResults,
    visibleMainLine,
}: {
    highlight: StudyHighlight;
    tree: KifuTree;
    shownResults: ReadonlyMap<string, Pick<StudyPositionResult, "result">>;
    visibleMainLine: ReadonlySet<string> | null;
}): { parentId: string; label: string; pv: string[]; score: StudyScore | null } | null {
    const parent = highlight.parentId === null ? undefined : tree.nodes.get(highlight.parentId);
    if (!parent) return null;
    const best = shownResults
        .get(parent.id)
        ?.result.candidates.find((candidate) => candidate.rank === 1);
    if (!best) return null;
    const pv = visibleStudyPv(parent.id, best.pv, visibleMainLine);
    if (pv.length === 0 || pv[0] === highlight.usiMove) return null;
    const label = studyFirstMoveLabel(parent, pv);
    return label === null ? null : { parentId: parent.id, label, pv, score: best.score };
}

/**
 * 表示中の手順のうち、見直す手（悪手・疑問手・コメントのある手）を手順の順に並べる。
 * 悪手・疑問手には、1 手前の局面の最善手を添える（一覧から移らなくても答えが見えるように）。
 */
export function buildStudyReviewItems({
    doc,
    tree,
    line,
    highlights,
    visibleMainLine,
    shownResults,
}: {
    doc: StudyDocument;
    tree: KifuTree;
    line: readonly string[];
    visibleMainLine: ReadonlySet<string> | null;
    highlights: readonly StudyHighlight[];
    shownResults: ReadonlyMap<string, Pick<StudyPositionResult, "result">>;
}): StudyReviewItem[] {
    const items: StudyReviewItem[] = [];
    for (const highlight of highlights) {
        const ply = line.indexOf(highlight.nodeId);
        if (ply < 0 || (highlight.kind === null && !highlight.hasComment)) continue;
        const bestLabel =
            highlight.kind === null
                ? null
                : (studyHighlightBest({ highlight, tree, shownResults, visibleMainLine })?.label ??
                  null);
        const stored = Object.hasOwn(doc.tree.nodes, highlight.nodeId)
            ? doc.tree.nodes[highlight.nodeId]
            : undefined;
        items.push({
            nodeId: highlight.nodeId,
            ply,
            moveLabel: studyMoveLabel(tree, highlight.nodeId),
            kind: highlight.kind,
            bestLabel,
            comment: stored?.comment ?? "",
        });
    }
    return items.sort((a, b) => a.ply - b.ply);
}

/** グラフの下に出す、見直す手の一覧。押すとその局面へ移る。 */
export function StudyReviewList({
    items,
    currentNodeId,
    hasResults,
    unanalyzedCount,
    onSelect,
}: {
    items: readonly StudyReviewItem[];
    currentNodeId: string;
    hasResults: boolean;
    /** 表示中の解析で、まだ読み終えていない局面の数。 */
    unanalyzedCount: number | null;
    onSelect: (nodeId: string) => void;
}): ReactElement {
    return (
        <section
            aria-label={t("study.reviewList.heading")}
            className={cn(cardVariants({ variant: "wafuu", elevation: "raised" }), "px-2 py-1")}
        >
            <h2 className="sr-only">{t("study.reviewList.heading")}</h2>
            {items.length === 0 ? (
                <p className="px-1 py-2 text-xs text-wafuu-sumi-light">
                    {!hasResults
                        ? t("study.reviewList.beforeAnalysisLabel")
                        : unanalyzedCount !== null && unanalyzedCount > 0
                          ? t("study.reviewList.partiallyAnalyzedEmptyLabel", {
                                count: unanalyzedCount,
                            })
                          : t("study.reviewList.emptyLabel")}
                </p>
            ) : (
                <ol className="flex flex-col">
                    {items.map((item) => {
                        const isCurrent = item.nodeId === currentNodeId;
                        return (
                            <li key={item.nodeId}>
                                <button
                                    type="button"
                                    aria-current={isCurrent ? "step" : undefined}
                                    onClick={() => onSelect(item.nodeId)}
                                    className={cn(
                                        "flex min-h-10 w-full items-center gap-2 rounded-md px-1.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                        isCurrent ? "bg-wafuu-kin/30" : "hover:bg-muted/60",
                                    )}
                                >
                                    {item.kind !== null ? (
                                        <span
                                            className={cn(
                                                "shrink-0 rounded border px-1 text-xs font-medium",
                                                STUDY_KIND_BADGE[item.kind].className,
                                            )}
                                        >
                                            {t(STUDY_KIND_BADGE[item.kind].label)}
                                        </span>
                                    ) : (
                                        <span className="shrink-0 rounded border border-border px-1 text-xs text-wafuu-sumi-light">
                                            {t("study.reviewList.commentBadge")}
                                        </span>
                                    )}
                                    <span className="shrink-0 tabular-nums text-wafuu-sumi-light">
                                        {item.ply}
                                    </span>
                                    <span className="shrink-0 text-wafuu-sumi">
                                        {item.moveLabel}
                                    </span>
                                    <span className="ml-auto min-w-0 truncate text-xs text-wafuu-sumi-light">
                                        {item.bestLabel !== null
                                            ? t("study.reviewList.bestMoveLabel", {
                                                  move: item.bestLabel,
                                              })
                                            : item.comment}
                                    </span>
                                </button>
                            </li>
                        );
                    })}
                </ol>
            )}
        </section>
    );
}
