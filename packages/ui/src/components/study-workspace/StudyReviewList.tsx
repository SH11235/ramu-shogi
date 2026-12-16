import type {
    KifuTree,
    Player,
    StudyDocument,
    StudyHighlight,
    StudyHighlightKind,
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
    mover: Player | null;
    kind: StudyHighlightKind | null;
    /** 1 手前の局面の最善手。指した手と同じとき・未解析のときは null。 */
    bestLabel: string | null;
    comment: string;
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
        const parent = highlight.parentId === null ? undefined : tree.nodes.get(highlight.parentId);
        const parentResult = highlight.kind !== null && parent ? shownResults.get(parent.id) : null;
        const best = parentResult?.result.candidates.find((candidate) => candidate.rank === 1);
        const pv = parent && best ? visibleStudyPv(parent.id, best.pv, visibleMainLine) : [];
        const bestLabel =
            parent && pv.length > 0 && pv[0] !== highlight.usiMove
                ? studyFirstMoveLabel(parent, pv)
                : null;
        const stored = Object.hasOwn(doc.tree.nodes, highlight.nodeId)
            ? doc.tree.nodes[highlight.nodeId]
            : undefined;
        const node = tree.nodes.get(highlight.nodeId);
        const mover =
            node && node.usiMove !== null && node.parentId !== null
                ? tree.nodes.get(node.parentId)?.positionAfter?.turn
                : null;
        items.push({
            nodeId: highlight.nodeId,
            ply,
            moveLabel: studyMoveLabel(tree, highlight.nodeId),
            mover: mover === "sente" || mover === "gote" ? mover : null,
            kind: highlight.kind,
            bestLabel,
            comment: stored?.comment ?? "",
        });
    }
    return items.sort((a, b) => a.ply - b.ply);
}

function spokenReviewMove({ mover, moveLabel }: StudyReviewItem): string | null {
    // 手番と記号が一致する表記だけを読み替え、それ以外はそのまま読む。
    const prefix = mover === "sente" ? /^[☗▲]/u : mover === "gote" ? /^[☖△]/u : null;
    const move = prefix?.test(moveLabel) ? moveLabel.slice(1).trimStart() : "";
    if (!move) return null;
    const side = t(mover === "sente" ? "common.senteLabel" : "common.goteLabel");
    return `${side} ${move}`;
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
                        const spokenMove = spokenReviewMove(item);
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
                                    <span
                                        className="shrink-0 text-wafuu-sumi"
                                        aria-hidden={spokenMove !== null ? true : undefined}
                                    >
                                        {item.moveLabel}
                                    </span>
                                    {spokenMove !== null && (
                                        <span className="sr-only">{spokenMove}</span>
                                    )}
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
