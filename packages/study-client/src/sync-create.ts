import {
    applyStudyOpsStrict,
    diffStudyDocuments,
    legacyStudyMode,
    STUDY_LIMITS,
    type StudyDocument,
    type StudyLayer,
    StudyLimitError,
    studyAiKey,
    studyConversionDisplay,
} from "@shogi/app-core";
import type { CreateStudyRequest } from "./api-types";
import type { PendingStudyOp } from "./store";
import { diffWithAnalysisHistory } from "./sync-analysis-ops";

const toCreateLayer = ({ spec, display, aliases, results }: StudyLayer) => ({
    spec,
    display,
    aliases,
    results,
});

export const toCreateRequest = (doc: StudyDocument, owner: string | null): CreateStudyRequest => ({
    ...(owner !== null ? { expectedOwnerUserId: owner } : {}),
    id: doc.id,
    title: doc.title,
    origin: doc.origin,
    startSfen: doc.startSfen,
    rules: doc.rules,
    meta: doc.meta,
    tree: doc.tree,
    layers: doc.layers.map(toCreateLayer),
});

// 変換できない旧層と、操作履歴で完了範囲を再現できない結果を作成本文に含める。
// 本文に収まらず作成後に putAnalysis で送る結果は、合成された完了範囲を失う。
function createSeedDocument(
    doc: StudyDocument,
    inlineResults: ReadonlySet<string>,
    owner: string | null,
): StudyDocument | null {
    const layers: StudyLayer[] = doc.layers
        .filter((layer) => layer.spec.version === 1 || Object.keys(layer.aliases ?? {}).length > 0)
        .map((layer) => ({ ...layer, results: {} }));
    const seed = { ...doc, layers };
    const encoder = new TextEncoder();
    const bytes = (value: unknown) => encoder.encode(JSON.stringify(value)).length;
    let size = bytes(toCreateRequest(seed, owner));
    if (size > STUDY_LIMITS.createBodyBytes) return null;
    for (const layer of doc.layers) {
        let hasResults = false;
        let inline = layers.find((item) => item.id === layer.id);
        for (const [nodeId, result] of Object.entries(layer.results)) {
            if (layer.spec.version !== 1 && !inlineResults.has(layer.id + nodeId)) continue;
            // 結果ごとに本文全体を直列化せず、外側の括弧と区切りの差分だけを数える。
            const entryBytes = bytes({ [nodeId]: result }) - 2;
            const extra = inline
                ? Number(hasResults)
                : bytes(toCreateLayer({ ...layer, results: {} })) + (layers.length ? 1 : 0);
            if (size + extra + entryBytes > STUDY_LIMITS.createBodyBytes) continue;
            size += extra + entryBytes;
            if (!inline) {
                inline = { ...layer, results: {} };
                layers.push(inline);
            }
            inline.results[nodeId] = result;
            hasResults = true;
        }
    }
    return seed;
}

export function preserveAiOrder(doc: StudyDocument, previous: StudyDocument): StudyDocument {
    const keys = [...new Set(previous.layers.map(studyAiKey))];
    const order = new Map(keys.map((key, index) => [key, index]));
    return {
        ...doc,
        layers: [...doc.layers].sort(
            (a, b) =>
                (order.get(studyAiKey(a)) ?? Infinity) - (order.get(studyAiKey(b)) ?? Infinity),
        ),
    };
}

export function convertCreateDocument(doc: StudyDocument, keepLegacy: readonly StudyLayer[] = []) {
    let converted = doc;
    for (const layer of doc.layers) {
        if (layer.spec.version !== 1 || keepLegacy.some((source) => source.id === layer.id))
            continue;
        try {
            converted = applyStudyOpsStrict(converted, [
                {
                    type: "convertLayer",
                    from: layer.id,
                    mode: legacyStudyMode(layer),
                    display: studyConversionDisplay(layer),
                },
            ]);
        } catch (error) {
            if (!(error instanceof StudyLimitError)) throw error;
        }
    }
    return preserveAiOrder(converted, doc);
}

/** 作成の境界までの履歴で再現できない結果を、作成本文に残す。 */
export function prepareCreateSeed(
    boundary: { doc: StudyDocument; lastSeq: number },
    pending: readonly PendingStudyOp[],
    owner: string | null,
): StudyDocument | null {
    const initial = convertCreateDocument(boundary.doc);
    const empty = { ...initial, layers: [] };
    const unreproduced = new Set<string>();
    const initialHistory = pending
        .filter((item) => item.seq <= boundary.lastSeq)
        .map((item) => item.op);
    // 統合する旧層は作成中に個別に削除できるよう、作成後に残った層から結果を送る。
    const nativeLayers = boundary.doc.layers.filter((layer) => layer.spec.version === 2);
    const native = { ...initial, layers: nativeLayers };
    diffWithAnalysisHistory(
        empty,
        native,
        initialHistory,
        diffStudyDocuments(empty, native),
        unreproduced,
    );
    return createSeedDocument(
        {
            ...initial,
            layers: initial.layers.map((layer) => ({
                ...layer,
                results:
                    layer.spec.version === 1
                        ? layer.results
                        : (nativeLayers.find((item) => item.id === layer.id)?.results ?? {}),
            })),
        },
        unreproduced,
        owner,
    );
}
