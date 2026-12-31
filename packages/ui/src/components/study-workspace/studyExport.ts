/**
 * 研究ノートの書き出し（クリップボードへのコピー用の文字列を作る）。
 *
 * - KIF: いま表示している手順（本譜、または選んだ変化）を、表示中の解析結果（未解析なら棋譜の値）と、
 *   コメントつきで書き出す。変化の枝分かれは含めない（KIF の 1 本の手順として読める形にする）。
 * - CSA: KIF と同じ手順・評価値・コメントを CSA で書き出す。CSA にはパスの書き方が無いので、
 *   パスを含む手順は書き出さない。
 * - SFEN: いま見ている局面までの手順を、USI の `position` の形で書き出す。
 */

import {
    CSA_MATE_EVAL_THRESHOLD,
    formatCsaMove,
    formatCsaStartPosition,
    formatCsaTextComment,
    isPassMove,
    type KifuEval,
    type KifuNode,
    type KifuTree,
    STUDY_HIRATE_SFEN,
    type StudyDocument,
    type StudyNode,
    studyScoreToKifuEval,
} from "@shogi/app-core";
import {
    convertMovesToKif,
    csaDateHeader,
    exportToKifString,
    type KifEnding,
    mateScoreSide,
    type NodeData,
} from "../shogi-match/utils/kifFormat";
import { KIF_SUMMARY, kifStartPly, numberedKifEnding } from "../shogi-match/utils/kifParser";

function importedKifEnding(
    doc: StudyDocument,
    lastNodeId: string | undefined,
    moveCount: number,
    startPly: number,
): KifEnding | undefined {
    if (!lastNodeId || doc.meta.kifEndingNodeId !== lastNodeId || !doc.meta.kifEndingText) return;
    const ending: KifEnding = {};
    const comments: string[] = [];
    const lastPly = startPly + moveCount;
    for (const line of doc.meta.kifEndingText.split("\n")) {
        const trimmed = line.trimStart();
        // 保存済みのノートには開始局面からの相対手数で終局を記録したものもある。
        const move =
            numberedKifEnding(trimmed, lastPly + 1) ?? numberedKifEnding(trimmed, moveCount + 1);
        if (move) ending.specialMove = move;
        const summary = KIF_SUMMARY.exec(line);
        if (summary && (Number(summary[1]) === lastPly || Number(summary[1]) === moveCount))
            ending.summary = summary[0].slice(`まで${summary[1]}手で`.length);
        if (line.startsWith("*")) comments.push(line.slice(1));
    }
    if (comments.length) ending.comment = comments.join("\n");
    return ending.specialMove || ending.summary ? ending : undefined;
}

/** 出典の違う値が同じ系列に混じらないよう、書き出す棋譜ごとに選ぶ。 */
function exportEvalReader(
    doc: StudyDocument,
): (node: KifuNode, stored?: StudyNode) => KifuEval | undefined {
    if (doc.layers.some((layer) => Object.keys(layer.results).length > 0))
        return (node) => node.eval;
    return (_node, stored) => studyScoreToKifuEval(stored?.source?.score ?? null);
}

/** 表示している手順（ルートから末端までのノード ID）を KIF の文字列にする。 */
export function exportStudyLineToKif(
    doc: StudyDocument,
    tree: KifuTree,
    line: readonly string[],
): string {
    const root = tree.nodes.get(line[0] ?? tree.rootId);
    const moves: string[] = [];
    const boards = [];
    const nodeData = new Map<number, NodeData>();
    const comments = new Map<number, string>();
    const readEval = exportEvalReader(doc);
    for (let index = 0; index < line.length; index++) {
        const nodeId = line[index];
        const stored = Object.hasOwn(doc.tree.nodes, nodeId) ? doc.tree.nodes[nodeId] : undefined;
        if (stored && stored.comment !== "") comments.set(index, stored.comment);
        if (index === 0) continue;
        const node = tree.nodes.get(nodeId);
        const parent = tree.nodes.get(line[index - 1]);
        if (!node || !parent || node.usiMove === null) break;
        moves.push(node.usiMove);
        boards.push(parent.positionAfter.board);
        const elapsedMs = stored?.source?.elapsedMs ?? undefined;
        const evaluation = readEval(node, stored);
        if (evaluation || elapsedMs !== undefined) {
            nodeData.set(index, {
                scoreCp: evaluation?.scoreCp,
                scoreMate: evaluation?.scoreMate,
                depth: evaluation?.depth,
                elapsedMs,
            });
        }
    }
    const startTurn = root?.positionAfter.turn ?? "sente";
    const startPly = kifStartPly(tree.startSfen);
    return exportToKifString(convertMovesToKif(moves, boards, nodeData, startTurn), boards, {
        startTime: doc.meta.playedAt,
        endTime: doc.meta.finishedAt,
        senteName: doc.meta.blackName?.trim() || undefined,
        goteName: doc.meta.whiteName?.trim() || undefined,
        includeEval: true,
        startSfen: tree.startSfen,
        moveNumberOffset: startPly,
        comments,
        ending: importedKifEnding(doc, line[moves.length], moves.length, startPly),
    });
}

/** 表示している手順にパスがあるか（あれば CSA では書き出せない）。 */
export function studyLineHasPass(tree: KifuTree, line: readonly string[]): boolean {
    return line.some((nodeId) => {
        const move = tree.nodes.get(nodeId)?.usiMove;
        return move != null && isPassMove(move);
    });
}

const csaCommentLines = (comment: string | undefined): string[] =>
    comment ? comment.split(/\r?\n/).map(formatCsaTextComment) : [];

/**
 * 表示している手順を CSA の文字列にする。評価値は先手視点の `'** <評価値>` の行（詰みは
 * ±100000）で、指し手の直後に書く。パスを含む手順では例外を投げる（先に `studyLineHasPass` で確かめる）。
 */
export function exportStudyLineToCsa(
    doc: StudyDocument,
    tree: KifuTree,
    line: readonly string[],
): string {
    const root = tree.nodes.get(line[0] ?? tree.rootId);
    if (!root) throw new Error("研究ノートの開始局面が見つかりません");
    const lines = ["V2.2"];
    const readEval = exportEvalReader(doc);
    const blackName = doc.meta.blackName?.trim();
    const whiteName = doc.meta.whiteName?.trim();
    if (blackName) lines.push(`N+${blackName}`);
    if (whiteName) lines.push(`N-${whiteName}`);
    const playedAt = csaDateHeader(doc.meta.playedAt);
    const finishedAt = csaDateHeader(doc.meta.finishedAt);
    if (playedAt) lines.push(`$START_TIME:${playedAt}`);
    if (finishedAt) lines.push(`$END_TIME:${finishedAt}`);
    lines.push(...formatCsaStartPosition(root.positionAfter));
    for (let index = 0; index < line.length; index++) {
        const nodeId = line[index];
        const stored = Object.hasOwn(doc.tree.nodes, nodeId) ? doc.tree.nodes[nodeId] : undefined;
        if (index > 0) {
            const node = tree.nodes.get(nodeId);
            const parent = tree.nodes.get(line[index - 1]);
            if (!node || !parent || node.usiMove === null) break;
            const before = parent.positionAfter;
            lines.push(formatCsaMove(node.usiMove, before.board, before.turn));
            const elapsedMs = stored?.source?.elapsedMs;
            if (elapsedMs != null) lines.push(`T${Math.max(0, Math.round(elapsedMs / 1000))}`);
            const evaluation = readEval(node, stored);
            const mate = evaluation?.scoreMate;
            const score =
                mate == null
                    ? evaluation?.scoreCp
                    : Number.isNaN(mate)
                      ? undefined
                      : (mateScoreSide(mate) === "sente" ? 1 : -1) * CSA_MATE_EVAL_THRESHOLD;
            if (score != null && Number.isFinite(score)) lines.push(`'** ${score}`);
        }
        if (stored) lines.push(...csaCommentLines(stored.comment));
    }
    return `${lines.join("\n")}\n`;
}

/** 開始局面と、いま見ている局面までの手順を、USI の `position` の形にする。 */
export function exportStudyPositionToSfen(startSfen: string, moves: readonly string[]): string {
    const trimmed = startSfen.trim();
    // 平手は、SFEN で保存されていても `startpos` と書く（短く、読む側も平手だと分かる）。
    const isHirate = trimmed === "startpos" || trimmed === STUDY_HIRATE_SFEN;
    const start = isHirate ? "startpos" : `sfen ${trimmed.replace(/^sfen\s+/, "")}`;
    return moves.length > 0 ? `position ${start} moves ${moves.join(" ")}` : `position ${start}`;
}
