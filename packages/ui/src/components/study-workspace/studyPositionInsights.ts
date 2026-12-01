import {
    computeStudyHighlights,
    type KifuTree,
    type StudyAnalysisResult,
    type StudyDocument,
    type StudyHighlightKind,
} from "@shogi/app-core";
import type { StudyPositionResult } from "./studyView";

export function deriveStudyPositionInsights({
    doc,
    visibleNodes,
    currentNodeId,
    results,
    live,
}: {
    doc: StudyDocument;
    visibleNodes?: KifuTree["nodes"];
    currentNodeId: string;
    results: ReadonlyMap<string, StudyPositionResult>;
    live?: { nodeId: string; result: StudyAnalysisResult } | null;
}) {
    const shownResults: ReadonlyMap<string, Pick<StudyPositionResult, "result">> = live
        ? new Map<string, Pick<StudyPositionResult, "result">>(results).set(live.nodeId, {
              result: live.result,
          })
        : results;
    const highlights = computeStudyHighlights(doc, (nodeId) => shownResults.get(nodeId)?.result);
    const highlightKinds = new Map<string, StudyHighlightKind>();
    for (const highlight of highlights) {
        if (highlight.kind) highlightKinds.set(highlight.nodeId, highlight.kind);
    }
    const nodeIds = visibleNodes ? [...visibleNodes.keys()] : Object.keys(doc.tree.nodes);
    return {
        results,
        highlights,
        highlightKinds,
        shownResults,
        hasResults: nodeIds.some((id) => results.has(id)),
        positionResult: results.get(currentNodeId) ?? null,
    };
}
