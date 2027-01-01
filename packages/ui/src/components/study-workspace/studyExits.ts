import type { BookTree, Player, StudyScore } from "@shogi/app-core";
import { type SimpleMessageId, t } from "@shogi/i18n";
import type { MoveDisplayNotation } from "../../notation/moveDisplay";
import { moveLabel } from "../book-tree-viewer/bookLabels";

export const exitColumns = {
    ply: "study.exitTable.moveColumn",
    analysis: "study.exitTable.analysisColumn",
    source: "study.moveList.recordedValueLabel",
} as const satisfies Record<string, SimpleMessageId>;
export type ExitColumn = keyof typeof exitColumns;
export interface ExitRow {
    id: string;
    ply: number;
    label: string;
    mover: Player;
    unextended: boolean;
    analysis: StudyScore | null;
    source: StudyScore | null;
}

export function studyExits(
    tree: BookTree,
    scores: (id: number) => Pick<ExitRow, "id" | "analysis" | "source">,
    notation: MoveDisplayNotation,
): ExitRow[] {
    const rows: ExitRow[] = [];
    for (const node of tree.nodes) {
        if (node.parent === null) continue;
        if (node.children.length) continue;
        const siblings = tree.nodes[node.parent].children;
        rows.push({
            unextended:
                siblings[0] !== node.id ||
                siblings.some((id) => tree.nodes[id].children.length > 0),
            ply: (node.position.ply ?? 1) - 1,
            label: moveLabel(tree, node, notation),
            mover: tree.nodes[node.parent].position.turn,
            ...scores(node.id),
        });
    }
    return rows;
}

export function compareScores(a: StudyScore, b: StudyScore): number {
    if (a.kind === "cp" && b.kind === "cp") return a.value - b.value;
    const rank = (s: StudyScore) => (s.kind === "cp" ? 0 : s.winner === "sente" ? 1 : -1);
    if (a.kind === "mate" && b.kind === "mate" && a.winner === b.winner) {
        return rank(a) * ((b.plies ?? Infinity) - (a.plies ?? Infinity)) || 0;
    }
    return rank(a) - rank(b);
}

export interface ExitLive {
    nodeId: string;
    score: StudyScore | null;
}

function orderRows(rows: ExitRow[], column: ExitColumn, descending: boolean) {
    const direction = descending ? -1 : 1;
    return [...rows].sort((a, b) => {
        if (column === "ply") return direction * (a.ply - b.ply);
        const left = a[column],
            right = b[column];
        if (!!left !== !!right) return left ? -1 : 1;
        return (left && right ? direction * compareScores(left, right) : 0) || a.ply - b.ply;
    });
}

export function sortExits(
    rows: ExitRow[],
    column: ExitColumn,
    descending: boolean,
    live?: ExitLive,
) {
    if (column !== "analysis") return { column, descending, snapshot: null };
    const values = live?.score
        ? rows.map((row) => (row.id === live.nodeId ? { ...row, analysis: live.score } : row))
        : rows;
    const snapshot = new Map(
        orderRows(values, column, descending).map((row) => [row.id, row.analysis]),
    );
    return { column, descending, snapshot };
}

export function exitView(
    rows: ExitRow[],
    sort: ReturnType<typeof sortExits>,
    mover: Player | "both",
    excludeUnextended: boolean,
) {
    const byId = new Map(rows.map((row) => [row.id, row]));
    const snapshot = sort.snapshot;
    const ids = snapshot
        ? [...snapshot.keys(), ...rows.filter((row) => !snapshot.has(row.id)).map((row) => row.id)]
        : orderRows(rows, sort.column, sort.descending).map((row) => row.id);
    const visible: ExitRow[] = [];
    const baseline = new Map<string, StudyScore | null>();
    const changedIds = new Set<string>();
    let missing = 0;
    let excludedCandidates = 0;
    for (const id of ids) {
        const row = byId.get(id);
        if (!row || (mover !== "both" && mover !== row.mover)) continue;
        if (excludeUnextended && row.unextended) {
            excludedCandidates++;
            continue;
        }
        visible.push(row);
        if (sort.column !== "ply" && !row[sort.column]) missing++;
        const old = snapshot?.has(id) ? (snapshot.get(id) ?? null) : row.analysis;
        baseline.set(id, old);
        if (
            sort.column === "analysis" &&
            (!snapshot?.has(id) ||
                (old && row.analysis
                    ? compareScores(old, row.analysis) !== 0
                    : old !== row.analysis))
        )
            changedIds.add(row.id);
    }
    const empty = excludedCandidates
        ? t("study.exitTable.noExitsAfterFilterLabel")
        : mover === "both"
          ? t("study.exitTable.noExitsLabel")
          : t("study.exitTable.noExitsByMoverLabel", { mover });
    return {
        excludedCandidates,
        hasUnextended: rows.some((row) => row.unextended),
        visible,
        byId,
        baseline,
        changedIds,
        missing,
        empty,
    };
}

export function exitStatus(
    view: ReturnType<typeof exitView>,
    sort: ReturnType<typeof sortExits>,
    live?: ExitLive,
) {
    let changed = view.changedIds.size;
    let missing = view.missing;
    if (sort.column === "analysis" && live?.score && view.baseline.has(live.nodeId)) {
        const old = view.baseline.get(live.nodeId);
        if (view.changedIds.has(live.nodeId)) changed--;
        if (!sort.snapshot?.has(live.nodeId) || !old || compareScores(old, live.score) !== 0)
            changed++;
        if (!view.byId.get(live.nodeId)?.analysis) missing--;
    }
    const direction =
        sort.column === "ply"
            ? sort.descending
                ? t("study.exitTable.longestFirstLabel")
                : t("study.exitTable.shortestFirstLabel")
            : sort.descending
              ? t("study.exitTable.highestFirstLabel")
              : t("study.exitTable.lowestFirstLabel");
    return {
        changed: changed > 0,
        status: changed
            ? t("study.exitTable.staleOrderNotice")
            : t("study.exitTable.orderStatus", {
                  count: view.visible.length,
                  excluded: view.excludedCandidates,
                  column: t(exitColumns[sort.column]),
                  direction,
                  missing,
              }),
    };
}
