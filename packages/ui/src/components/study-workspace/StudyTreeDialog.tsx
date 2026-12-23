import {
    type KifuTree,
    kifuEvalToStudyScore,
    type StudyScore,
    type StudyTree,
} from "@shogi/app-core";
import { t } from "@shogi/i18n";
import type { KeyboardEvent, ReactElement, ReactNode, RefObject } from "react";
import { useState } from "react";
import type { MoveDisplayNotation } from "../../notation/moveDisplay";
import { type BookTreeBoardRenderer, BookTreeGraph } from "../book-tree-viewer/BookTreeGraph";
import type { JumpKind } from "../book-tree-viewer/BookTreeJump";
import { moveLabel } from "../book-tree-viewer/bookLabels";
import { Button } from "../button";
import { Dialog, DialogClose, DialogContent, DialogTitle } from "../dialog";
import { RamRunningIcon } from "../ram-running-icon";
import { useLocalStorage } from "../shogi-match/hooks/useLocalStorage";
import { useMoveDisplayNotation } from "../shogi-match/hooks/useMoveNotation";
import { StudyExitTable, useExitTableState } from "./StudyExitTable";
import { type StudyBandLine, studyBandScoreColor } from "./StudyPositionBand";
import { studyExits } from "./studyExits";
import { studyGraphFromKifuTree } from "./studyTreeGraph";
import { formatStudyScore, studyScoreSide } from "./studyView";

/**
 * 研究ノートの本譜と変化を、定跡の木と同じ図で画面いっぱいに描く。木で選んだ手は、そのまま研究ノートの
 * いまの局面になる（閉じると、盤はその局面のまま）。`renderBoard` を渡すと、局面の欄の盤で手を指して
 * 変化を足せる。
 */
type StudyTreeProps = {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    tree: KifuTree;
    currentNodeId: string;
    onSelect: (nodeId: string) => void;
    flipBoard: boolean;
    /**
     * 閉じたときにフォーカスを戻す要素（開いたボタン）。開くボタンを Radix の Trigger にしていないので、
     * Radix は戻さない。クリックでボタンにフォーカスが移らないブラウザもあるので、押された要素を渡す。
     */
    returnFocus: RefObject<HTMLElement | null>;
    /** 局面の欄に置く、駒を動かせる盤（いまの局面）。省くと見るだけの盤。 */
    renderBoard?: BookTreeBoardRenderer;
    /** 盤を表示できることとは別に、研究ノートに手を書き込めるか。 */
    canAddMoves?: boolean;
    storedTree: StudyTree;
    live?: { nodeId: string; score: StudyScore | null };
    reading?: boolean;
    readingLine?: StudyBandLine | null;
    boardFooter?: ReactNode;
    /** 盤で読み筋をたどっている間の表題と、手の送り（矢印キーは木でなく読み筋を送る）。 */
    walk?: { title: string; onBack: () => void; onForward: () => void };
    /** 盤が選んでいる手の局面と違うとき（解き直しの答えの局面）の、盤の見出し。 */
    boardTitle?: string;
};

export function StudyTreeDialog(props: StudyTreeProps): ReactElement {
    const { open, onOpenChange, tree, storedTree, currentNodeId, onSelect, returnFocus, walk } =
        props;
    const boardTitle = walk?.title ?? props.boardTitle;
    const notation = useMoveDisplayNotation();
    const { graph, getRows } = useStudyGraph(open, tree, storedTree, notation);
    const selected = graph?.indexOf.get(currentNodeId) ?? 0;
    const node = graph?.tree.nodes[selected];
    const select = (index: number) => {
        const id = graph?.ids[index];
        // 読み筋をたどっている間は、いまの手を選び直しても読み筋を終える。
        if (id !== undefined && (id !== currentNodeId || walk)) onSelect(id);
    };
    // ←→ で手を戻す・進める（進むのは先頭の子）、↑↓ で同じ局面からの別の手へ移る。
    function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
        if (!graph || !node || event.altKey || event.ctrlKey || event.metaKey) return;
        if (walk) {
            if (!event.key.startsWith("Arrow")) return;
            event.preventDefault();
            if (event.key === "ArrowLeft" || event.key === "ArrowUp") walk.onBack();
            else walk.onForward();
            return;
        }
        const siblings = node.parent === null ? [] : graph.tree.nodes[node.parent].children;
        const at = siblings.indexOf(node.id);
        const next: Record<string, number | null | undefined> = {
            ArrowLeft: node.parent,
            ArrowRight: node.children[0],
            ArrowUp: siblings[at - 1],
            ArrowDown: siblings[at + 1],
        };
        if (!(event.key in next)) return;
        event.preventDefault();
        const target = next[event.key];
        if (target !== null && target !== undefined) select(target);
    }
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            {/* 木の中のどこにフォーカスがあっても矢印キーで手を移れるように、画面全体で受ける。 */}
            <DialogContent
                onKeyDown={onKeyDown}
                onEscapeKeyDown={(event) => {
                    if (
                        document.activeElement?.closest(
                            '[data-tree-jump="overlay"], [data-board-cancels-escape]',
                        )
                    )
                        event.preventDefault();
                }}
                onCloseAutoFocus={(event) => {
                    event.preventDefault();
                    if (returnFocus.current?.isConnected) returnFocus.current.focus();
                }}
                className="top-0 left-0 flex h-dvh max-h-none w-full translate-x-0 translate-y-0 flex-col gap-2 rounded-none border-0 bg-background p-3 text-wafuu-sumi"
            >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <DialogTitle className="shrink-0 whitespace-nowrap font-display text-base">
                        {t("study.treeDialog.title")}
                    </DialogTitle>
                    <output className="min-w-0 flex-1 truncate text-sm lg:flex-none">
                        {boardTitle !== undefined
                            ? boardTitle
                            : !graph || !node || node.parent === null
                              ? t("study.position.startLabel")
                              : t("study.position.moveLabel", {
                                    ply: (node.position.ply ?? 1) - 1,
                                    move: moveLabel(graph.tree, node, notation),
                                })}
                    </output>
                    <p className="hidden min-w-0 flex-1 truncate text-xs text-wafuu-sumi-light lg:block">
                        {!walk && t("study.treeDialog.keyboardInstructions")}
                    </p>
                    <DialogClose asChild>
                        <Button autoFocus variant="outline" size="sm" className="ml-auto shrink-0">
                            {t("study.treeDialog.backToBoardButton")}
                        </Button>
                    </DialogClose>
                </div>
                {graph && (
                    <StudyGraph
                        graph={graph}
                        getRows={getRows}
                        selected={selected}
                        select={select}
                        options={props}
                    />
                )}
            </DialogContent>
        </Dialog>
    );
}

function useStudyGraph(
    open: boolean,
    tree: KifuTree,
    storedTree: StudyTree,
    notation: MoveDisplayNotation,
) {
    "use memo";
    // 閉じている間は木を写さない（研究ノートを編集するたびに写し直さないように）。
    const graph = open ? studyGraphFromKifuTree(tree) : null;
    const getRows = () =>
        graph
            ? studyExits(
                  graph.tree,
                  (index) => {
                      const id = graph.ids[index];
                      const node = tree.nodes.get(id);
                      return {
                          id,
                          source: storedTree.nodes[id]?.source?.score ?? null,
                          analysis: node
                              ? kifuEvalToStudyScore(node.eval, node.positionAfter.turn)
                              : null,
                      };
                  },
                  notation,
              )
            : [];
    return { graph, getRows };
}

function StudyGraph({
    graph,
    getRows,
    selected,
    select,
    options,
}: {
    options: StudyTreeProps;
    graph: NonNullable<ReturnType<typeof useStudyGraph>["graph"]>;
    getRows: ReturnType<typeof useStudyGraph>["getRows"];
    selected: number;
    select: (index: number) => void;
}) {
    const { boardFooter, storedTree, currentNodeId, live, flipBoard, renderBoard, onOpenChange } =
        options;
    const [kind, setKind] = useState<JumpKind>("forks");
    const exitState = useExitTableState();
    const [storedPositionVisible, setPositionVisible] = useLocalStorage<unknown>(
        "shogi:studyTreePosition",
        true,
        false,
    );
    // 明示的に非表示にした場合だけ隠す。既定・古い保存値は、開くだけでは書き直さない。
    const positionVisible = storedPositionVisible !== false;
    const [listVisible, setListVisible] = useLocalStorage("shogi:studyTreeList", true);
    return (
        <BookTreeGraph
            nodeIds={graph.ids}
            tree={graph.tree}
            boardFooter={boardFooter}
            readingSummary={
                (options.reading ||
                    options.readingLine?.score ||
                    options.readingLine?.bestMove) && (
                    <output
                        aria-label={t("study.treeDialog.readingRegionLabel")}
                        aria-live="off"
                        className="flex items-center gap-1 rounded-md border border-border bg-wafuu-washi-warm px-1.5 py-1 tabular-nums"
                    >
                        {options.reading && <RamRunningIcon />}
                        <span className="flex min-w-0 flex-col">
                            <span>
                                {options.reading
                                    ? t("study.treeDialog.readingLabel")
                                    : t("study.treeDialog.recordedLabel")}
                            </span>
                            <span className="truncate">
                                <span className={studyBandScoreColor(options.readingLine)}>
                                    {formatStudyScore(options.readingLine?.score ?? null)}
                                </span>{" "}
                                {options.readingLine?.depth != null &&
                                    t("study.treeDialog.depthLabel", {
                                        depth: options.readingLine.depth,
                                    })}
                            </span>
                        </span>
                    </output>
                )
            }
            studyJump={{
                positionVisible,
                setPositionVisible,
                listVisible,
                setListVisible,
                kind,
                onKindChange: setKind,
                canAddMoves: Boolean(renderBoard && options.canAddMoves),
                nodeIds: graph.ids,
                bookmarked: new Set(
                    graph.ids.flatMap((id, index) =>
                        storedTree.nodes[id]?.bookmarked ? [index] : [],
                    ),
                ),
                exits: (jump) => (
                    <StudyExitTable
                        state={exitState}
                        getRows={getRows}
                        live={live}
                        selected={currentNodeId}
                        onSelect={(id) => {
                            const index = graph.indexOf.get(id);
                            if (index !== undefined) jump(index);
                        }}
                    />
                ),
            }}
            valueFor={(node) => {
                if (!live || graph.ids[node.id] !== live.nodeId) return graph.valueFor(node);
                if (!live.score)
                    return {
                        ...(graph.valueFor(node) ?? { value: 0, text: "—" }),
                        live: true,
                    };
                const side = studyScoreSide(live.score);
                return {
                    value: side === "sente" ? 1 : side === "gote" ? -1 : 0,
                    text: formatStudyScore(live.score) || "—",
                    live: true,
                };
            }}
            label={t("study.treeDialog.openButton")}
            selected={selected}
            onSelect={select}
            flipBoard={flipBoard}
            explore
            pinnedBoard={
                options.walk && { hint: t("study.pvWalk.label"), title: options.walk.title }
            }
            boardTitle={options.boardTitle}
            renderBoard={renderBoard}
            onActivate={(index) => {
                // 読み筋をたどっている間は、盤に出しているその局面のまま閉じる。
                if (!options.walk) select(index);
                onOpenChange(false);
            }}
            className="flex-1 rounded-lg border border-border bg-wafuu-washi"
        />
    );
}
