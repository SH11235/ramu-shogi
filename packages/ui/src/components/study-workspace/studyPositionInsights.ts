import {
    computeStudyHighlights,
    type KifuTree,
    type StudyDocument,
    type StudyHighlightKind,
} from "@shogi/app-core";
import { studyDisplayResults } from "./studyView";

export function deriveStudyPositionInsights({
    doc,
    visibleNodes,
    currentNodeId,
    displayLayerId,
}: {
    doc: StudyDocument;
    visibleNodes?: KifuTree["nodes"];
    currentNodeId: string;
    displayLayerId: string | null;
}) {
    const results = studyDisplayResults(doc, displayLayerId);
    const highlights = computeStudyHighlights(doc, (nodeId) => results.get(nodeId)?.result);
    const highlightKinds = new Map<string, StudyHighlightKind>();
    for (const highlight of highlights) {
        if (highlight.kind) highlightKinds.set(highlight.nodeId, highlight.kind);
    }
    const nodeIds = visibleNodes ? [...visibleNodes.keys()] : Object.keys(doc.tree.nodes);
    return {
        results,
        highlights,
        highlightKinds,
        displayLayer: doc.layers.find((layer) => layer.id === displayLayerId),
        hasResults: nodeIds.some((id) => results.has(id)),
        positionResult: results.get(currentNodeId) ?? null,
    };
}
