import type { KifuNode } from "@shogi/app-core";
import type { MoveDisplayNotation } from "../../../notation/moveDisplay";
import { normalizeEvalToSentePerspective } from "./branchTreeUtils";
import {
    convertMovesToKif,
    type KifMove,
    type MultiPvNodeData,
    type NodeData,
    toEngineSearchSummary,
} from "./kifFormat";

/** 開始局面から続く 1 本の手順（先頭は開始局面の節）を、表示に使う指し手の列にする。 */
export function kifMovesOfLine(
    path: readonly KifuNode[],
    notation: MoveDisplayNotation,
): KifMove[] {
    const boardHistory = path.filter((node) => node.ply > 0).map((node) => node.boardBefore);
    // フルラインから指し手を抽出
    const moves: string[] = [];
    const nodeDataMap = new Map<number, NodeData>();

    for (const node of path) {
        if (node.usiMove !== null) {
            moves.push(node.usiMove);
        }
        // 評価値と消費時間をまとめてマップに格納
        const hasEval = node.eval != null;
        const hasElapsed = node.elapsedMs != null;
        const hasMultiPv = node.multiPvEvals != null && node.multiPvEvals.length > 0;
        const stats = node.searchStats;
        const engineSearch =
            stats && (stats.depth !== undefined || stats.nodes !== undefined)
                ? toEngineSearchSummary(
                      stats,
                      node.positionAfter.turn === "sente" ? "gote" : "sente",
                  )
                : undefined;

        if (hasEval || hasElapsed || hasMultiPv || engineSearch) {
            const normalizedEval = normalizeEvalToSentePerspective(
                node.eval,
                node.ply,
                node.positionAfter.turn,
            );

            // multiPvEvalsを正規化
            let normalizedMultiPvEvals: (MultiPvNodeData | undefined)[] | undefined;
            if (hasMultiPv && node.multiPvEvals) {
                normalizedMultiPvEvals = node.multiPvEvals.map((eval_) => {
                    if (!eval_) return undefined;
                    const normalized = normalizeEvalToSentePerspective(
                        eval_,
                        node.ply,
                        node.positionAfter.turn,
                    );
                    return {
                        scoreCp: normalized.evalCp,
                        scoreMate: normalized.evalMate,
                        depth: eval_.depth,
                        pv: eval_.pv,
                    };
                });
            }

            nodeDataMap.set(node.ply, {
                scoreCp: normalizedEval.evalCp,
                scoreMate: normalizedEval.evalMate,
                depth: node.eval?.depth,
                elapsedMs: node.elapsedMs,
                pv: node.eval?.pv,
                multiPvEvals: normalizedMultiPvEvals,
                engineSearch,
            });
        }
    }

    // 開始局面の手番 (ルートの局面の手番)。後手番から始まる棋譜では 1 手目が後手になる。
    const startTurn = path[0]?.positionAfter.turn ?? "sente";
    return convertMovesToKif(moves, boardHistory, nodeDataMap, startTurn, notation);
}
