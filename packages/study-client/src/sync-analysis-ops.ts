import {
    applyStudyOp,
    applyStudyOps,
    canonicalJSON,
    diffStudyDocuments,
    type StudyDocument,
    type StudyOp,
    studyDocumentToOps,
    studyLayerId,
    toStudyLayersV2,
} from "@shogi/app-core";
import type { PendingStudyOp } from "./store";

/** `doc` に無い（または違う）解析結果を足す操作か。 */
const isNewAnalysis = (doc: StudyDocument, op: StudyOp): boolean => {
    if (op.type !== "putAnalysis") return false;
    if (
        !doc.layers.some(
            (layer) => layer.id === op.layerId || Object.hasOwn(layer.aliases ?? {}, op.layerId),
        ) ||
        !Object.hasOwn(doc.tree.nodes, op.nodeId)
    )
        return true;
    return applyStudyOp(doc, op) !== doc;
};

/**
 * `doc` から増えた・変わった解析結果と、`doc` に無いレイヤー・新しい結果を入れるレイヤーの
 * 作成だけを残す（統合先で消されたレイヤーも、新しい結果が届いたなら作り直す）。
 */
export const newAnalysisOps = (doc: StudyDocument, ops: readonly StudyOp[]): StudyOp[] => {
    const results = ops.filter((op) => isNewAnalysis(doc, op));
    const layerIds = new Set(
        results.flatMap((op) => (op.type === "putAnalysis" ? [op.layerId] : [])),
    );
    return ops.filter(
        (op) =>
            (op.type === "ensureLayer" &&
                (layerIds.has(studyLayerId(op.spec)) ||
                    !doc.layers.some((layer) => layer.id === studyLayerId(op.spec)))) ||
            results.includes(op),
    );
};

export function documentMergeOps(
    source: StudyDocument,
    target: StudyDocument,
    pending: readonly PendingStudyOp[],
): StudyOp[] {
    const converted = { ...source, layers: toStudyLayersV2(source.layers) };
    return diffWithAnalysisHistory(
        { ...source, layers: [] },
        converted,
        pending.map((item) => item.op),
        studyDocumentToOps(source, { mergeInto: target }),
    );
}

export function diffWithAnalysisHistory(
    from: StudyDocument,
    to: StudyDocument,
    history: readonly StudyOp[],
    operations = diffStudyDocuments(from, to),
    unreproduced?: Set<string>,
): StudyOp[] {
    const owners = new Map<string, StudyDocument["layers"][number]>();
    for (const layer of to.layers) {
        owners.set(layer.id, layer);
        for (const alias of Object.keys(layer.aliases ?? {})) owners.set(alias, layer);
    }
    const writes = new Map<string, Map<string, StudyOp[]>>();
    for (const op of history) {
        if (op.type === "deleteLayer") writes.delete(owners.get(op.layerId)?.id ?? op.layerId);
        if (op.type === "deleteSubtree") {
            const removed = [op.nodeId];
            while (removed.length) {
                const id = removed.pop() as string;
                for (const nodes of writes.values()) nodes.delete(id);
                // 削除後に同じ手順を作り直すとノード ID も同じになる。
                const children = new Set(from.tree.nodes[id]?.children);
                for (const child of to.tree.nodes[id]?.children ?? []) children.add(child);
                removed.push(...children);
            }
        }
        if (op.type !== "putAnalysis") continue;
        const layer = owners.get(op.layerId);
        if (layer?.spec.version !== 2) continue;
        const nodes = writes.get(layer.id) ?? new Map<string, StudyOp[]>();
        const inputs = nodes.get(op.nodeId) ?? [];
        inputs.push(
            op.layerId === layer.id
                ? op
                : {
                      ...op,
                      layerId: layer.id,
                      result: { ...op.result, request: layer.aliases?.[op.layerId] },
                  },
        );
        nodes.set(op.nodeId, inputs);
        writes.set(layer.id, nodes);
    }
    // 完了範囲は各読みの送信時に決まるため、まとめた結果から逆算できない。
    return operations.flatMap((op): StudyOp[] => {
        if (op.type !== "putAnalysis") return [op];
        const inputs = writes.get(op.layerId)?.get(op.nodeId);
        const layer = owners.get(op.layerId);
        if (!layer || (!inputs && !unreproduced)) return [op];
        const before = from.layers.find((item) => item.id === layer.id)?.results[op.nodeId];
        const start = {
            ...to,
            layers: [{ ...layer, results: before ? { [op.nodeId]: before } : {} }],
        };
        const expected = canonicalJSON(layer.results[op.nodeId]);
        if (
            canonicalJSON(applyStudyOp(start, op).layers[0].results[op.nodeId] ?? null) === expected
        )
            return [op];
        if (inputs) {
            const replay = applyStudyOps(start, inputs);
            if (canonicalJSON(replay.layers[0].results[op.nodeId] ?? null) === expected)
                return inputs;
            const combined = [op, ...inputs];
            if (
                canonicalJSON(
                    applyStudyOps(start, combined).layers[0].results[op.nodeId] ?? null,
                ) === expected
            )
                return combined;
        }
        unreproduced?.add(layer.id + op.nodeId);
        return [op];
    });
}
