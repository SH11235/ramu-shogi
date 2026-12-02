/**
 * 研究ノートの操作と文書の検証（設計書 5.4 / 5.5 / 5.7）。
 *
 * backend（`apps/api-worker/src/studies/validation.ts` と zod スキーマ）と同じ規則で、
 * サーバーが受け付けない操作を、ローカルに保存する前に弾くためのもの。弾かずに保存すると、
 * その操作が送信待ちの先頭に残り続け、あとから直しても同じバッチごと拒否されてしまう。
 *
 * - 形として成り立たない入力は `StudyOpError`（サーバーの 400 に相当）
 * - 上限超過は `StudyLimitError`（サーバーの 422 に相当。`limit` に上限の名前）
 */

import { canonicalJSON, studyChildNodeId, studyRootNodeId } from "./ids";
import { applyStudyOp, assertResultVersion, isStudyUsiMove, StudyLimitError } from "./ops";
import {
    STUDY_LIMITS,
    type StudyAnalysisResult,
    type StudyDocument,
    type StudyOp,
    type StudyTree,
} from "./types";
import { exceedsUtf8Bytes, utf8ByteLength } from "./utf8";

export { StudyLimitError } from "./ops";

import {
    assertExactKeys,
    assertRequest,
    assertStudyAnalysisResult,
    assertStudyLayerDisplay,
    assertStudyLayerSpec,
    assertStudySource,
    hasCodePoints,
    invalid,
    isHashId,
    isRecord,
    isStudyUuid,
} from "./analysis-validation";

export {
    assertStudyAnalysisResult,
    assertStudyLayerDisplay,
    assertStudyLayerSpec,
    assertStudySource,
    isBoundedStudyJson,
    isStudyUuid,
} from "./analysis-validation";

/** 表題の上限（Unicode のコードポイントで 200 文字）。 */
function assertStudyTitle(title: string): void {
    if (typeof title !== "string") invalid("表題は文字列にします");
    if (Array.from(title).length > STUDY_LIMITS.titleLength) {
        throw new StudyLimitError("titleLength");
    }
}

/** コメントの上限（UTF-8 で 4 KiB）。 */
function assertStudyComment(comment: string): void {
    if (typeof comment !== "string") invalid("コメントは文字列にします");
    if (exceedsUtf8Bytes(comment, STUDY_LIMITS.commentBytes)) {
        throw new StudyLimitError("commentBytes");
    }
}

/**
 * 操作 1 つの入力（文書に依らない部分）を検証する。
 * 文書に依る上限（ノード数、手順の長さ、レイヤー数、JSON の大きさ）は `applyStudyOpsStrict` が見る。
 */
function assertStudyOpInput(op: StudyOp): void {
    const hashId = (value: unknown, what: string): void => {
        if (!isHashId(value)) invalid(`${op.type}: ${what} は 32 文字の小文字 hex にします`);
    };
    switch (op.type) {
        case "addMoves":
            assertExactKeys(op, ["type", "parentId", "moves"], "addMoves");
            hashId(op.parentId, "parentId");
            // 手順の形（1 手以上、USI の書式）は適用時に確かめる。
            return;
        case "setComment":
            assertExactKeys(op, ["type", "nodeId", "value"], "setComment");
            hashId(op.nodeId, "nodeId");
            assertStudyComment(op.value);
            return;
        case "setBookmark":
            assertExactKeys(op, ["type", "nodeId", "value"], "setBookmark");
            hashId(op.nodeId, "nodeId");
            if (typeof op.value !== "boolean") invalid("setBookmark: 値は真偽値にします");
            return;
        case "setSource":
            assertExactKeys(op, ["type", "nodeId", "value"], "setSource");
            hashId(op.nodeId, "nodeId");
            assertStudySource(op.value);
            return;
        case "reorderChildren":
            assertExactKeys(op, ["type", "parentId", "value"], "reorderChildren");
            hashId(op.parentId, "parentId");
            if (!Array.isArray(op.value) || !op.value.every((id) => isHashId(id))) {
                invalid("reorderChildren: 子の nodeId（32 文字の小文字 hex）の配列にします");
            }
            return;
        case "deleteSubtree":
            assertExactKeys(op, ["type", "nodeId"], "deleteSubtree");
            hashId(op.nodeId, "nodeId");
            return;
        case "convertLayer":
            assertExactKeys(
                op,
                ["type", "from", "mode", ...(op.display !== undefined ? ["display"] : [])],
                "convertLayer",
            );
            hashId(op.from, "from");
            if (op.mode !== "read" && op.mode !== "full") invalid("解析の種類が正しくありません");
            if (op.display !== undefined) assertStudyLayerDisplay(op.display);
            return;
        case "deleteLayer":
            assertExactKeys(op, ["type", "layerId"], "deleteLayer");
            hashId(op.layerId, "layerId");
            return;
        case "ensureLayer":
            assertExactKeys(op, ["type", "spec", "display"], "ensureLayer");
            assertStudyLayerSpec(op.spec);
            assertStudyLayerDisplay(op.display);
            return;
        case "putAnalysis":
            assertExactKeys(op, ["type", "layerId", "nodeId", "result"], "putAnalysis");
            hashId(op.layerId, "layerId");
            hashId(op.nodeId, "nodeId");
            assertStudyAnalysisResult(op.result);
            return;
        case "setTitle":
            assertExactKeys(op, ["type", "value"], "setTitle");
            assertStudyTitle(op.value);
            return;
        default: {
            const unknown: never = op;
            invalid(`未知の操作です: ${JSON.stringify(unknown)}`);
        }
    }
}

const depthOf = (tree: StudyTree, nodeId: string): number => {
    let depth = 0;
    let current = Object.hasOwn(tree.nodes, nodeId) ? tree.nodes[nodeId] : undefined;
    while (current && current.parentId !== null && depth <= STUDY_LIMITS.lineLength + 1) {
        depth++;
        current = Object.hasOwn(tree.nodes, current.parentId)
            ? tree.nodes[current.parentId]
            : undefined;
    }
    return depth;
};

/** `addMoves` の手順をたどった先のノード。 */
const endOfLine = (tree: StudyTree, parentId: string, moves: readonly string[]): string => {
    let currentId = parentId;
    for (const move of moves) {
        const next = tree.nodes[currentId]?.children.find(
            (childId) => tree.nodes[childId]?.usiMove === move,
        );
        if (next === undefined) break;
        currentId = next;
    }
    return currentId;
};

const treeBytes = (tree: StudyTree): number => utf8ByteLength(JSON.stringify(tree));

export const assertTreeBytes = (tree: StudyTree): void => {
    if (exceedsUtf8Bytes(JSON.stringify(tree), STUDY_LIMITS.treeBytes)) {
        throw new StudyLimitError("treeBytes");
    }
};

const assertLayerResultsBytes = (results: Record<string, StudyAnalysisResult>): void => {
    if (exceedsUtf8Bytes(JSON.stringify(results), STUDY_LIMITS.layerResultsBytes)) {
        throw new StudyLimitError("layerResultsBytes");
    }
};

/**
 * 操作を検証しながら配列の順に適用する（サーバーが受け付ける操作だけを通す）。
 *
 * 1 つでも入力不正（`StudyOpError`）・上限超過（`StudyLimitError`）なら例外を投げ、
 * 渡された文書は変えない。対象の無い操作の読み飛ばしと冪等性は `applyStudyOp` と同じ。
 */
export function applyStudyOpsStrict(doc: StudyDocument, ops: readonly StudyOp[]): StudyDocument {
    let current = doc;
    for (const op of ops) {
        assertStudyOpInput(op);
        const next = applyStudyOp(current, op);
        if (next.tree !== current.tree && op.type === "addMoves") {
            // この操作でノードが増えたときだけ見る（新しいノードが上限の外に出るか）。
            const count = Object.keys(next.tree.nodes).length;
            if (
                count > STUDY_LIMITS.nodesPerStudy &&
                count > Object.keys(current.tree.nodes).length
            ) {
                throw new StudyLimitError("nodesPerStudy");
            }
            const end = endOfLine(next.tree, op.parentId, op.moves);
            if (
                !Object.hasOwn(current.tree.nodes, end) &&
                depthOf(next.tree, end) > STUDY_LIMITS.lineLength
            ) {
                throw new StudyLimitError("lineLength");
            }
        }
        if (
            next.layers.length > current.layers.length &&
            next.layers.length > STUDY_LIMITS.layersPerStudy
        ) {
            throw new StudyLimitError("layersPerStudy");
        }
        current = next;
    }
    // 上限を超えるツリーでも、枝やコメントを消して小さくする編集は通す。
    if (current.tree !== doc.tree) {
        const after = JSON.stringify(current.tree);
        if (
            exceedsUtf8Bytes(after, STUDY_LIMITS.treeBytes) &&
            utf8ByteLength(after) > treeBytes(doc.tree)
        ) {
            throw new StudyLimitError("treeBytes");
        }
    }
    for (const layer of current.layers) {
        const before = doc.layers.find((item) => item.id === layer.id);
        if (before?.results === layer.results) continue;
        assertLayerResultsBytes(layer.results);
    }
    return current;
}

/** SFEN の 4 フィールドを空白 1 つで区切った文字列か（`startpos` は不可。backend と同じ規則）。 */
export function isStudyStartSfen(sfen: unknown): sfen is string {
    if (typeof sfen !== "string" || sfen.length > 512) return false;
    const fields = sfen.split(" ");
    if (fields.length !== 4) return false;
    const [board, turn, hands, ply] = fields;
    if (turn !== "b" && turn !== "w") return false;
    if (!/^[1-9]\d*$/.test(ply) || !Number.isSafeInteger(Number(ply))) return false;
    if (hands !== "-") {
        // 持ち駒は「枚数（省略可）+ 駒」の並びで、同じ駒は 1 回だけ。
        const pieces = new Set<string>();
        let consumed = "";
        for (const token of hands.matchAll(/([1-9]\d*)?([RBGSNLPrbgsnlp])/g)) {
            if (pieces.has(token[2])) return false;
            pieces.add(token[2]);
            consumed += token[0];
        }
        if (consumed.length === 0 || consumed !== hands) return false;
    }
    const ranks = board.split("/");
    if (ranks.length !== 9) return false;
    for (const rank of ranks) {
        let squares = 0;
        for (let i = 0; i < rank.length; i++) {
            const piece = rank[i];
            if (/^[1-9]$/.test(piece)) squares += Number(piece);
            else if (piece === "+") {
                const promoted = rank[++i];
                if (!promoted || !/^[PLNSBRplnsbr]$/.test(promoted)) return false;
                squares++;
            } else if (/^[PLNSGBRKplnsgbrk]$/.test(piece)) squares++;
            else return false;
        }
        if (squares !== 9) return false;
    }
    return true;
}

/**
 * 文書の全体が、サーバーの作成 API に受け付けられる形と上限に収まっているか検証する。
 * 取り込んだ棋譜をノートにする前の案内（長すぎる棋譜など）に使う。
 */
export function validateStudyDocument(doc: StudyDocument): void {
    if (!isStudyUuid(doc.id)) invalid("研究ノートの ID は小文字の UUID v4 にします");
    assertStudyTitle(doc.title);
    assertExactKeys(doc.origin, ["kind", "ref"], "origin");
    if (!["rshogi_csa", "game_record", "paste"].includes(doc.origin.kind)) {
        invalid("origin: kind が正しくありません");
    }
    if (doc.origin.kind === "paste") {
        if (doc.origin.ref !== null) invalid("origin: paste は ref を null にします");
    } else if (typeof doc.origin.ref !== "string" || !hasCodePoints(doc.origin.ref, 1, 256)) {
        invalid("origin: 元棋譜の識別子（1〜256 文字）が必要です");
    }
    if (!isStudyStartSfen(doc.startSfen)) {
        invalid("startSfen は SFEN の 4 フィールドを空白 1 つで区切った形にします");
    }
    assertExactKeys(doc.rules, ["variant"], "rules");
    if (doc.rules.variant !== "standard") invalid("rules: variant が正しくありません");
    if (!isRecord(doc.meta) || Object.hasOwn(doc.meta, "__proto__")) {
        invalid("meta: __proto__ という名前の項目は使えません");
    }
    if (!Object.values(doc.meta).every((value) => typeof value === "string")) {
        invalid("meta の値は文字列にします");
    }
    if (exceedsUtf8Bytes(JSON.stringify(doc.meta), STUDY_LIMITS.metaBytes)) {
        throw new StudyLimitError("metaBytes");
    }

    const { nodes, rootId } = doc.tree;
    const nodeCount = Object.keys(nodes).length;
    if (nodeCount > STUDY_LIMITS.nodesPerStudy) throw new StudyLimitError("nodesPerStudy");
    if (rootId !== studyRootNodeId(doc.startSfen, doc.rules)) {
        invalid("ツリーのルートの nodeId が開始局面と一致しません");
    }
    if (!Object.hasOwn(nodes, rootId)) invalid("ツリーにルートがありません");
    if (nodes[rootId].parentId !== null || nodes[rootId].usiMove !== null) {
        invalid("ルートのノードは親と指し手を持てません");
    }
    let visited = 0;
    const stack: Array<{ id: string; depth: number }> = [{ id: rootId, depth: 0 }];
    while (stack.length > 0) {
        const { id, depth } = stack.pop() as { id: string; depth: number };
        const node = nodes[id];
        visited++;
        if (visited > nodeCount) invalid("ツリーに循環があります");
        assertExactKeys(
            node,
            ["parentId", "usiMove", "children", "comment", "bookmarked", "source"],
            "ノード",
        );
        if (typeof node.bookmarked !== "boolean") invalid("ノード: bookmarked は真偽値にします");
        assertStudyComment(node.comment);
        assertStudySource(node.source);
        const seen = new Set<string>();
        for (const childId of node.children) {
            if (seen.has(childId)) invalid("ツリーに同じ子が 2 回あります");
            seen.add(childId);
            if (!Object.hasOwn(nodes, childId) || nodes[childId].parentId !== id) {
                invalid("ツリーの親子の対応が正しくありません");
            }
            const move = nodes[childId].usiMove;
            if (!isStudyUsiMove(move)) invalid("ツリーに USI の書式でない指し手があります");
            // nodeId は親と指し手から決まる。合わないとサーバーの照合に通らない。
            if (studyChildNodeId(id, move as string) !== childId) {
                invalid("ツリーの nodeId が親と指し手から計算した値と一致しません");
            }
            if (depth + 1 > STUDY_LIMITS.lineLength) throw new StudyLimitError("lineLength");
            stack.push({ id: childId, depth: depth + 1 });
        }
    }
    if (visited !== nodeCount) invalid("ツリーにルートからたどれないノードがあります");
    assertTreeBytes(doc.tree);

    if (doc.layers.length > STUDY_LIMITS.layersPerStudy)
        throw new StudyLimitError("layersPerStudy");
    const usedIds = new Set(doc.layers.map((layer) => layer.id));
    if (usedIds.size !== doc.layers.length) invalid("層の ID が重複しています");
    for (const layer of doc.layers) {
        if (layer.aliases !== undefined) {
            if (
                !isRecord(layer.aliases) ||
                (layer.spec.version !== 2 && Object.keys(layer.aliases).length > 0)
            )
                invalid("層の別名が正しくありません");
            if (Object.keys(layer.aliases).length > STUDY_LIMITS.aliasesPerLayer)
                throw new StudyLimitError("aliasesPerLayer");
            for (const [id, request] of Object.entries(layer.aliases)) {
                if (!isHashId(id) || usedIds.has(id)) invalid("層の別名が正しくありません");
                usedIds.add(id);
                assertRequest(request, true);
                if (exceedsUtf8Bytes(canonicalJSON(request), STUDY_LIMITS.layerSpecBytes))
                    throw new StudyLimitError("layerSpecBytes");
                if (
                    layer.spec.version !== 2 ||
                    (layer.spec.engine.kind === "external"
                        ? request.kind !== "external" || layer.spec.engine.id !== request.build
                        : request.kind === "external")
                )
                    invalid("層と別名の解析条件が一致しません");
            }
        }
        assertStudyLayerSpec(layer.spec);
        assertStudyLayerDisplay(layer.display);
        for (const [nodeId, result] of Object.entries(layer.results)) {
            if (!Object.hasOwn(nodes, nodeId)) invalid("ツリーに無いノードの解析結果があります");
            assertStudyAnalysisResult(result);
            assertResultVersion(result, layer.spec);
        }
        assertLayerResultsBytes(layer.results);
    }
}
