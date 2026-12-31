/**
 * 棋譜と変化。
 *
 * いま見ている手順（本譜、または選んだ変化）を縦に並べ、枝分かれのある手の下に
 * 他の枝を出す。各手には表示中の解析の設定での評価値を出し、棋譜に元から付いていた
 * 評価値（対局時の評価値）がある棋譜では、別の列として並べる。
 *
 * 「本譜」は開始局面から先頭の子をたどった手順（取り込んだ直後は、対局の手順）を指す。
 * 本譜は見ている手から先を消せる。変化の中の枝分かれは、どの枝も「変化」として個別に消せる。
 * 見ている変化は本譜と入れ替えられ、入れ替えられた元の本譜は変化として残る。
 */

import type {
    KifuNode,
    KifuTree,
    StudyDocument,
    StudyHighlightKind,
    StudyScore,
} from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { type SimpleMessageId, t } from "@shogi/i18n";
import type { ReactElement, Ref } from "react";
import { useEffect, useLayoutEffect, useRef } from "react";
import { cardVariants } from "../card";
import { useMoveDisplayNotation } from "../shogi-match/hooks/useMoveNotation";
import { formatEval, kifuEvalAdvantage } from "../shogi-match/utils/kifFormat";
import { StudyAiBadge, type StudyAiComparison } from "./StudyAiComparison";
import { StudyIconButton } from "./StudyIconButton";
import {
    BranchIcon,
    CommentIcon,
    PromoteLineIcon,
    ReturnToMainLineIcon,
    TrashIcon,
} from "./StudyIcons";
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
    /** 手（そのノードと配下）の削除を求める。確認は呼び出し側で行う。 */
    onRequestDeleteVariation?: (nodeId: string, opener: HTMLButtonElement) => void;
    currentMoveButtonRef?: Ref<HTMLButtonElement>;
    treeButtonRef?: Ref<HTMLButtonElement>;
    onOpenTree?: () => void;
    /** 手が 1 つも無いノートで、1 手目が入る場所に出す案内。編集できないノートでは渡さない。 */
    emptyHint?: string;
    /**
     * 見出しの行を省き、「木で見る」を本譜・変化の行の右端に置く（スマートフォン。表示を切り替える
     * タブが欄の名前を兼ね、盤の下の高さが足りないため）。本譜に戻る操作は局面の移動の行に任せる。
     */
    compact?: boolean;
    allowScrollChaining?: boolean;
    className?: string;
}

/**
 * 行の列（手数・印・指し手・解析・棋譜の値）。悪手・疑問手の印は指し手の欄に入れると、狭い列で
 * 指し手に押し出されて切れるので、印だけの列を持つ。印は解析の途中で現れるので、列は常に取る。
 */
const ROW_GRIDS = {
    marks: "grid grid-cols-[1.5rem_1.125rem_minmax(0,1fr)_3rem] items-baseline gap-x-1",
    marksSource:
        "grid grid-cols-[1.5rem_1.125rem_minmax(0,1fr)_2.75rem_3.25rem] items-baseline gap-x-1",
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

/** 「木で読む」の印。印の無い行をずらさないよう、指し手の後ろに出す。 */
function TreeMark(): ReactElement {
    return (
        <span
            title={t("study.moveList.treeMarkLabel")}
            className="shrink-0 text-xs text-wafuu-sumi-light"
        >
            {t("study.moveList.treeMarkBadge")}
        </span>
    );
}

/** 数字の列に収めるため、詰みは「+詰15」と縮めて出し、読み上げとマウスを載せたときは全文にする。 */
function CellScore({
    text,
    mate,
}: {
    text: string;
    mate: { winner: "sente" | "gote"; plies: number | null } | null;
}): ReactElement {
    if (!text) return <MissingScore />;
    if (!mate) return <>{text}</>;
    return (
        <span title={text}>
            <span aria-hidden="true">
                {t("study.positionBand.shortMateScore", {
                    winner: mate.winner,
                    plies: String(mate.plies || ""),
                })}
            </span>
            <span className="sr-only">{text}</span>
        </span>
    );
}

const mateOf = (score: StudyScore | null | undefined) => (score?.kind === "mate" ? score : null);

const sideClass = (side: "sente" | "gote" | null): string =>
    side === "sente" ? "text-wafuu-shu" : side === "gote" ? "text-wafuu-ai" : "text-wafuu-sumi";

const displayScoreSide = (score: StudyScore | null) =>
    score?.kind === "cp" ? kifuEvalAdvantage(score.value) : (score?.winner ?? null);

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
    emptyHint,
    compact = false,
    allowScrollChaining = false,
    className,
}: StudyMoveListProps): ReactElement {
    const moveNotation = useMoveDisplayNotation();
    const selectRef = useRef(onSelect);
    const deleteRef = useRef(onRequestDeleteVariation);
    useLayoutEffect(() => {
        selectRef.current = onSelect;
        deleteRef.current = onRequestDeleteVariation;
    }, [onSelect, onRequestDeleteVariation]);
    const hasSource = Object.values(doc.tree.nodes).some((node) => node.source?.score != null);
    const rowGrid = ROW_GRIDS[hasSource ? "marksSource" : "marks"];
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
              gridTemplateColumns: `1.25rem 1rem minmax(0,1fr) repeat(${comparison.selected.length}, 3rem) ${hasSource ? "3.25rem" : ""}`,
          }
        : undefined;
    const onMainLine = line.every((nodeId) => mainLineIds.has(nodeId));
    const deletableHeadId = studyDeletableBranchHead(doc.tree, currentNodeId, mainLineIds);

    const selectedIndex = line.indexOf(currentNodeId);
    const liveIndex = live ? line.indexOf(live.nodeId) : -1;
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
            // 本譜の行と分岐は上から順に並ぶ。高さが異なるので境目を実測しながら二分探索する。
            const rows = list.querySelectorAll("ol > li > button, ol ul > li");
            let low = 0;
            let high = rows.length;
            while (low < high) {
                const mid = Math.floor((low + high) / 2);
                const { top, bottom } = rows[mid].getBoundingClientRect();
                if (edge <= top + 0.5) high = mid;
                else if (edge >= bottom - 0.5) low = mid + 1;
                else {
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

    const iconClass = "border-border bg-background md:h-8 md:w-8";
    // 使えないボタンも場所を残し、本譜と変化を行き来しても隣のボタンを動かさない。
    const emptySlot = <span aria-hidden="true" className="h-10 w-10 shrink-0 md:h-8 md:w-8" />;
    const lineActions = (
        <>
            {!compact &&
                (onMainLine ? (
                    emptySlot
                ) : (
                    <StudyIconButton
                        data-usage-action="study.back_to_main"
                        className={iconClass}
                        label={t("study.moveList.returnToMainLineButton")}
                        onClick={onBackToMainLine}
                    >
                        <ReturnToMainLineIcon />
                    </StudyIconButton>
                ))}
            {onPromoteToMainLine &&
                (onMainLine ? (
                    emptySlot
                ) : (
                    <StudyIconButton
                        data-usage-action="study.promote_variation"
                        className={iconClass}
                        label={t("study.moveList.promoteVariationButton")}
                        onClick={onPromoteToMainLine}
                    >
                        <PromoteLineIcon />
                    </StudyIconButton>
                ))}
            {onRequestDeleteVariation &&
                (deletableHeadId ? (
                    <StudyIconButton
                        data-usage-action="study.delete_variation"
                        className={iconClass}
                        label={
                            mainLineIds.has(deletableHeadId)
                                ? t("study.moveList.deleteFromMoveButton")
                                : t("study.moveList.deleteCurrentVariationButton")
                        }
                        onClick={(event) =>
                            onRequestDeleteVariation(deletableHeadId, event.currentTarget)
                        }
                    >
                        <TrashIcon />
                    </StudyIconButton>
                ) : (
                    emptySlot
                ))}
        </>
    );
    const treeButton = onOpenTree && (
        <button
            data-usage-action="study.tree_view"
            type="button"
            ref={treeButtonRef}
            onClick={onOpenTree}
            title={t("study.moveList.openTreeButtonLabel")}
            className={cn(actionClass, "min-w-10 justify-center md:min-w-8")}
        >
            <BranchIcon className="h-3.5 w-3.5" />
            {/* 変化の操作 3 つと並べて、どの言語でも入る幅があるときだけ文字を出す。 */}
            <span className="@max-[16rem]:sr-only">{t("study.moveList.openTreeButton")}</span>
        </button>
    );

    return (
        <section
            ref={panelRef}
            aria-label={t("study.moveList.heading")}
            className={cn(
                cardVariants({ variant: "wafuu", elevation: "raised" }),
                "flex min-h-0 flex-col",
                // 低い画面では、枠の余白を詰めて 2 行目を切らずに見せる。
                compact
                    ? "gap-1 p-2 [@media(max-height:600px)]:gap-0.5 [@media(max-height:600px)]:pt-1 [@media(max-height:600px)]:pb-0"
                    : "gap-2 p-3",
                className,
            )}
        >
            <h2 className="sr-only">{t("study.moveList.heading")}</h2>
            <div
                data-study-line-status=""
                className={cn(
                    "@container flex h-10 shrink-0 items-center justify-between gap-1 rounded px-1 text-xs md:px-1.5",
                    onMainLine
                        ? "bg-wafuu-washi text-wafuu-sumi-light"
                        : "bg-wafuu-washi-warm text-wafuu-sumi",
                )}
            >
                <span className="shrink-0">
                    {onMainLine
                        ? t("study.moveList.mainLineBadge")
                        : t("study.moveList.variationBadge")}
                </span>
                <div className="flex min-w-0 items-center justify-end gap-1">
                    {lineActions}
                    {treeButton}
                </div>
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
                className={cn(
                    // 読み上げ用の文字（absolute）がこの枠を抜けて、ページの下に空白を作らないようにする。
                    "relative min-h-10 flex-1 scroll-pt-6 overflow-y-auto md:min-h-0",
                    allowScrollChaining ? "overscroll-auto" : "overscroll-contain",
                )}
            >
                <div
                    ref={headerRef}
                    data-move-list-header=""
                    style={style}
                    className={cn(
                        rowGrid,
                        "sticky top-0 z-10 border border-transparent border-b-border bg-card px-1.5 pb-1 text-xs text-wafuu-sumi-light",
                        // 低い画面では、見出しの代わりに棋譜を 1 行多く見せる。
                        compact &&
                            "[@media(max-height:600px)]:h-0 [@media(max-height:600px)]:overflow-hidden [@media(max-height:600px)]:border-0 [@media(max-height:600px)]:p-0",
                    )}
                    aria-hidden={comparing ? undefined : true}
                >
                    <span className="text-right">{t("study.moveList.plyColumn")}</span>
                    <span className="col-start-3">{t("study.moveList.moveColumn")}</span>
                    {comparing ? (
                        comparison.selected.map((ai) => (
                            <span key={ai.key} className="flex justify-end">
                                <StudyAiBadge ai={ai} includeName />
                            </span>
                        ))
                    ) : (
                        // 列より長い言語の名前は左へはみ出させ、右の「棋譜の値」との間を保つ。
                        <span className="flex justify-end whitespace-nowrap">
                            {t("study.moveList.analysisColumn")}
                        </span>
                    )}
                    {hasSource && (
                        <span
                            className="whitespace-nowrap text-right"
                            title={t("study.moveList.recordedValueDescription")}
                        >
                            {t("study.moveList.recordedValueLabel")}
                        </span>
                    )}
                </div>

                <ol className="@container/list">
                    {Array.from({ length: Math.ceil(line.length / BLOCK_SIZE) }, (_, block) => (
                        <MoveRows
                            key={line[block * BLOCK_SIZE]}
                            start={block * BLOCK_SIZE}
                            line={line}
                            tree={tree}
                            storedNodes={doc.tree.nodes}
                            mainLineIds={mainLineIds}
                            moveNotation={moveNotation}
                            currentNodeId={
                                Math.floor(selectedIndex / BLOCK_SIZE) === block
                                    ? currentNodeId
                                    : undefined
                            }
                            live={Math.floor(liveIndex / BLOCK_SIZE) === block ? live : undefined}
                            currentRowRef={currentRowRef}
                            currentMoveButtonRef={currentMoveButtonRef}
                            selectRef={selectRef}
                            deleteRef={onRequestDeleteVariation ? deleteRef : undefined}
                            highlightKinds={highlightKinds.size > 0 ? highlightKinds : undefined}
                            treeRequests={treeRequests}
                            unsavedComments={unsavedComments?.size ? unsavedComments : undefined}
                            style={style}
                            rowGrid={rowGrid}
                            hasSource={hasSource}
                            selected={comparing ? comparison.selected : undefined}
                        />
                    ))}
                    {emptyHint && line.length === 1 && (
                        <li className="flex min-h-8 items-center px-1.5 text-sm text-wafuu-sumi-light">
                            {emptyHint}
                        </li>
                    )}
                </ol>
            </div>
        </section>
    );
}

// 手送りと読みの途中経過で一覧全体を毎回組み立てず、該当するまとまりだけを更新する。
// DOM は従来どおり全行を並べ、可変高の分岐・フォーカス・スクロールを保つ。
const BLOCK_SIZE = 32;
type DeleteRef = React.RefObject<StudyMoveListProps["onRequestDeleteVariation"]>;
function MoveRows({
    start,
    line,
    tree,
    storedNodes,
    mainLineIds,
    moveNotation,
    currentNodeId,
    live,
    currentRowRef,
    currentMoveButtonRef,
    selectRef,
    deleteRef,
    highlightKinds,
    treeRequests,
    unsavedComments,
    style,
    rowGrid,
    hasSource,
    selected,
}: Pick<
    StudyMoveListProps,
    | "line"
    | "tree"
    | "mainLineIds"
    | "live"
    | "currentMoveButtonRef"
    | "treeRequests"
    | "unsavedComments"
> & {
    start: number;
    storedNodes: StudyDocument["tree"]["nodes"];
    moveNotation: ReturnType<typeof useMoveDisplayNotation>;
    currentNodeId: string | undefined;
    currentRowRef: React.RefObject<HTMLLIElement | null>;
    selectRef: React.RefObject<StudyMoveListProps["onSelect"]>;
    deleteRef: DeleteRef | undefined;
    highlightKinds: StudyMoveListProps["highlightKinds"] | undefined;
    style: React.CSSProperties | undefined;
    rowGrid: string;
    hasSource: boolean;
    selected: StudyAiComparison["selected"] | undefined;
}) {
    "use memo";
    const comparing = selected !== undefined;
    return line.slice(start, start + BLOCK_SIZE).map((nodeId, offset) => {
        const index = start + offset;
        const node = tree.nodes.get(nodeId);
        if (!node) return null;
        const stored = Object.hasOwn(storedNodes, nodeId) ? storedNodes[nodeId] : undefined;
        const isCurrent = nodeId === currentNodeId;
        const parent = node.parentId ? tree.nodes.get(node.parentId) : undefined;
        const siblings =
            parent && parent.children.length > 1
                ? parent.children.filter((childId) => childId !== nodeId)
                : [];
        const kind = highlightKinds?.get(nodeId);
        return (
            <li key={nodeId} ref={isCurrent ? currentRowRef : undefined}>
                <MoveButton
                    nodeId={nodeId}
                    selectRef={selectRef}
                    buttonRef={isCurrent ? currentMoveButtonRef : undefined}
                    isCurrent={isCurrent}
                    style={style}
                    rowGrid={rowGrid}
                    tree={tree}
                    index={index}
                    notation={moveNotation}
                    kind={kind}
                    requested={treeRequests?.includes(nodeId)}
                    unsaved={unsavedComments?.get(nodeId)}
                    hasComment={!!stored && stored.comment !== ""}
                    evaluation={node.eval}
                    liveHere={live?.nodeId === nodeId ? live : undefined}
                    selected={selected}
                    hasSource={hasSource}
                    sourceScore={stored?.source?.score ?? null}
                />
                {siblings.length > 0 && (
                    // 分岐は同じ手数の別の手なので、親子に見える線は引かず、同じ手数を薄く添えて並べる。
                    <div>
                        <ul className="flex flex-col gap-0.5 py-0.5">
                            {siblings.map((siblingId) => (
                                <VariationButton
                                    key={siblingId}
                                    siblingId={siblingId}
                                    index={index}
                                    isMain={mainLineIds.has(siblingId)}
                                    comparing={comparing}
                                    requested={treeRequests?.includes(siblingId)}
                                    siblingLabel={studyMoveLabel(tree, siblingId, moveNotation)}
                                    length={studyVariationLength(tree, siblingId)}
                                    selectRef={selectRef}
                                    deleteRef={deleteRef}
                                />
                            ))}
                        </ul>
                    </div>
                )}
            </li>
        );
    });
}

// 選択位置や解析の更新では変化の表示が変わらない。手数・ラベルごとに再利用する。
function VariationButton({
    siblingId,
    index,
    isMain,
    comparing,
    requested,
    siblingLabel,
    length,
    selectRef,
    deleteRef,
}: {
    siblingId: string;
    index: number;
    isMain: boolean;
    comparing: boolean;
    requested: boolean | undefined;
    siblingLabel: string;
    length: number;
    selectRef: React.RefObject<StudyMoveListProps["onSelect"]>;
    deleteRef: DeleteRef | undefined;
}) {
    "use memo";
    return (
        <li className="flex items-center gap-1 border border-transparent pl-1.5 text-xs">
            <span
                aria-hidden="true"
                className={cn(
                    "shrink-0 text-right font-mono text-xs tabular-nums text-wafuu-sumi-light/60",
                    comparing ? "w-5" : "w-6",
                )}
            >
                {index}
            </span>
            <button
                type="button"
                onClick={() => selectRef.current(siblingId)}
                className="flex min-h-10 min-w-0 flex-1 flex-wrap content-center items-center gap-x-1.5 overflow-hidden rounded-md px-1.5 text-left text-wafuu-sumi-light transition-colors hover:bg-muted/60 hover:text-wafuu-sumi focus-visible:focus-ring-inset"
            >
                <span className="shrink-0 rounded border border-border bg-wafuu-washi px-1.5 text-xs">
                    {isMain
                        ? t("study.moveList.mainLineBadge")
                        : t("study.moveList.variationBadge")}
                </span>
                <span className="shrink-0 whitespace-nowrap text-wafuu-sumi">{siblingLabel}</span>
                {requested && <TreeMark />}
                {/* 欄が狭いときは手数を次の行へ送り、右の削除のボタンに文字を重ねない。 */}
                <span className="whitespace-nowrap">
                    {t("study.moveList.variationLengthLabel", { count: length })}
                </span>
            </button>
            {!isMain && deleteRef && (
                <StudyIconButton
                    label={t("study.moveList.deleteVariationButton", { move: siblingLabel })}
                    onClick={(event) => deleteRef.current?.(siblingId, event.currentTarget)}
                >
                    <TrashIcon />
                </StudyIconButton>
            )}
        </li>
    );
}

// 選択位置と解析中の値から分け、手送りのたびに全行の指し手表記を組み直さない。
function StudyMoveName({
    tree,
    nodeId,
    index,
    notation,
    kind,
    requested,
    unsaved,
    hasComment,
    tight,
}: {
    tree: KifuTree;
    nodeId: string;
    index: number;
    notation: ReturnType<typeof useMoveDisplayNotation>;
    kind: StudyHighlightKind | undefined;
    requested: boolean | undefined;
    unsaved: "over_limit" | "conflict" | undefined;
    hasComment: boolean;
    /** 値の列が 2 つある。狭い一覧では、コメントの印を指し手の横でなく印の列に出す。 */
    tight: boolean;
}) {
    const label = studyMoveLabel(tree, nodeId, notation);
    const origin = label.match(/\(\d\d\)$/)?.[0];
    return (
        <>
            <span className="text-right font-mono text-xs tabular-nums text-wafuu-sumi-light">
                {index === 0 ? "" : index}
            </span>
            <span className="relative flex justify-center">
                {hasComment && tight && (
                    <CommentIcon
                        className={cn(
                            "hidden text-wafuu-sumi-light @max-[16rem]/list:block",
                            kind
                                ? "absolute -right-1 -top-1.5 h-3 w-3 rounded-full bg-wafuu-washi"
                                : "h-3.5 w-3.5",
                        )}
                    />
                )}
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
            {/* 指し手は切らずに出す。狭いときは、折り返した移動元を高さで隠して先に省き、コメントなどの印は
                入る分だけ出す。 */}
            <span className="flex min-w-0 items-center gap-1 overflow-hidden">
                <span
                    title={label}
                    className="flex h-5 min-w-min flex-wrap overflow-hidden whitespace-nowrap text-wafuu-sumi"
                >
                    <span>{origin ? label.slice(0, -origin.length) : label}</span>
                    {/* 値の列が 2 つある狭い一覧では、コメントの印の有無で移動元が出たり消えたりしないよう、
                        どの行も出さない。 */}
                    {origin && (
                        <span className={cn(tight && "@max-[19.5rem]/list:hidden")}>{origin}</span>
                    )}
                </span>
                {requested && <TreeMark />}
                {unsaved && (
                    <span
                        role="img"
                        aria-label={
                            unsaved === "conflict"
                                ? t("study.moveList.unsavedDraftLabel")
                                : t("study.moveList.oversizedCommentLabel")
                        }
                        className="shrink-0 rounded border border-status-warning-border bg-status-warning-bg px-1 text-xs font-semibold leading-4 text-status-warning"
                    >
                        {t("study.moveList.unsavedBadge")}
                    </span>
                )}
                {hasComment && (
                    <span
                        role="img"
                        aria-label={t("study.moveList.hasCommentLabel")}
                        className="shrink-0"
                    >
                        <CommentIcon
                            className={cn(
                                "h-3.5 w-3.5 text-wafuu-sumi-light",
                                tight && "@max-[16rem]/list:hidden",
                            )}
                        />
                    </span>
                )}
            </span>
        </>
    );
}

// 読みの更新や手送りで、変化のない行の評価値まで整形し直さない。
function StudyMoveScores({
    nodeId,
    evaluation,
    liveHere,
    selected,
    hasSource,
    sourceScore,
}: {
    nodeId: string;
    evaluation: KifuNode["eval"];
    liveHere: StudyMoveListProps["live"];
    selected: StudyAiComparison["selected"] | undefined;
    hasSource: boolean;
    sourceScore: StudyScore | null;
}) {
    const comparing = selected !== undefined;
    const analysisText = liveHere
        ? formatStudyScore(liveHere.score)
        : formatEval(evaluation?.scoreCp, evaluation?.scoreMate);
    const analysisSide = !analysisText
        ? null
        : liveHere
          ? displayScoreSide(liveHere.score)
          : kifuEvalAdvantage(evaluation?.scoreCp, evaluation?.scoreMate);
    const scores = comparing
        ? selected.map((ai) => {
              if (ai.number === 1 && liveHere) return liveHere.score;
              const result = ai.results.get(nodeId)?.result;
              return result ? studyBestCandidate(result)?.score : null;
          })
        : [];
    const primarySide = studyScoreSide(scores[0]);
    const evaluationWinner = evaluation?.scoreMate != null ? analysisSide : null;
    const analysisMate = liveHere
        ? mateOf(liveHere.score)
        : evaluationWinner && evaluation?.scoreMate != null
          ? { winner: evaluationWinner, plies: Math.abs(evaluation.scoreMate) }
          : null;

    const sourceText = formatStudyScore(sourceScore);
    return (
        <>
            {comparing ? (
                selected.map((ai, i) => {
                    const side = studyScoreSide(scores[i]);
                    return (
                        <span
                            key={ai.key}
                            className={cn(
                                "whitespace-nowrap text-right font-mono text-xs tabular-nums",
                                primarySide && side && primarySide !== side && "font-bold",
                            )}
                        >
                            <span className="sr-only">
                                {t("study.moveList.aiEvaluationLabel", {
                                    name: ai.name,
                                })}
                            </span>
                            <CellScore
                                text={formatStudyScore(scores[i])}
                                mate={mateOf(scores[i])}
                            />
                        </span>
                    );
                })
            ) : (
                <span
                    className={cn(
                        "whitespace-nowrap text-right font-mono text-xs tabular-nums",
                        sideClass(analysisSide),
                    )}
                >
                    <span className="sr-only">{t("study.moveList.evaluationLabel")} </span>
                    <CellScore text={analysisText} mate={analysisMate} />
                </span>
            )}
            {hasSource && (
                <span
                    className={cn(
                        "whitespace-nowrap text-right font-mono text-xs tabular-nums opacity-70",
                        sideClass(sourceText ? displayScoreSide(sourceScore) : null),
                    )}
                >
                    <span className="sr-only">{t("study.moveList.recordedValueLabel")} </span>
                    <CellScore text={sourceText} mate={mateOf(sourceScore)} />
                </span>
            )}
        </>
    );
}

// 選択行と更新された評価の行だけボタンを組み直す。分岐の高さやキーボード移動はそのまま保つ。
function MoveButton({
    nodeId,
    selectRef,
    buttonRef,
    isCurrent,
    style,
    rowGrid,
    tree,
    index,
    notation,
    kind,
    requested,
    unsaved,
    hasComment,
    evaluation,
    liveHere,
    selected,
    hasSource,
    sourceScore,
}: Omit<React.ComponentProps<typeof StudyMoveName>, "tight"> &
    React.ComponentProps<typeof StudyMoveScores> & {
        selectRef: React.RefObject<StudyMoveListProps["onSelect"]>;
        buttonRef: StudyMoveListProps["currentMoveButtonRef"];
        isCurrent: boolean;
        style: React.CSSProperties | undefined;
        rowGrid: string;
    }) {
    "use memo";
    return (
        <button
            type="button"
            style={style}
            onClick={() => selectRef.current(nodeId)}
            ref={buttonRef}
            aria-current={isCurrent ? "true" : undefined}
            className={cn(
                rowGrid,
                "min-h-10 w-full content-center rounded-md border border-transparent px-1.5 py-1 text-left text-sm transition-colors md:min-h-0 hover:bg-muted/60 focus-visible:focus-ring-inset",
                isCurrent && "border-border bg-wafuu-kin/20",
            )}
        >
            <StudyMoveName
                tree={tree}
                nodeId={nodeId}
                index={index}
                notation={notation}
                kind={kind}
                requested={requested}
                unsaved={unsaved}
                hasComment={hasComment}
                tight={hasSource || selected !== undefined}
            />
            <StudyMoveScores
                nodeId={nodeId}
                evaluation={evaluation}
                liveHere={liveHere}
                selected={selected}
                hasSource={hasSource}
                sourceScore={sourceScore}
            />
        </button>
    );
}
