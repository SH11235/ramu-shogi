import { useState } from "react";
import { AnalyzePanel } from "../analyze/AnalyzePanel";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { BOOK_GAP, BOOK_STACK_GAP } from "../layout";
import { SIMILAR_BAR_HEIGHT, SimilarBar } from "../similar/SimilarBar";
import { SimilarPanel, useShowsSimilar } from "../similar/SimilarPanel";
import { isAtSimilar } from "../view";
import { useBookViewer } from "../viewer/context";
import { CandidatePanel } from "./CandidatePanel";
import { LinePanel } from "./LinePanel";
import { MoreMoves } from "./MoreMoves";
import { PhoneMoves } from "./PhoneMoves";
import { useKeepFocus } from "./useKeepFocus";
import { useShownPosition } from "./useShownPosition";

interface MovesAreaProps {
    analysis: AnalysisSwitch;
    exporting: boolean;
}

/** 閲覧と検討の、盤の塊より右 (スマホは評価値の線より下)。 */
export function MovesArea({ analysis, exporting }: MovesAreaProps) {
    const { layout, view, line } = useBookViewer();
    const [more, setMore] = useState<number | null>(null);
    const shown = useShownPosition();
    const box = useKeepFocus();
    const phone = layout.kind === "phone";
    const similar = useShowsSimilar(shown.at);
    const height = phone ? layout.panelHeight : layout.movesHeight;
    const first = line[0].ply;
    // 開いている間に手順が短くなることがある。
    const opened = more !== null && more > first && more - first < line.length ? more : null;

    const fromSimilar = isAtSimilar(view);
    const rowsHeight = fromSimilar ? height - SIMILAR_BAR_HEIGHT : height;
    const moves =
        view.panel === "analyze" ? (
            <AnalyzePanel analysis={analysis} exporting={exporting} />
        ) : similar ? (
            <SimilarPanel at={shown.at} />
        ) : phone ? (
            <PhoneMoves {...shown} height={rowsHeight} onMore={setMore} />
        ) : (
            <CandidatePanel {...shown} height={rowsHeight} />
        );

    return (
        <div
            className={layout.kind === "middle" ? "flex flex-col" : "flex"}
            style={{ gap: layout.kind === "middle" ? BOOK_STACK_GAP : BOOK_GAP }}
        >
            <div ref={box} className="relative" style={{ width: layout.movesWidth, height }}>
                <SimilarBar />
                <div style={{ height: rowsHeight }}>{moves}</div>
                {opened !== null && (
                    <MoreMoves ply={opened} height={height} onClose={() => setMore(null)} />
                )}
            </div>
            {!phone && (
                <div className="min-h-0 flex-1" style={{ width: layout.lineWidth }}>
                    <LinePanel onMore={setMore} />
                </div>
            )}
        </div>
    );
}
