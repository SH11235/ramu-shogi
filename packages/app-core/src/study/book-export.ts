import type { StudyDocument, StudyEngineKind, StudyScore } from "./types";

export type BookScore = { cp: number } | { mate: number };

export interface StudyBookReading {
    node: string;
    read_at: string;
    condition: {
        engine: { kind: StudyEngineKind; name: string; version: string; sha256: string };
        eval_sha256: string | null;
        usi_options: Record<string, string>;
        stop: "nodes" | "time";
        nodes_limit: number | null;
        time_limit_ms: number | null;
        multipv: number;
        threads: number;
        hash_mb: number;
        draw_value_black: number;
        draw_value_white: number;
    };
    result: {
        completion: "completed" | "aborted";
        nodes: number;
        time_ms: number;
        depth: number;
        seldepth: number;
        bestmove: string | null;
        multipv: { move: string; score: BookScore; depth: number; pv: string[] }[];
    };
}

export interface StudyBookRecords {
    readings: StudyBookReading[];
    human_ok: string[];
    tree_requests: string[];
}

export function studyBookScore(score: StudyScore | null): BookScore | null {
    if (!score) return null;
    if (score.kind === "cp") return { cp: score.value };
    if (score.plies === null || score.plies === 0) return null;
    return { mate: score.winner === "sente" ? score.plies : -score.plies };
}

interface ExportNode {
    id: string;
    parent: string | null;
    move: string | null;
    imported: "book" | null;
    imported_score: BookScore | null;
    comment: string | null;
}

export function createStudyBookExport(input: {
    doc: StudyDocument;
    records: StudyBookRecords;
    version: string;
    platform: "web" | "desktop";
    exportedAt: string;
    excludePassLines: boolean;
    minNodes: number;
}) {
    const { doc, records } = input;
    const nodes: ExportNode[] = [];
    const included = new Set<string>();
    const stack = [doc.tree.rootId];
    while (stack.length > 0) {
        const id = stack.pop();
        if (id === undefined || included.has(id)) continue;
        const node = doc.tree.nodes[id];
        if (input.excludePassLines && node.usiMove === "pass") continue;
        if (node.parentId === null) {
            nodes.push({
                id,
                parent: null,
                move: null,
                imported: null,
                imported_score: null,
                comment: node.comment || null,
            });
        } else {
            if (!node.usiMove) throw new Error("指し手がありません");
            nodes.push({
                id,
                parent: node.parentId,
                move: node.usiMove,
                imported: node.source?.kind === "book" ? "book" : null,
                imported_score: studyBookScore(node.source?.score ?? null),
                comment: node.comment || null,
            });
        }
        included.add(id);
        stack.push(...node.children.slice().reverse());
    }
    return {
        format: "ramu-study-book-export" as const,
        version: 1 as const,
        exported_at: input.exportedAt,
        app: { name: "ramu-shogi", version: input.version, platform: input.platform },
        study: { id: doc.id, title: doc.title },
        book_slice_sha256: doc.meta.bookSlice ?? null,
        start_sfen: `sfen ${doc.startSfen}`,
        options: { exclude_pass_lines: input.excludePassLines, min_nodes: input.minNodes },
        nodes,
        readings: records.readings.filter(
            (reading) =>
                included.has(reading.node) &&
                !reading.result.multipv.some(({ score }) => "mate" in score && score.mate === 0),
        ),
        human_ok: records.human_ok.filter((id) => included.has(id)),
        tree_requests: records.tree_requests.filter((id) => included.has(id)),
    };
}
