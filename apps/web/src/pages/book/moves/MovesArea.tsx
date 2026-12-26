import { useNoticeSpace } from "@shogi/ui/components/book/noticeSpace";
import { useState } from "react";
import { AnalyzePanel } from "../analyze/AnalyzePanel";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { BOOK_GAP, BOOK_STACK_GAP, rem, unitPx } from "../layout";
import { SIMILAR_BAR_HEIGHT, SimilarBar } from "../similar/SimilarBar";
import { SimilarPanel, useShowsSimilar } from "../similar/SimilarPanel";
import { isAtSimilar } from "../view";
import { useBookViewer } from "../viewer/context";
import { CandidatePanel } from "./CandidatePanel";
import { LinePanel } from "./LinePanel";
import { MoreMoves } from "./MoreMoves";
import { PhoneMoves } from "./PhoneMoves";
import { useKeepFocus } from "./useKeepFocus";
import { useLineless, useShownPosition } from "./useShownPosition";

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
    const lineless = useLineless(shown.at);
    const height = lineless ? layout.panelHeight : layout.movesHeight;
    const first = line[0].ply;
    // 開いている間に手順が短くなることがある。
    const opened = more !== null && more > first && more - first < line.length ? more : null;

    const fromSimilar = isAtSimilar(view);
    // スマホでは、知らせが欄の下端に重なる。
    const covered = useNoticeSpace() / unitPx();
    const rowsHeight =
        height -
        (fromSimilar ? SIMILAR_BAR_HEIGHT : 0) -
        (phone ? Math.min(covered, height / 2) : 0);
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
            style={{ gap: rem(layout.kind === "middle" ? BOOK_STACK_GAP : BOOK_GAP) }}
        >
            <div
                ref={box}
                className="relative"
                style={{ width: lineless ? "100%" : rem(layout.movesWidth), height: rem(height) }}
            >
                <SimilarBar />
                <div style={{ height: rem(rowsHeight) }}>{moves}</div>
                {opened !== null && (
                    <MoreMoves ply={opened} height={height} onClose={() => setMore(null)} />
                )}
            </div>
            {!phone && !lineless && (
                <div className="min-h-0 flex-1" style={{ width: rem(layout.lineWidth) }}>
                    <LinePanel onMore={setMore} />
                </div>
            )}
        </div>
    );
}
