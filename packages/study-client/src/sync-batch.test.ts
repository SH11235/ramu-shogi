import { type StudyOp, studyChildNodeId } from "@shogi/app-core";
import { describe, expect, it } from "vitest";
import { pickBatchLastSeq } from "./sync-batch";

const comment: StudyOp = { type: "setComment", nodeId: "root", value: "評価" };

function batchSizes(ops: StudyOp[]): number[] {
    const pending = ops.map((op, i) => ({ op, seq: 11 + i }));
    const sizes: number[] = [];
    let start = 0;
    while (start < pending.length) {
        const last = pickBatchLastSeq(pending.slice(start));
        const size = last - pending[start].seq + 1;
        expect(size).toBeGreaterThan(0);
        sizes.push(size);
        start += size;
    }
    return sizes;
}

describe("pickBatchLastSeq", () => {
    it("送信待ちを 200 操作ずつに分ける", () => {
        expect(batchSizes(Array.from({ length: 450 }, () => comment))).toEqual([200, 200, 50]);
    });

    it("解析結果は 1 バッチに 20 件まで入れる", () => {
        const analysis: StudyOp = {
            type: "putAnalysis",
            nodeId: "root",
            layerId: "layer",
            result: {
                runId: "9d6783f2-d773-4572-ae4e-bd463bf8f816",
                completion: "completed",
                depth: 15,
                nodes: null,
                timeMs: null,
                execution: { threads: null, hashMb: null, parallelWorkers: null },
                candidates: [
                    {
                        rank: 1,
                        score: { kind: "cp", value: 12 },
                        depth: 15,
                        seldepth: null,
                        pv: [],
                    },
                ],
            },
        };
        expect(batchSizes([comment, ...Array.from({ length: 41 }, () => analysis)])).toEqual([
            21, 20, 1,
        ]);
    });

    it("追加したノードへのしおりは、その追加と同じバッチに入れる", () => {
        expect(
            batchSizes([
                ...Array.from({ length: 199 }, () => comment),
                { type: "addMoves", parentId: "root", moves: ["8c8d"] },
                { type: "setBookmark", nodeId: studyChildNodeId("root", "8c8d"), value: true },
            ]),
        ).toEqual([199, 2]);
    });
});
