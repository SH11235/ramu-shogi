import { describe, expect, it } from "vitest";
import { createStudyBookExport, type StudyBookReading } from "./book-export";
import { kifuEvalToStudyScore } from "./score";
import { STUDY_HIRATE_SFEN, type StudyDocument, type StudyNode } from "./types";

function node(parentId: string | null, usiMove: string | null, ...children: string[]): StudyNode {
    return { parentId, usiMove, children, comment: "", bookmarked: false, source: null };
}

const doc: StudyDocument = {
    id: "study",
    title: "合流の研究",
    origin: { kind: "paste", ref: null },
    startSfen: STUDY_HIRATE_SFEN,
    meta: { bookSlice: "a".repeat(64) },
    rules: { variant: "standard" },
    layers: [],
    tree: {
        version: 1,
        rootId: "root",
        nodes: {
            root: { ...node(null, null, "a", "b", "p"), comment: "開始局面のメモ" },
            a: {
                ...node("root", "7g7f", "a2"),
                source: {
                    kind: "book",
                    score: kifuEvalToStudyScore({ scoreCp: 81 }, "gote"),
                    pv: null,
                    elapsedMs: null,
                },
            },
            a2: node("a", "3c3d", "a3"),
            a3: node("a2", "2g2f"),
            b: node("root", "2g2f", "b2"),
            b2: node("b", "3c3d", "b3"),
            b3: node("b2", "7g7f"),
            p: node("root", "pass", "p2"),
            p2: node("p", "3c3d"),
        },
    },
};

function reading(node: string): StudyBookReading {
    return {
        node,
        read_at: "2026-12-02T00:00:00.000Z",
        condition: {
            engine: { kind: "native", name: "試験", version: "1", sha256: "a".repeat(64) },
            eval_sha256: null,
            usi_options: {},
            stop: "time",
            time_limit_ms: null,
            nodes_limit: null,
            multipv: 1,
            threads: 1,
            hash_mb: 64,
            draw_value_black: 0,
            draw_value_white: 0,
        },
        result: {
            completion: "completed",
            nodes: 100,
            time_ms: 10,
            depth: 2,
            seldepth: 4,
            bestmove: "8c8d",
            multipv: [{ move: "8c8d", score: { mate: -3 }, depth: 2, pv: ["8c8d"] }],
        },
    };
}

function build(
    excludePassLines: boolean,
    document = doc,
    readings = ["a3", "a3", "b3", "p2"].map(reading),
) {
    return createStudyBookExport({
        doc: document,

        version: "1",
        platform: "web",
        exportedAt: "2026-12-02T00:00:00.000Z",
        excludePassLines,
        minNodes: 100_000_000,
        records: {
            readings,
            human_ok: ["a3", "p"],
            tree_requests: ["b3", "p2"],
        },
    });
}

describe("定跡用の書き出し", () => {
    it("合流する手順を親から別々に残し、同じ局面の読みをすべて残す", () => {
        const result = build(true);
        expect(result.nodes.map((n) => n.id)).toEqual(["root", "a", "a2", "a3", "b", "b2", "b3"]);
        expect(result.readings.map((r) => r.node)).toEqual(["a3", "a3", "b3"]);
        expect(result.nodes[0]).toEqual({
            id: "root",
            move: null,
            parent: null,
            imported: null,
            imported_score: null,
            comment: "開始局面のメモ",
        });
        expect(result.nodes[1]).toMatchObject({ imported: "book", imported_score: { cp: -81 } });
        expect(result.nodes[2]).toMatchObject({ imported: null, imported_score: null });
        expect(result.start_sfen).toBe(`sfen ${STUDY_HIRATE_SFEN}`);
        expect(result.book_slice_sha256).toBe(doc.meta.bookSlice);
        expect(result.human_ok).toEqual(["a3"]);
        expect(result.tree_requests).toEqual(["b3"]);
    });

    it.each([0, -0])("詰みの手数 %s は取り込み元の値にも読みの候補にも出さない", (plies) => {
        const document = structuredClone(doc);
        const source = document.tree.nodes.a.source;
        if (!source) throw new Error("定跡の手が必要です");
        source.score = { kind: "mate", winner: "gote", plies };
        const terminal = reading("a");
        terminal.result.multipv.push({
            move: "3c3d",
            depth: 1,
            score: { mate: plies },
            pv: ["3c3d"],
        });
        const result = build(true, document, [terminal, reading("b")]);
        expect(result.nodes[1].imported_score).toBeNull();
        expect(result.readings.map(({ node }) => node)).toEqual(["b"]);
    });

    it("パスを含めると子孫の読みと印も残す", () => {
        const result = build(false);
        expect(result.nodes.at(-2)).toMatchObject({ id: "p", move: "pass" });
        expect(result.readings.at(-1)).toEqual(reading("p2"));
        expect(result.human_ok).toContain("p");
        expect(result.tree_requests).toContain("p2");
    });
});
