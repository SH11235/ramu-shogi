import { type BookTree, isPassMove, type Player, type StudyScore } from "@shogi/app-core";
import { moveLabel } from "../book-tree-viewer/bookLabels";

export const exitColumns = { ply: "手数・指し手", analysis: "解析", source: "取り込んだ値" };
export type ExitColumn = keyof typeof exitColumns;
export interface ExitRow {
    id: string;
    ply: number;
    label: string;
    mover: Player;
    pass: boolean;
    unextended: boolean;
    analysis: StudyScore | null;
    source: StudyScore | null;
}

export function studyExits(
    tree: BookTree,
    scores: (id: number) => Pick<ExitRow, "id" | "analysis" | "source">,
): ExitRow[] {
    const passes = new Set<number>();
    const rows: ExitRow[] = [];
    for (const node of tree.nodes) {
        if (node.parent === null) continue;
        if (passes.has(node.parent) || isPassMove(node.move ?? "")) passes.add(node.id);
        if (node.children.length) continue;
        const siblings = tree.nodes[node.parent].children;
        rows.push({
            unextended:
                siblings[0] !== node.id ||
                siblings.some((id) => tree.nodes[id].children.length > 0),
            ply: (node.position.ply ?? 1) - 1,
            label: moveLabel(tree, node),
            mover: tree.nodes[node.parent].position.turn,
            pass: passes.has(node.id),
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
    excludePass: boolean,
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
    let excludedPass = false;
    for (const id of ids) {
        const row = byId.get(id);
        if (!row || (mover !== "both" && mover !== row.mover)) continue;
        if (excludePass && row.pass) {
            excludedPass = true;
            continue;
        }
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
    const exclusions = [
        ...(excludedPass ? ["パスを含む線"] : []),
        ...(excludedCandidates ? ["伸ばしていない候補"] : []),
    ];
    const empty = exclusions.length
        ? `${exclusions.join("と")}を除いたので、出口はありません`
        : mover === "both"
          ? "出口はありません"
          : `${mover === "sente" ? "先手" : "後手"}の手で終わる出口はありません`;
    return {
        excludedCandidates,
        hasUnextended: rows.some((row) => row.unextended),
        visible,
        byId,
        baseline,
        changedIds,
        missing,
        empty,
        hasPass: rows.some((row) => row.pass),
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
                ? "長い順"
                : "短い順"
            : sort.descending
              ? "大きい順（先手よし）"
              : "小さい順（後手よし）";
    const excluded = view.excludedCandidates ? `（候補 ${view.excludedCandidates} 件を除く）` : "";
    return {
        changed: changed > 0,
        status: changed
            ? "解析の値が変わった出口があります。並びはそのままです（見出しを押すと並べ直します）"
            : `出口 ${view.visible.length} 件${excluded}・${exitColumns[sort.column]}の${direction}${missing ? `・値の無い ${missing} 件は後ろ` : ""}`,
    };
}
