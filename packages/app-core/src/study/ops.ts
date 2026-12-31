/**
 * 研究ノートの操作（設計書 6.3）を文書に適用する純粋関数。
 *
 * サーバーと同じ規則で動くことが前提（ローカルの文書 = サーバーの文書 + 未送信の操作）。
 * - どの操作も同じ内容を 2 回適用して結果が変わらない（冪等）。
 * - 対象のノードやレイヤーが無い操作は、エラーにせず読み飛ばす。
 * - 入力として成り立たない操作（空の手順、USI の書式でない指し手、ルートの削除）は例外にする。
 * - 何も変わらなかったときは、渡された文書と同じ参照を返す。
 */

import {
    assertStudyAnalysisResult,
    assertStudyLayerDisplay,
    assertStudyLayerSpec,
} from "./analysis-validation";
import { canonicalJSON, studyChildNodeId, studyLayerId } from "./ids";
import { isStudyUsiMove, StudyLimitError, StudyOpError } from "./op-input";
import { isStudyResultUnset } from "./score";
import {
    STUDY_LIMITS,
    type StudyAnalysisRequest,
    type StudyAnalysisResult,
    type StudyDocument,
    type StudyLayer,
    type StudyLayerSpec,
    type StudyLayerSpecV1,
    type StudyLayerSpecV2,
    type StudyNode,
    type StudyOp,
    type StudySource,
} from "./types";
import { exceedsUtf8Bytes } from "./utf8";

export { isStudyUsiMove, StudyLimitError, StudyOpError } from "./op-input";

/**
 * 読み筋を保存できる形にする: USI の書式でない手の手前で切り、上限の手数で切る。
 * 1 手も残らなければ空配列。
 */
export function sanitizeStudyPv(
    pv: readonly string[] | null | undefined,
    maxLength: number,
): string[] {
    const moves: string[] = [];
    for (const move of pv ?? []) {
        if (moves.length >= maxLength || !isStudyUsiMove(move)) break;
        moves.push(move);
    }
    return moves;
}

/**
 * 同じレイヤー・同じノードの解析結果のどちらの読みを残すかを比べる。
 *
 * 1. `depth` が深い方  2. `nodes` が多い方  3. `timeMs` が長い方（2・3 とも null は最小扱い）
 * 4. `runId` の辞書順で大きい方  5. 候補と端末の資源（決まった書き方の文字列の辞書順で大きい方）
 *
 * 読んでいる途中の結果も保存するので、途中で止めた深い読みが読み切った浅い読みに負けないよう、
 * 読み切ったか（`completion`）では比べない（`mergeStudyAnalysisResults` で別に引き継ぐ）。
 * 同じ深さでも最善手は入れ替わるので、次に読んだ局面数（後の読みほど多い）で比べる。
 *
 * @returns a が優先なら正、b が優先なら負、同じなら 0
 */
export function compareStudyAnalysisPriority(
    a: Pick<
        StudyAnalysisResult,
        "depth" | "nodes" | "timeMs" | "runId" | "candidates" | "execution" | "request"
    >,
    b: Pick<
        StudyAnalysisResult,
        "depth" | "nodes" | "timeMs" | "runId" | "candidates" | "execution" | "request"
    >,
): number {
    if (a.depth !== b.depth) return a.depth - b.depth;
    const nodesA = a.nodes ?? -1;
    const nodesB = b.nodes ?? -1;
    if (nodesA !== nodesB) return nodesA - nodesB;
    // 同じ読みの途中の結果と区切りの結果は局面数が並ぶことがあるので、読んだ時間の長い方を残す。
    const timeA = a.timeMs ?? -1;
    const timeB = b.timeMs ?? -1;
    if (timeA !== timeB) return timeA - timeB;
    if (a.runId !== b.runId) return a.runId > b.runId ? 1 : -1;
    // 同じ読みの途中の結果と区切りの結果は、ここまで並んでも候補が違うことがある（MultiPV の 2 位だけ
    // 入れ替わった、など）。どちらの順で届いても同じ方を残すよう、中身でも決める。サーバーと同じ書き方。
    const keyA = contentKey(a);
    const keyB = contentKey(b);
    if (keyA !== keyB) return keyA > keyB ? 1 : -1;
    const requestA = canonicalJSON(a.request ?? null);
    const requestB = canonicalJSON(b.request ?? null);
    return requestA === requestB ? 0 : requestA > requestB ? 1 : -1;
}

const contentKey = ({
    candidates,
    execution,
}: Pick<StudyAnalysisResult, "candidates" | "execution">): string =>
    JSON.stringify([
        candidates.map(({ rank, score, depth, seldepth, pv }) => [
            rank,
            score === null
                ? null
                : score.kind === "cp"
                  ? [score.value]
                  : [score.winner, score.plies],
            depth,
            seldepth,
            pv,
        ]),
        [execution.threads, execution.hashMb, execution.parallelWorkers],
    ]);

type Coverage = StudyAnalysisResult["coverage"];

function unionCoverage(a: Coverage, b: Coverage): Coverage {
    const fullTimeMs = Math.max(a?.fullTimeMs ?? -1, b?.fullTimeMs ?? -1);
    const read = Boolean(a?.read || b?.read);
    if (fullTimeMs < 0 && !read) return undefined;
    return { fullTimeMs: fullTimeMs < 0 ? null : fullTimeMs, read };
}

function withCoverage(result: StudyAnalysisResult, coverage: Coverage): StudyAnalysisResult {
    if (!coverage && !result.coverage) return result;
    if (
        coverage &&
        result.coverage?.read === coverage.read &&
        result.coverage.fullTimeMs === coverage.fullTimeMs
    )
        return result;
    if (coverage) return { ...result, coverage };
    const { coverage: _, ...rest } = result;
    return rest;
}

export function normalizeAnalysisResult(result: StudyAnalysisResult): StudyAnalysisResult {
    const request = result.request;
    // 保存済みの completed は別の読みから引き継がれるため、範囲はマージ前の読みからだけ導く。
    if (!request || result.completion !== "completed") return result;
    if (request.mode === "full" && request.timeMs === null) return result;
    return withCoverage(result, {
        fullTimeMs: request.timeMs,
        read: request.mode === "read",
    });
}

/** 深い中断結果が残る場合も、別の読みで完了した範囲を引き継ぐ。 */
export function mergeStudyAnalysisResults(
    existing: StudyAnalysisResult,
    incoming: StudyAnalysisResult,
): StudyAnalysisResult {
    // 評価値が初期値のままの結果は何も読めていないので、付いている範囲も引き継がない。
    const existingUnset = isStudyResultUnset(existing);
    if (existingUnset !== isStudyResultUnset(incoming)) return existingUnset ? incoming : existing;
    const kept = compareStudyAnalysisPriority(incoming, existing) > 0 ? incoming : existing;
    const completed = existing.completion === "completed" || incoming.completion === "completed";
    return withCoverage(
        completed && kept.completion !== "completed" ? { ...kept, completion: "completed" } : kept,
        unionCoverage(existing.coverage, incoming.coverage),
    );
}

export function buildStudyLayerSpecV2(spec: StudyLayerSpecV1): StudyLayerSpecV2 {
    const external = spec.engine.kind === "external";
    return {
        version: 2,
        engine: external ? { kind: "external", id: spec.engine.version } : { kind: "builtin" },
        rules: spec.rules,
        evaluation: external
            ? { nnueSha256: null, fvScale: null, progressSha256: null, layerStacks: null }
            : spec.evaluation,
    };
}

export function studyAiKey({ spec }: { spec: StudyLayerSpec }): string {
    const ai = spec.version === 1 ? buildStudyLayerSpecV2(spec) : spec;
    return canonicalJSON(
        ai.engine.kind === "external"
            ? ["external", ai.engine.id, ai.rules]
            : ["builtin", ai.evaluation, ai.rules],
    );
}

// 保存された「読む」の設定を識別する値。実際の読みは利用者が止めるまで続く。
export const STUDY_DEEP_TIME_MS = 30_000;
export const STUDY_DEEP_DEPTH = 64;

export function legacyStudyMode({ spec }: Pick<StudyLayer, "spec">): StudyAnalysisRequest["mode"] {
    return spec.version === 1 &&
        spec.limits.timeMs === STUDY_DEEP_TIME_MS &&
        spec.limits.depth === STUDY_DEEP_DEPTH
        ? "read"
        : "full";
}

export function studyConversionDisplay(layer: Pick<StudyLayer, "spec" | "display">) {
    return {
        ...layer.display,
        label:
            layer.spec.version === 1
                ? (typeof layer.display.nnueName === "string" && layer.display.nnueName.trim()) ||
                  layer.display.label.replace(/・[^・]*$/, "").trim() ||
                  "AI"
                : layer.display.label,
    };
}

export function studyLegacyRequest(
    spec: StudyLayerSpecV1,
    mode: StudyAnalysisRequest["mode"],
): StudyAnalysisRequest {
    return {
        kind: spec.engine.kind,
        build: spec.engine.version,
        mode,
        timeMs: mode === "read" ? null : spec.limits.timeMs,
    };
}

export function toStudyLayerV2(
    layer: StudyLayer,
    mode = legacyStudyMode(layer),
    display = studyConversionDisplay(layer),
): StudyLayer {
    if (layer.spec.version === 2) return layer;
    const spec = buildStudyLayerSpecV2(layer.spec);
    const request = studyLegacyRequest(layer.spec, mode);
    const results = Object.fromEntries(
        Object.entries(layer.results).map(([nodeId, result]) => [
            nodeId,
            normalizeAnalysisResult({ ...result, request }),
        ]),
    );
    return { id: studyLayerId(spec), spec, display, results, aliases: { [layer.id]: request } };
}

export function studyResultForWrite(result: StudyAnalysisResult): StudyAnalysisResult {
    if (!result.request) return result;
    const { coverage, ...write } = result;
    const request = result.request;
    const completed =
        request.mode === "read"
            ? coverage?.read
            : request.timeMs === null || (coverage?.fullTimeMs ?? -1) >= request.timeMs;
    return completed ? write : { ...write, completion: "aborted" };
}

function combineLayers(existing: StudyLayer, incoming: StudyLayer): StudyLayer {
    const results = { ...existing.results };
    for (const [id, result] of Object.entries(incoming.results)) {
        results[id] = results[id] ? mergeStudyAnalysisResults(results[id], result) : result;
    }
    if (existing.spec.version !== 2) throw new StudyOpError("変換先の層が正しくありません");
    return {
        ...existing,
        spec: existing.spec,
        results,
        aliases: { ...existing.aliases, ...incoming.aliases },
    };
}

export function toStudyLayersV2(layers: readonly StudyLayer[]): StudyLayer[] {
    const byId = new Map<string, StudyLayer>();
    for (const source of layers) {
        const layer = toStudyLayerV2(source);
        const existing = byId.get(layer.id);
        byId.set(
            layer.id,
            existing
                ? combineLayers(
                      source.spec.version === 2 ? layer : existing,
                      source.spec.version === 2 ? existing : layer,
                  )
                : layer,
        );
    }
    return [...byId.values()];
}

export function assertResultVersion(result: StudyAnalysisResult, spec: StudyLayerSpec) {
    const request = result.request;
    if (spec.version === 1 ? request || result.coverage : !request)
        throw new StudyOpError("解析結果と層の版が一致しません");
    if (
        request &&
        ((request.mode === "read" && request.timeMs !== null) ||
            spec.version !== 2 ||
            (spec.engine.kind === "external"
                ? request.kind !== "external" || request.build !== spec.engine.id
                : request.kind === "external"))
    )
        throw new StudyOpError("解析条件と層が一致しません");
}

const sameStringArray = (a: readonly string[] | null, b: readonly string[] | null): boolean => {
    if (a === null || b === null) return a === b;
    return a.length === b.length && a.every((value, index) => value === b[index]);
};

const sameSource = (a: StudySource | null, b: StudySource | null): boolean => {
    if (a === null || b === null) return a === b;
    if (a.kind !== b.kind || a.elapsedMs !== b.elapsedMs || !sameStringArray(a.pv, b.pv)) {
        return false;
    }
    if (a.score === null || b.score === null) return a.score === b.score;
    if (a.score.kind === "cp") return b.score.kind === "cp" && a.score.value === b.score.value;
    return (
        b.score.kind === "mate" &&
        a.score.winner === b.score.winner &&
        a.score.plies === b.score.plies
    );
};

const hasNode = (doc: StudyDocument, nodeId: string): boolean =>
    Object.hasOwn(doc.tree.nodes, nodeId);

const withNode = (doc: StudyDocument, nodeId: string, node: StudyNode): StudyDocument => ({
    ...doc,
    tree: { ...doc.tree, nodes: { ...doc.tree.nodes, [nodeId]: node } },
});

function applyAddMoves(doc: StudyDocument, parentId: string, moves: readonly string[]) {
    if (!Array.isArray(moves) || moves.length === 0) {
        throw new StudyOpError("addMoves: 手順は 1 手以上必要です");
    }
    for (const move of moves) {
        if (!isStudyUsiMove(move)) {
            throw new StudyOpError(`addMoves: USI の指し手の書式ではありません: ${String(move)}`);
        }
    }
    if (!hasNode(doc, parentId)) return doc;

    let nodes: Record<string, StudyNode> | null = null;
    let currentId = parentId;
    for (const move of moves) {
        const current: StudyNode = (nodes ?? doc.tree.nodes)[currentId];
        const lookup: Record<string, StudyNode> = nodes ?? doc.tree.nodes;
        const existingId = current.children.find((childId) => lookup[childId]?.usiMove === move);
        if (existingId !== undefined) {
            // 既にある手は足さずにたどる。
            currentId = existingId;
            continue;
        }
        const childId = studyChildNodeId(currentId, move);
        nodes ??= { ...doc.tree.nodes };
        // 新しい兄弟は末尾に入る。
        nodes[currentId] = { ...current, children: [...current.children, childId] };
        nodes[childId] = {
            parentId: currentId,
            usiMove: move,
            children: [],
            comment: "",
            bookmarked: false,
            source: null,
        };
        currentId = childId;
    }
    return nodes ? { ...doc, tree: { ...doc.tree, nodes } } : doc;
}

function applyReorderChildren(doc: StudyDocument, parentId: string, value: readonly string[]) {
    if (!hasNode(doc, parentId)) return doc;
    const parent = doc.tree.nodes[parentId];
    // 指定された順に、いまある子を並べる。指定に無い子（他の端末があとから足した子）は、
    // いまの順のまま末尾に残す。指定にあって、いまは無い子（他の端末が消した子）と、重複は
    // 読み飛ばす。子が増減した後の再送でも、並べ替えの意図を捨てない（サーバーと同じ規則）。
    const current = new Set(parent.children);
    const placed = new Set<string>();
    const next: string[] = [];
    for (const childId of value) {
        if (!current.has(childId) || placed.has(childId)) continue;
        placed.add(childId);
        next.push(childId);
    }
    if (next.length === 0) return doc;
    for (const childId of parent.children) {
        if (!placed.has(childId)) next.push(childId);
    }
    if (sameStringArray(parent.children, next)) return doc;
    return withNode(doc, parentId, { ...parent, children: next });
}

function applyDeleteSubtree(doc: StudyDocument, nodeId: string) {
    if (nodeId === doc.tree.rootId) {
        throw new StudyOpError("deleteSubtree: ルートは削除できません");
    }
    if (!hasNode(doc, nodeId)) return doc;

    const removed = new Set<string>();
    const stack = [nodeId];
    while (stack.length > 0) {
        const id = stack.pop() as string;
        if (removed.has(id)) continue;
        removed.add(id);
        const node = doc.tree.nodes[id];
        if (node) stack.push(...node.children);
    }

    const nodes: Record<string, StudyNode> = {};
    for (const [id, node] of Object.entries(doc.tree.nodes)) {
        if (!removed.has(id)) nodes[id] = node;
    }
    const parentId = doc.tree.nodes[nodeId].parentId;
    if (parentId !== null && nodes[parentId]) {
        const parent = nodes[parentId];
        nodes[parentId] = {
            ...parent,
            children: parent.children.filter((childId) => childId !== nodeId),
        };
    }

    // 全レイヤーの配下の結果も消す。
    const layers = doc.layers.map((layer): StudyLayer => {
        if (!Object.keys(layer.results).some((id) => removed.has(id))) return layer;
        const results: Record<string, StudyAnalysisResult> = {};
        for (const [id, result] of Object.entries(layer.results)) {
            if (!removed.has(id)) results[id] = result;
        }
        return { ...layer, results };
    });

    return { ...doc, tree: { ...doc.tree, nodes }, layers };
}

function applyPutAnalysis(
    doc: StudyDocument,
    layerId: string,
    nodeId: string,
    result: StudyAnalysisResult,
) {
    if (!Array.isArray(result.candidates) || result.candidates.length === 0) {
        throw new StudyOpError("putAnalysis: 候補は 1 本以上必要です");
    }
    if ("coverage" in result)
        throw new StudyOpError("解析結果の送信には coverage を指定できません");
    const layerIndex = doc.layers.findIndex(
        (layer) => layer.id === layerId || Object.hasOwn(layer.aliases ?? {}, layerId),
    );
    const layer = doc.layers[layerIndex];
    if (result.request !== undefined || layer?.spec.version === 2)
        assertStudyAnalysisResult(result);
    if (!layer) return doc;
    if (layer.id !== layerId) {
        if (result.request) throw new StudyOpError("旧形式の解析結果に request は指定できません");
        result = { ...result, request: layer.aliases?.[layerId] };
    }
    assertResultVersion(result, layer.spec);
    if (!hasNode(doc, nodeId)) return doc;
    result = normalizeAnalysisResult(result);
    const existing = Object.hasOwn(layer.results, nodeId) ? layer.results[nodeId] : undefined;
    const merged = existing ? mergeStudyAnalysisResults(existing, result) : result;
    if (merged === existing) return doc;
    const layers = [...doc.layers];
    layers[layerIndex] = { ...layer, results: { ...layer.results, [nodeId]: merged } };
    return { ...doc, layers };
}

/** 操作を 1 つ適用する。 */
export function applyStudyOp(doc: StudyDocument, op: StudyOp): StudyDocument {
    switch (op.type) {
        case "addMoves":
            return applyAddMoves(doc, op.parentId, op.moves);
        case "setComment": {
            if (!hasNode(doc, op.nodeId)) return doc;
            const node = doc.tree.nodes[op.nodeId];
            if (node.comment === op.value) return doc;
            return withNode(doc, op.nodeId, { ...node, comment: op.value });
        }
        case "setBookmark": {
            if (!hasNode(doc, op.nodeId)) return doc;
            const node = doc.tree.nodes[op.nodeId];
            if (node.bookmarked === op.value) return doc;
            return withNode(doc, op.nodeId, { ...node, bookmarked: op.value });
        }
        case "setSource": {
            if (!hasNode(doc, op.nodeId)) return doc;
            const node = doc.tree.nodes[op.nodeId];
            if (sameSource(node.source, op.value)) return doc;
            return withNode(doc, op.nodeId, { ...node, source: op.value });
        }
        case "reorderChildren":
            return applyReorderChildren(doc, op.parentId, op.value);
        case "deleteSubtree":
            return applyDeleteSubtree(doc, op.nodeId);
        case "ensureLayer": {
            assertStudyLayerSpec(op.spec);
            assertStudyLayerDisplay(op.display);
            const id = studyLayerId(op.spec);
            // あれば何もしない（表示名も変えない）。
            if (
                doc.layers.some(
                    (layer) => layer.id === id || Object.hasOwn(layer.aliases ?? {}, id),
                )
            )
                return doc;
            return {
                ...doc,
                layers: [
                    ...doc.layers,
                    {
                        id,
                        display: op.display,
                        results: {},
                        ...(op.spec.version === 2
                            ? { spec: op.spec, aliases: {} }
                            : { spec: op.spec }),
                    },
                ],
            };
        }
        case "putAnalysis":
            return applyPutAnalysis(doc, op.layerId, op.nodeId, op.result);
        case "convertLayer": {
            const source = doc.layers.find((layer) => layer.id === op.from);
            if (!source) return doc;
            if (source.spec.version !== 1) throw new StudyOpError("旧形式の層だけを変換できます");
            if (op.mode !== "read" && op.mode !== "full")
                throw new StudyOpError("解析の種類が正しくありません");
            if (op.display) assertStudyLayerDisplay(op.display);
            const converted = toStudyLayerV2(source, op.mode, op.display ?? source.display);
            if (doc.layers.some((layer) => Object.hasOwn(layer.aliases ?? {}, converted.id)))
                throw new StudyOpError("変換先と別名が重複しています");
            const target = doc.layers.find((layer) => layer.id === converted.id);
            const merged = target ? combineLayers(target, converted) : converted;
            if (Object.keys(merged.aliases ?? {}).length > STUDY_LIMITS.aliasesPerLayer)
                throw new StudyLimitError("aliasesPerLayer");
            const layers = doc.layers.filter((layer) => layer !== source);
            return {
                ...doc,
                layers: target
                    ? layers.map((layer) => (layer === target ? merged : layer))
                    : [...layers, merged],
            };
        }
        case "deleteLayer": {
            if (!doc.layers.some((layer) => layer.id === op.layerId)) return doc;
            return { ...doc, layers: doc.layers.filter((layer) => layer.id !== op.layerId) };
        }
        case "setTitle":
            return doc.title === op.value ? doc : { ...doc, title: op.value };
        default: {
            const unknown: never = op;
            throw new StudyOpError(`未知の操作です: ${JSON.stringify(unknown)}`);
        }
    }
}

/** 操作を配列の順に適用する。 */
export function applyStudyOps(doc: StudyDocument, ops: readonly StudyOp[]): StudyDocument {
    let next = doc;
    for (const op of ops) {
        next = applyStudyOp(next, op);
    }
    return next;
}

/**
 * 統合先のコメントと手元のコメントを 1 つにする。どちらも失わない:
 * 片方が空なら空でない方、同じ内容なら 1 つ、違う内容なら統合先の後ろに改行 2 つで手元側を
 * つなぐ。つないだ結果が上限（UTF-8 で 4 KiB）を超えるなら統合先を残す。
 * 統合先の中に、手元のコメントの全体が行の区切りに沿って既に入っていれば足さない。
 */
export function mergeStudyComments(existing: string, incoming: string): string {
    if (incoming === "" || incoming === existing) return existing;
    // 取り込むのは前後の空白を除いたまとまり。統合先が空のときも同じ形で入れる
    // （空白つきのまま入れると、あとで追記されたときにやり直しで見つけられない）。
    const block = incoming.trim();
    if (block === "") return existing;
    if (existing === "") return block;
    // 統合先に、手元のコメントが「行のまとまり」として既に入っていれば、もう一度はつながない
    // （統合のやり直しで二重にしないため。やり直しまでのあいだに統合先へ追記があってもよい）。
    // 行の途中の部分一致では判定しない: 「詰みなし」に「詰み」は入っていないものとして扱う。
    if (`\n${existing}\n`.includes(`\n${block}\n`)) return existing;
    // つなぐのは前後の空白を除いたまとまり（判定と同じ形にしないと、やり直しで見つけられない）。
    const merged = `${existing}\n\n${block}`;
    return exceedsUtf8Bytes(merged, STUDY_LIMITS.commentBytes) ? existing : merged;
}

/**
 * 文書の中身を、別の文書の上に再現するための操作の列にする。
 *
 * 同じ元棋譜のノートが既にあると返されたとき（`ORIGIN_EXISTS`）、手元の成果を既存のノートに
 * 統合するのに使う。表題と兄弟の順序は相手側を尊重するので含めない。
 *
 * @param options.mergeInto 統合先の文書。渡すと、同じノードの両方にコメントがあって内容が
 *   違う場合に、統合先のコメントを消さず `mergeStudyComments` でつないだ値を設定する。
 */
export function studyDocumentToOps(
    doc: StudyDocument,
    options: { mergeInto?: StudyDocument } = {},
): StudyOp[] {
    const targetNodes = options.mergeInto?.tree.nodes;
    const ops: StudyOp[] = [];
    const { nodes, rootId } = doc.tree;

    // 葉までの手順を 1 本ずつ足す（途中のノードは「既にある手はたどる」規則で共有される）。
    const stack: Array<{ nodeId: string; moves: string[] }> = [{ nodeId: rootId, moves: [] }];
    const visited = new Set<string>();
    const ordered: string[] = [];
    while (stack.length > 0) {
        const item = stack.pop() as { nodeId: string; moves: string[] };
        if (visited.has(item.nodeId)) continue;
        visited.add(item.nodeId);
        ordered.push(item.nodeId);
        const node = nodes[item.nodeId];
        if (!node) continue;
        if (node.children.length === 0) {
            if (item.moves.length > 0) {
                ops.push({ type: "addMoves", parentId: rootId, moves: item.moves });
            }
            continue;
        }
        for (let i = node.children.length - 1; i >= 0; i--) {
            const childId = node.children[i];
            const child = nodes[childId];
            if (child?.usiMove) {
                stack.push({ nodeId: childId, moves: [...item.moves, child.usiMove] });
            }
        }
    }

    for (const nodeId of ordered) {
        const node = nodes[nodeId];
        if (!node) continue;
        if (node.comment !== "") {
            const existing =
                targetNodes && Object.hasOwn(targetNodes, nodeId)
                    ? targetNodes[nodeId].comment
                    : "";
            ops.push({
                type: "setComment",
                nodeId,
                value: mergeStudyComments(existing, node.comment),
            });
        }
        if (node.bookmarked) ops.push({ type: "setBookmark", nodeId, value: true });
        if (node.source !== null) ops.push({ type: "setSource", nodeId, value: node.source });
    }

    for (const source of doc.layers) {
        const layer = toStudyLayerV2(source);
        ops.push({ type: "ensureLayer", spec: layer.spec, display: layer.display });
        for (const nodeId of ordered) {
            if (Object.hasOwn(layer.results, nodeId)) {
                ops.push({
                    type: "putAnalysis",
                    layerId: layer.id,
                    nodeId,
                    result: studyResultForWrite(layer.results[nodeId]),
                });
            }
        }
    }

    return ops;
}
