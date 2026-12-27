import { t } from "@shogi/i18n";
import { aheadText, bookReadText } from "@shogi/ui/components/book/BookCandidate";
import { BookMoveTree, type BookTreeBox } from "@shogi/ui/components/book/BookMoveTree";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { formatBookMove } from "@shogi/ui/notation/moveDisplay";
import { useEffect, useEffectEvent, useState } from "react";
import { SHOWN_MOVES } from "../layout";
import { candidateLabels, pastDepth } from "../moves/labels";
import { useAheads } from "../moves/useAhead";
import type { MoveTable } from "../moves/useMoveTable";
import { kifuMoveAt } from "../view";
import { useBookViewer } from "../viewer/context";
import { signed } from "../viewer/values";
import { buildTree, createFollow, routeTo, showAll, type TreeNode, toggleFold } from "./model";
import { useTreeReads } from "./reader";
import type { TreeView } from "./useTreeView";

/** 木の 1 行の高さと、手数の行と上下の余白。 */
const ROW = 40;
const AROUND_ROWS = 44;
const MIN_SHOWN = 4;
/** いまの局面の前に、並びのほかの手が占める行の数。 */
const ROWS_BEFORE = 4;

/** いまの手の並びと、その候補手が、縦に送らずに入る数。 */
const shownIn = (height: number) =>
    Math.max(
        MIN_SHOWN,
        Math.min(Math.floor((height - AROUND_ROWS) / ROW) - ROWS_BEFORE, SHOWN_MOVES),
    );

const aheadLabels = () => ({
    count: (n: number) => t("bookPage.tree.plies", { n }),
    none: t("bookPage.moves.noAhead"),
    merge: () => t("bookPage.tree.merge"),
    limit: t("bookPage.tree.limit"),
    repetition: t("bookPage.moves.repetition"),
});

const treeLabels = () => ({
    tree: t("book.graph.graphLabel"),
    start: t("book.graph.startMarkerLabel"),
    ply: (n: number) => t("bookPage.viewer.ply", { n }),
    value: t("bookPage.tree.value"),
    ahead: t("bookPage.tree.ahead"),
    noValue: t("bookPage.moves.noValue"),
    open: (move: string) => t("bookPage.tree.open", { move }),
    close: (move: string) => t("book.graph.collapseBranchButton", { move }),
    zoomIn: t("book.graph.zoomInButton"),
    zoomOut: t("book.graph.zoomOutButton"),
    toCurrent: t("bookPage.tree.toCurrent"),
});

interface TreePanelProps {
    table: MoveTable;
    tree: TreeView;
    /** 木に使える高さ。 */
    height: number;
}

/** いまの手順を幹にした、定跡の木。手を押すと、その局面へ移る。 */
export function TreePanel({ table, tree, height }: TreePanelProps) {
    const viewer = useBookViewer();
    const { book, state, line, view, layout, current, settled, actions, setPreview } = viewer;
    const notation = useMoveDisplayNotation();
    const phone = layout.kind === "phone";
    const [follow] = useState(createFollow);
    // 移った局面の候補手が届くまで、表は前の局面のまま。
    const { reads: comparing, reading, found, best } = table;
    const isShown = table.at.sfen === current.sfen;
    const { reads, request } = useTreeReads(book, state.additions);
    const { nodes, current: now } = buildTree({
        line,
        ply: current.ply,
        reads,
        folds: tree.folds,
        limit: shownIn(height),
        keep: (ply) => kifuMoveAt(view, ply),
        found: isShown ? found.map(({ usi }) => usi) : [],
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

    /** 手順の上の局面から分かれる手の、先の長さ。いまの局面に近い所から調べる。 */
    const ahead = useAheads(
        nodes
            .filter(
                // 前の手が左に隠れる狭い枠でも、いまの手の先は書く。
                ({ key, onPath }, id) => onPath && (reached.has(key) || id === nodes[now].parent),
            )
            .map(({ ply, children }) => ({
                ply,
                sfen: line[ply - line[0].ply].sfen,
                moves: children.flatMap((id) => (nodes[id].move ? (nodes[id].usi ?? []) : [])),
            }))
            .sort((a, b) => Math.abs(a.ply - current.ply) - Math.abs(b.ply - current.ply)),
    );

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
        const then = nodes[parent].onPath ? ahead(ply - 1, usi) : undefined;
        // 途中から棋譜と違う手順でも、同じ手数に同じ手が出てくる。
        const played = !onPath && nodes[parent].onPath && kifuMoveAt(view, ply - 1) === usi;
        const isCandidate = parent === now && isShown;
        const read = isCandidate ? reading?.placed.find((at) => at.usi === usi) : undefined;
        const labels = candidateLabels();
        return {
            text: name,
            label: t("bookPage.line.move", { n: ply, move: name }),
            detail: [
                move?.value != null && t("bookPage.moves.value", { value: signed(move.value) }),
                move && move.origin !== "book" && t("bookPage.moves.added"),
                move === null && labels.outside,
                played && t("bookPage.moves.record"),
                read && bookReadText(read.score, labels),
                read && pastDepth(read, reading),
            ]
                .filter(Boolean)
                .join(" "),
            mark: before.turn === "sente" ? "☗" : "☖",
            value: move ? move.value : read && null,
            ahead: then && !(isCandidate && comparing) ? aheadText(then, aheadLabels()) : undefined,
            read: read && {
                score: read.score,
                past: pastDepth(read, reading),
                mate: labels.mate,
            },
            best: isCandidate && usi === best,
            tag:
                move === null
                    ? read
                        ? undefined
                        : labels.outside
                    : played
                      ? t("bookPage.moves.played")
                      : undefined,
            added: move !== null && move.origin !== "book",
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
            labels={{
                ...treeLabels(),
                ...(comparing && {
                    value: t("bookPage.analyze.book"),
                    ahead: t("bookPage.analyze.reading"),
                }),
            }}
        />
    );
}
