import { cn } from "@shogi/design-system";
import { cardVariants } from "@shogi/ui/components/card";
import { useState } from "react";
import { AnalyzePanel } from "../analyze/AnalyzePanel";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { BOOK_GAP, BOOK_STACK_GAP, CARD_BORDER, rem } from "../layout";
import { SIMILAR_BAR_HEIGHT, SimilarBar } from "../similar/SimilarBar";
import { SimilarPanel, useShowsSimilar } from "../similar/SimilarPanel";
import { TreeArea, useShowsTree } from "../tree/TreeArea";
import type { MovesView, TreeView } from "../tree/useTreeView";
import { isAtSimilar } from "../view";
import { useBookViewer } from "../viewer/context";
import { useNoticeRoom } from "../viewer/useBookLayout";
import { CandidatePanel, type OpenedMoves } from "./CandidatePanel";
import { LinePanel, LineSheet } from "./LinePanel";
import { MovesHeader } from "./MovesHeader";
import { useKeepFocus } from "./useKeepFocus";
import { useShownPosition } from "./useShownPosition";

interface MovesAreaProps {
    analysis: AnalysisSwitch;
    exporting: boolean;
    tree: TreeView;
}

/** 閲覧と検討の、盤のほかの所。次の手の欄と棋譜の欄を並べるか、2 つ分の幅に木を出す。 */
export function MovesArea({ analysis, exporting, tree }: MovesAreaProps) {
    const { layout, view, actions } = useBookViewer();
    const [opened, setOpened] = useState<OpenedMoves | null>(null);
    const [showsLine, setShowsLine] = useState(false);
    const shown = useShownPosition();
    const box = useKeepFocus();
    const similar = useShowsSimilar(shown.at);
    const showsTree = useShowsTree(tree);
    const phone = layout.kind === "phone";
    const stacked = layout.kind === "middle";
    const analyzing = view.panel === "analyze";

    const height =
        (showsTree ? layout.panelHeight : layout.movesHeight) - useNoticeRoom(layout).panel;
    const bodyHeight =
        height -
        (phone ? 0 : CARD_BORDER) -
        layout.headHeight -
        (isAtSimilar(view) ? SIMILAR_BAR_HEIGHT : 0);
    // 木・検討・スマホの欄は、中身の量で高さを変えない。
    const fixed = phone || showsTree || analyzing;

    function show(next: MovesView) {
        // スマホでは、木と検討の表を並べる所が無い。
        if (phone && analyzing && next === "tree") actions.setPanel("moves");
        tree.show(next);
    }
    function openAll(sfen: string) {
        setOpened({ sfen, reveals: false });
        setShowsLine(false);
    }

    let body = (
        <CandidatePanel
            {...shown}
            height={bodyHeight}
            opened={opened}
            onOpen={() => setOpened({ sfen: shown.at.sfen, reveals: true })}
        />
    );
    if (showsTree) {
        body = (
            <TreeArea analysis={analysis} exporting={exporting} tree={tree} height={bodyHeight} />
        );
    } else if (analyzing) {
        body = <AnalyzePanel analysis={analysis} exporting={exporting} height={bodyHeight} />;
    } else if (similar) {
        body = <SimilarPanel at={shown.at} />;
    }

    return (
        <div
            className={cn("flex", stacked ? "flex-col justify-between" : "items-start")}
            style={{
                gap: rem(stacked ? BOOK_STACK_GAP : BOOK_GAP),
                height: stacked ? rem(layout.panelHeight) : undefined,
            }}
        >
            <section
                ref={box}
                className={cn(
                    "relative flex min-w-0 flex-col overflow-hidden",
                    !phone && cardVariants({ variant: "wafuu", elevation: "raised" }),
                )}
                style={{
                    width: rem(
                        showsTree && !stacked && !phone
                            ? layout.movesWidth + BOOK_GAP + layout.lineWidth
                            : layout.movesWidth,
                    ),
                    maxHeight: rem(height),
                    height: fixed ? rem(height) : undefined,
                }}
            >
                <MovesHeader
                    at={shown.at}
                    shown={showsTree ? "tree" : "table"}
                    onShow={show}
                    analysis={analysis}
                    onLine={phone ? () => setShowsLine(true) : undefined}
                />
                <div className="shrink-0 md:px-3">
                    <SimilarBar />
                </div>
                <div
                    className={cn(
                        "flex min-h-0 flex-col",
                        fixed && "flex-1",
                        !showsTree && (analyzing || similar) && "md:px-3",
                    )}
                >
                    {body}
                </div>
                {phone && showsLine && (
                    <LineSheet
                        height={height}
                        onOpen={openAll}
                        onClose={() => setShowsLine(false)}
                    />
                )}
            </section>
            {!phone && !showsTree && <LinePanel onOpen={openAll} />}
        </div>
    );
}
