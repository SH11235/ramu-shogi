import { t } from "@shogi/i18n";
import { BookMoveTree, type BookTreeBox } from "@shogi/ui/components/book/BookMoveTree";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { formatBookMove } from "@shogi/ui/notation/moveDisplay";
import { useEffect, useEffectEvent, useState } from "react";
import { BOOK_ROW_HEIGHT } from "../layout";
import { kifuMoveAt } from "../view";
import { useBookViewer } from "../viewer/context";
import { signed } from "../viewer/values";
import { buildTree, createFollow, routeTo, showAll, type TreeNode, toggleFold } from "./model";
import { useTreeReads } from "./reader";
import type { TreeView } from "./useTreeView";

/** 1 位との差がこれを超える手は、薄い字にする。表と同じ。 */
const FAR = 30;
/** 開いた所に、まず出す手の数の範囲。 */
const MIN_SHOWN = 4;
const MAX_SHOWN = 8;
/** 手数の行と、上下の余白。 */
const AROUND_ROWS = 44;

/** 前の手とその候補手が、縦に送らずに入る数。 */
const shownIn = (height: number) =>
    Math.max(
        MIN_SHOWN,
        Math.min(Math.floor(((height - AROUND_ROWS) / BOOK_ROW_HEIGHT - 1) / 2), MAX_SHOWN),
    );

const treeLabels = () => ({
    tree: t("book.graph.graphLabel"),
    start: t("book.graph.startMarkerLabel"),
    ply: (n: number) => t("bookPage.viewer.ply", { n }),
    value: t("bookPage.similar.score"),
    loss: t("bookPage.moves.loss"),
    noValue: t("bookPage.moves.noValue"),
    open: (move: string) => t("bookPage.tree.open", { move }),
    close: (move: string) => t("book.graph.collapseBranchButton", { move }),
    zoomIn: t("book.graph.zoomInButton"),
    zoomOut: t("book.graph.zoomOutButton"),
    toCurrent: t("bookPage.tree.toCurrent"),
});

interface TreePanelProps {
    tree: TreeView;
    /** 木に使える高さ。 */
    height: number;
}

/** いまの手順を幹にした、定跡の木。手を押すと、その局面へ移る。 */
export function TreePanel({ tree, height }: TreePanelProps) {
    const viewer = useBookViewer();
    const { book, state, line, view, layout, current, settled, actions, setPreview } = viewer;
    const notation = useMoveDisplayNotation();
    const phone = layout.kind === "phone";
    const [follow] = useState(createFollow);
    const { reads, request } = useTreeReads(book, state.additions);
    const { nodes, current: now } = buildTree({
        line,
        ply: current.ply,
        reads,
        folds: tree.folds,
        limit: shownIn(height),
        keep: (ply) => kifuMoveAt(view, ply),
        follow,
    });

    const [reach, setReach] = useState<readonly string[]>([]);
    const reached = new Set(reach);
    const wanted = nodes
        .filter(({ key, unread }) => unread !== null && reached.has(key))
        // いまの局面から先を、近い手から読む。通り過ぎた所は後にする。
        .sort(
            (a, b) => Number(a.ply <= current.ply) - Number(b.ply <= current.ply) || a.ply - b.ply,
        )
        .map(({ unread }) => unread)
        .join("\n");
    const read = useEffectEvent((sfens: string) =>
        request(settled ? sfens.split("\n").filter(Boolean) : null),
    );
    useEffect(() => read(wanted), [wanted, settled]);

    function describe(id: number): BookTreeBox {
        const node: TreeNode = nodes[id];
        const { kind, ply, before, usi, move, hidden, same, onPath, parent } = node;
        if (kind === "note" && same) {
            const n = same.ply;
            const text = same.back
                ? t("bookPage.tree.back", { n })
                : t("bookPage.tree.joins", { n });
            return { text, label: text };
        }
        if (kind === "more") {
            return {
                text: t("bookPage.line.moreCount", { n: hidden }),
                label: t("bookPage.line.moreAt", { n: ply, more: hidden }),
            };
        }
        if (usi === null) {
            return { text: t("book.graph.startMarkerLabel"), label: t("bookPage.viewer.start") };
        }
        const name = formatBookMove(before, usi, notation);
        const loss = move?.loss ?? null;
        const candidate = parent === now && move !== null;
        const played = !onPath && kifuMoveAt(view, ply - 1) === usi;
        return {
            text: name,
            label: t("bookPage.line.move", { n: ply, move: name }),
            detail: [
                move?.value != null && t("bookPage.moves.value", { value: signed(move.value) }),
                move && move.origin !== "book" && t("bookPage.moves.added"),
            ]
                .filter(Boolean)
                .join(" "),
            mark: before.turn === "sente" ? "☗" : "☖",
            value: move ? move.value : undefined,
            loss: candidate && !played ? loss : undefined,
            tag:
                move === null
                    ? t("bookPage.line.unranked")
                    : played
                      ? t("bookPage.moves.played")
                      : undefined,
            added: move !== null && move.origin !== "book",
            faded: loss !== null && loss > FAR,
        };
    }

    function select(id: number) {
        const { ply, onPath } = nodes[id];
        if (onPath) return actions.goTo(ply);
        const { ply: from, moves } = routeTo(nodes, id);
        const [first, ...then] = moves;
        actions.choose(first, from, then);
    }

    return (
        <BookMoveTree
            nodes={nodes}
            describe={describe}
            current={now}
            startPly={line[0].ply}
            // スマホでは、これより縮めると押せる大きさにならない。
            zoom={phone ? 1 : tree.zoom}
            onZoom={phone ? undefined : tree.setZoom}
            onSelect={select}
            onToggle={(id) =>
                tree.setFolds((folds) => toggleFold(folds, nodes[id].key, nodes[id].fan === true))
            }
            onMore={(id) => tree.setFolds((folds) => showAll(folds, nodes[nodes[id].parent].key))}
            onHover={(id) => setPreview(id === null ? null : nodes[id].usi)}
            onReach={setReach}
            contain={layout.pageHeight === layout.h}
            labels={treeLabels()}
        />
    );
}
