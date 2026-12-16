import {
    legacyStudyMode,
    type StudyDocument,
    type StudyOp,
    studyAiKey,
    studyConversionDisplay,
} from "@shogi/app-core";
import type { StudyApiResult } from "./api-types";

export function selectLegacyLayerConversion(
    layers: readonly StudyDocument["layers"][number][],
    selectedAi: string | null,
    skipped: ReadonlySet<string>,
): Extract<StudyOp, { type: "convertLayer" }> | null {
    const sources = layers.filter((layer) => layer.spec.version === 1 && !skipped.has(layer.id));
    const source = sources.find((layer) => studyAiKey(layer) === selectedAi) ?? sources[0];
    if (!source) return null;
    return {
        type: "convertLayer",
        from: source.id,
        mode: legacyStudyMode(source),
        display: studyConversionDisplay(source),
    };
}

export function studyLayerConversionReply(
    response: Pick<StudyApiResult<unknown>, "ok" | "status">,
    refreshedConflict: boolean,
): "applied" | "refresh-conflict" | "skip" | "retry" {
    if (response.ok) return "applied";
    if (response.status === 409) return refreshedConflict ? "retry" : "refresh-conflict";
    return response.status >= 400 && response.status < 500 ? "skip" : "retry";
}
