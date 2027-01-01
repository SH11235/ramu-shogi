import type { KifuTree, StudyDocument } from "@shogi/app-core";
import { useState } from "react";
import { studyComparisonLayers, studyDisplayResults } from "./studyView";
import { studyLayerAiName } from "./useStudyAnalysis";

const colors = [
    { color: "hsl(var(--study-ai-1))", badgeClass: "text-study-ai-1" },
    { color: "hsl(var(--study-ai-2))", badgeClass: "text-study-ai-2" },
    { color: "hsl(var(--study-ai-3))", badgeClass: "text-study-ai-3" },
];

export function useStudyAiComparison(
    doc: StudyDocument,
    tree: KifuTree,
    primaryId: string | null,
    enabled: boolean,
    pending: { key: string; name: string },
) {
    const layers = enabled ? studyComparisonLayers(doc, primaryId, pending.key) : [];
    const [selection, setSelection] = useState<string[] | null>(null);
    const [limit, setLimit] = useState(3);
    const others = layers.slice(1);
    const orderedKeys =
        selection === null
            ? others.slice(0, 2).map((ai) => ai.key)
            : selection.filter((key) => others.some((ai) => ai.key === key));
    const keys = orderedKeys.slice(0, limit - 1);
    const freeColors = [2, 3].filter(
        (color) => !others.some((ai) => ai.number === color && keys.includes(ai.key)),
    );
    const ais = layers.map((ai) => {
        const selected = ai.number === 1 || keys.includes(ai.key);
        const slot = selected ? (ai.number <= 3 ? ai.number : freeColors.shift()) : undefined;
        return {
            ...ai,
            selected,
            name: ai.layer ? studyLayerAiName(ai.layer) : pending.name,
            ...colors[(slot ?? 0) - 1],
        };
    });
    const toggle = (key: string) => {
        const primary = layers[0]?.key;
        if (!primary || key === primary) return;
        if (keys.includes(key)) {
            setSelection(orderedKeys.filter((id) => id !== key));
        } else {
            const visible = [...keys, key].slice(1 - limit);
            setSelection([
                ...visible,
                ...orderedKeys.slice(keys.length).filter((id) => id !== key),
            ]);
        }
    };
    const selected = ais
        .filter((ai) => ai.selected)
        .map((ai) => ({
            ...ai,
            results: studyDisplayResults(doc, ai.layer?.id ?? null, tree),
        }));
    return { setLimit, ais, selected, toggle };
}

export type StudyAiComparison = ReturnType<typeof useStudyAiComparison>;
type Ai = StudyAiComparison["ais"][number];

export function StudyAiBadge({ ai, includeName = false }: { ai: Ai; includeName?: boolean }) {
    return (
        <span
            title={ai.name}
            className={`${ai.selected ? `${ai.badgeClass} border-current` : "text-wafuu-sumi-light border-border"} inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded border px-0.5 font-mono text-xs font-semibold leading-none tabular-nums`}
        >
            {ai.number}
            {includeName && <span className="sr-only"> {ai.name}</span>}
        </span>
    );
}
