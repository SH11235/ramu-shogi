import type { KifuNode, StudyDocument } from "@shogi/app-core";
import { useState } from "react";
import { convertPvToDisplay } from "../shogi-match/utils/kifFormat";
import { visibleStudyPv } from "./studyPassVisibility";
import { studyBestCandidate, studyComparisonLayers, studyFirstMoveLabel } from "./studyView";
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
) {
    const layers = enabled ? studyComparisonLayers(doc, primaryId) : [];
    const primary = layers[0]?.key;
    const [selection, setSelection] = useState<{
        primary: string | undefined;
        keys: string[];
    } | null>(null);
    const others = layers.slice(1);
    const keys =
        selection && selection.primary === primary
            ? selection.keys.filter((key) => others.some((ai) => ai.key === key))
            : others.slice(0, 2).map((ai) => ai.key);
    const freeColors = [2, 3].filter(
        (color) => !others.some((ai) => ai.number === color && keys.includes(ai.key)),
    );
    const ais = layers.map((ai) => {
        const selected = ai.number === 1 || keys.includes(ai.key);
        const slot = ai.number <= 3 ? ai.number : selected ? freeColors.shift() : undefined;
        return { ...ai, selected, name: studyLayerAiName(ai.layer), ...colors[(slot ?? 0) - 1] };
    });
    const toggle = (key: string) => {
        if (key === primary) return;
        setSelection({
            primary,
            keys: keys.includes(key) ? keys.filter((id) => id !== key) : [...keys, key].slice(-2),
        });
    };
    return { ais, selected: ais.filter((ai) => ai.selected), toggle };
}

export type StudyAiComparison = ReturnType<typeof useStudyAiComparison>;
type Ai = StudyAiComparison["ais"][number];

export function StudyAiBadge({ ai }: { ai: Ai }) {
    return (
        <span
            title={ai.name}
            className={`${ai.badgeClass ?? "text-muted-foreground"} inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded border border-current px-0.5 font-mono text-[11px] font-semibold tabular-nums`}
        >
            {ai.number}
        </span>
    );
}

export function StudyBestMoves({
    selected,
    node,
    title,
    visibleMainLine,
}: {
    selected: Ai[];
    node: KifuNode;
    title: string;
    visibleMainLine: ReadonlySet<string> | null;
}) {
    if (!selected.length) return null;
    const rows = selected.map((ai) => {
        const result = ai.results.get(node.id)?.result;
        if (!result) return { ai, pv: "－" };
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
            <tbody>
                {rows.map((row) => (
                    <tr key={row.ai.key}>
                        <th scope="row">
                            <StudyAiBadge ai={row.ai} />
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
