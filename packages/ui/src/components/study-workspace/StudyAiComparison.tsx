import type { KifuNode, StudyAnalysisResult, StudyDocument } from "@shogi/app-core";
import { useState } from "react";
import { convertPvToDisplay } from "../shogi-match/utils/kifFormat";
import { visibleStudyPv } from "./studyPassVisibility";
import {
    studyBestCandidate,
    studyComparisonLayers,
    studyDisplayResults,
    studyFirstMoveLabel,
} from "./studyView";
import { studyLayerAiName } from "./useStudyAnalysis";

const colors = [
    { color: "hsl(var(--study-ai-1))", badgeClass: "text-study-ai-1" },
    { color: "hsl(var(--study-ai-2))", badgeClass: "text-study-ai-2" },
    { color: "hsl(var(--study-ai-3))", badgeClass: "text-study-ai-3" },
];

export function useStudyAiComparison(
    doc: StudyDocument,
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
            setSelection([...orderedKeys.filter((id) => id !== key), primary]);
        } else {
            const visible = [...keys, key].slice(1 - limit);
            setSelection([
                ...visible,
                ...orderedKeys.slice(keys.length).filter((id) => id !== key),
                primary,
            ]);
        }
    };
    const selected = ais
        .filter((ai) => ai.selected)
        .map((ai) => ({
            ...ai,
            results: studyDisplayResults(doc, ai.layer?.id ?? null),
        }));
    return { setLimit, ais, selected, toggle };
}

export type StudyAiComparison = ReturnType<typeof useStudyAiComparison>;
type Ai = StudyAiComparison["ais"][number];

export function StudyAiBadge({ ai, includeName = false }: { ai: Ai; includeName?: boolean }) {
    return (
        <span
            title={ai.name}
            className={`${ai.selected ? `${ai.badgeClass} border-current` : "text-muted-foreground border-border"} inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded border px-0.5 font-mono text-[11px] font-semibold tabular-nums`}
        >
            {ai.number}
            {includeName && <span className="sr-only"> {ai.name}</span>}
        </span>
    );
}

export function StudyBestMoves({
    selected,
    currentResult,
    node,
    title,
    visibleMainLine,
}: {
    selected: StudyAiComparison["selected"];
    currentResult: StudyAnalysisResult | null;
    node: KifuNode;
    title: string;
    visibleMainLine: ReadonlySet<string> | null;
}) {
    if (!selected.length) return null;
    const rows = selected.map((ai) => {
        const result = ai.number === 1 ? currentResult : ai.results.get(node.id)?.result;
        if (!result) return { ai, unread: true, pv: "－" };
        const best = studyBestCandidate(result);
        const pv = visibleStudyPv(node.id, best?.pv ?? [], visibleMainLine).slice(0, 5);
        const first = studyFirstMoveLabel(node, pv)?.replace(/\(\d{2}\)$/, "");
        const continuation = convertPvToDisplay(pv, node.positionAfter)
            .slice(1)
            .map((move) => move.displayText.replace(/\(\d{2}\)$/, ""))
            .join(" ");
        return { ai, depth: best?.depth ?? result.depth, move: pv[0], first, pv: continuation };
    });
    const primaryMove = rows.find((row) => row.ai.number === 1)?.move;
    return (
        <table className="w-full table-fixed whitespace-nowrap text-left text-xs">
            <caption className="truncate pb-1 text-left font-semibold">
                {node.ply === 0 ? "開始局面の最善手" : `${title} の最善手`}
            </caption>
            <colgroup>
                <col className="w-6" />
                <col className="w-20" />
                <col className="w-14" />
                <col />
            </colgroup>
            <thead className="sr-only">
                <tr>
                    {["AI", "最善手", "深さ", "読み筋"].map((label) => (
                        <th scope="col" key={label}>
                            {label}
                        </th>
                    ))}
                </tr>
            </thead>
            <tbody>
                {rows.map((row) => (
                    <tr key={row.ai.key}>
                        <th scope="row">
                            <StudyAiBadge ai={row.ai} includeName />
                            {row.unread && <span className="sr-only">未解析</span>}
                        </th>
                        <td
                            className={
                                primaryMove && row.move && row.move !== primaryMove
                                    ? "text-wafuu-shu"
                                    : undefined
                            }
                        >
                            {row.first ?? "－"}
                        </td>
                        <td>{row.depth == null ? "－" : `深さ ${row.depth}`}</td>
                        <td className="truncate" title={row.pv}>
                            {row.pv}
                        </td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}
