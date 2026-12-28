import { t } from "@shogi/i18n";
import { aheadText, bookReadText } from "@shogi/ui/components/book/BookCandidate";
import { BookMoveTree, type BookTreeBox } from "@shogi/ui/components/book/BookMoveTree";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { formatBookMove } from "@shogi/ui/notation/moveDisplay";
import { useEffect, useEffectEvent, useState } from "react";
import { SHOWN_MOVES } from "../layout";
import { candidateLabels } from "../moves/labels";
import { lineTo, useAheads } from "../moves/useAhead";
import type { MoveTable } from "../moves/useMoveTable";
import { isOutside } from "../similar/outside";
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
    none: t("bookPage.moves.none"),
    limit: t("bookPage.tree.limit"),
    repetition: t("bookPage.moves.repetition"),
});

const treeLabels = () => ({
    tree: t("book.graph.graphLabel"),
    start: t("book.graph.startMarkerLabel"),
    ply: (n: number) => t("bookPage.viewer.ply", { n }),
    value: t("bookPage.tree.value"),
    ahead: t("bookPage.moves.ahead"),
    noValue: t("bookPage.moves.noValue"),
    open: (move: string) => t("bookPage.tree.open", { move }),
    close: (move: string) => t("book.graph.collapseBranchButton", { move }),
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
        found: isShown ? found : [],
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

    /** 箱の局面までの手順。 */
    const lineOf = (id: number) => {
        const { ply, moves } = routeTo(nodes, id);
        const before = lineTo(viewer, ply);
        return { ...before, moves: [...before.moves, ...moves] };
    };
    /** 見えている手の、先の長さ。いまの局面に近い所から調べる。 */
    const ahead = useAheads(
        nodes
            .filter(
                // 前の手が左に隠れていても、見えている手の先は書く。
                ({ key, children }) =>
                    reached.has(key) || children.some((id) => reached.has(nodes[id].key)),
            )
            .filter(({ children }) => children.some((id) => nodes[id].move))
            .sort((a, b) => Math.abs(a.ply - current.ply) - Math.abs(b.ply - current.ply))
            .map(({ children }) => ({
                line: lineOf(nodes[children[0]].parent),
                moves: children.flatMap((id) => (nodes[id].move ? (nodes[id].usi ?? []) : [])),
            })),
    );

    function describe(id: number): BookTreeBox {
        const node: TreeNode = nodes[id];
        const { kind, ply, before, usi, move, hidden, back, onPath, parent, children } = node;
        if (kind === "note") {
            const text =
                back === null
                    ? t("bookPage.similar.bookEnd")
                    : t("bookPage.tree.back", { n: back });
            return { text, label: text };
        }
        if (kind === "fold") {
            const text = t("bookPage.moves.fold");
            return { text, label: `${t("bookPage.viewer.ply", { n: ply })} ${text}` };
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
        const name = formatBookMove(before, usi, notation, nodes[parent].usi);
        const then = ahead(lineOf(parent), usi);
        // 途中から棋譜と違う手順でも、同じ手数に同じ手が出てくる。
        const played = !onPath && nodes[parent].onPath && kifuMoveAt(view, ply - 1) === usi;
        const isCandidate = parent === now && isShown;
        const read = isCandidate ? reading?.placed.find((at) => at.usi === usi) : undefined;
        const labels = candidateLabels();
        // 通り過ぎた手と、先の分かれた枝を並べた手には、1 本の筋の長さを書かない。
        const counts = (!onPath || ply > current.ply) && children.length < 2;
        const outside = !onPath || isOutside(line, ply - line[0].ply);
        // 検討の間、次の手の列の右の数は、今の読みだけにする。
        const hidesAhead = comparing && isShown && ply === current.ply + 1;
        const tag = {
            book: undefined,
            added: t("bookPage.tree.added"),
            revised: t("bookPage.tree.revised"),
        }[move?.origin ?? "book"];
        return {
            text: name,
            label: t("bookPage.line.move", { n: ply, move: name }),
            detail: [
                move?.value != null && t("bookPage.moves.value", { value: signed(move.value) }),
                move?.origin === "added" && t("bookPage.moves.added"),
                move?.origin === "revised" && t("bookPage.moves.revised"),
                move === null && outside && t("bookPage.line.outside"),
                played && t("bookPage.moves.record"),
                read && bookReadText(read.score, labels),
            ]
                .filter(Boolean)
                .join(" "),
            mark: before.turn === "sente" ? "☗" : "☖",
            value: move ? move.value : read && null,
            ahead: then && counts && !hidesAhead ? aheadText(then, aheadLabels()) : undefined,
            read: read && { score: read.score, mate: labels.mate },
            best: isCandidate && usi === best,
            played,
            tag,
            note: move || read || !outside ? undefined : t("bookPage.line.outside"),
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
            onMore={(id) => {
                const { kind, parent } = nodes[id];
                tree.setFolds((folds) => showAll(folds, nodes[parent].key, kind === "more"));
            }}
            onHover={(id) => setPreview(id === null ? null : nodes[id].usi)}
            onReach={setReach}
            contain={layout.pageHeight === layout.h}
            labels={{
                ...treeLabels(),
                reads: comparing
                    ? { value: t("bookPage.analyze.book"), ahead: t("bookPage.analyze.reading") }
                    : undefined,
            }}
        />
    );
}
