import {
    compareStudyAnalysisPriority,
    computeStudyHighlights,
    type KifuTree,
    type StudyAnalysisResult,
    type StudyDocument,
    type StudyHighlightKind,
    type StudyLayer,
} from "@shogi/app-core";
import { isSameStudyAi, type StudyPositionResult } from "./studyView";
import type { StudyLiveSearch } from "./useStudyAnalysis";

export function deriveStudyVisibleReading({
    displayLayer,
    results,
    live,
    isSelectedAi,
}: {
    displayLayer?: StudyLayer;
    results: ReadonlyMap<string, StudyPositionResult>;
    live?: StudyLiveSearch;
    isSelectedAi: (layer: Pick<StudyLayer, "spec" | "display">) => boolean;
}) {
    const belongsToDisplay = (search: StudyLiveSearch) =>
        displayLayer
            ? search.layer
                ? isSameStudyAi(search.layer, displayLayer)
                : isSelectedAi(displayLayer)
            : !search.layer || isSelectedAi(search.layer);
    const displayLive = live && belongsToDisplay(live) ? live : undefined;
    const storedLiveResult = displayLive && results.get(displayLive.nodeId)?.result;
    const livePreview =
        displayLive?.preview &&
        (!storedLiveResult ||
            // 読みの途中も数秒おきに保存されるので、比べると今の読みと記録が行き来する。
            storedLiveResult.runId === displayLive.preview.runId ||
            compareStudyAnalysisPriority(displayLive.preview, storedLiveResult) >= 0)
            ? displayLive.preview
            : null;
    const displayedAi = displayLayer ?? displayLive?.layer;
    const liveRead =
        displayLive && livePreview ? { nodeId: displayLive.nodeId, result: livePreview } : null;
    return { belongsToDisplay, displayLive, displayedAi, livePreview, liveRead };
}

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
