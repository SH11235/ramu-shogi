import { cn } from "@shogi/design-system";
import { cardVariants } from "@shogi/ui/components/card";
import { useState } from "react";
import { AnalysisNote, NOTE_HEIGHT } from "../analyze/AnalysisNote";
import type { ReaderState } from "../analyze/reader";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { BOOK_GAP, BOOK_STACK_GAP, CARD_BORDER, rem } from "../layout";
import { SimilarPanel, useShowsSimilar } from "../similar/SimilarPanel";
import { useSimilarMarks } from "../similar/useSimilarMarks";
import { TreeArea, useShowsTree } from "../tree/TreeArea";
import type { TreeView } from "../tree/useTreeView";
import { useBookViewer } from "../viewer/context";
import { useNoticeRoom } from "../viewer/useBookLayout";
import { CandidateBody } from "./CandidatePanel";
import { LineList } from "./LineList";
import { LinePanel } from "./LinePanel";
import { MovesHeader, type MovesShown } from "./MovesHeader";
import { RecordConclusion, useConclusionPlace } from "./RecordConclusion";
import { useKeepFocus } from "./useKeepFocus";
import type { MoveTable } from "./useMoveTable";

interface MovesAreaProps {
    analysis: AnalysisSwitch;
    /** 検討が読んだ結果。 */
    reader: ReaderState;
    table: MoveTable;
    exporting: boolean;
    tree: TreeView;
}

/** 閲覧と検討の、盤のほかの所。次の手の欄と棋譜の欄を並べるか、2 つ分の幅に木を出す。 */
export function MovesArea({ analysis, reader, table, exporting, tree }: MovesAreaProps) {
    const { layout, view } = useBookViewer();
    const [asksLine, setAsksLine] = useState(false);
    const box = useKeepFocus();
    useSimilarMarks();
    const { at, reads } = table;
    const similar = useShowsSimilar(at) && !reads;
    const phone = layout.kind === "phone";
    // 窓を広げると、棋譜は隣の欄に出る。
    const showsLine = phone && asksLine;
    const showsTree = useShowsTree(tree) && !showsLine;
    const stacked = layout.kind === "middle";
    const { trouble, ready } = reader;
    const conclusion = useConclusionPlace(table, showsTree);
    const notes = view.panel === "analyze" && (exporting || trouble !== null);

    const height =
        (showsTree ? layout.panelHeight : layout.movesHeight) - useNoticeRoom(layout).panel;
    const bodyHeight =
        height -
        (phone ? 0 : CARD_BORDER) -
        layout.headHeight -
        conclusion.height -
        (notes ? NOTE_HEIGHT : 0);
    // 木とスマホの欄は、中身の量で高さを変えない。
    const fixed = phone || showsTree;

    function openAll(sfen: string) {
        table.open(sfen, false);
        setAsksLine(false);
    }
    function show(shown: MovesShown) {
        setAsksLine(shown === "line");
        if (shown !== "line") tree.show(shown);
    }
    const shown = showsLine ? "line" : showsTree ? "tree" : "table";

    let body = (
        <CandidateBody
            table={table}
            analysis={analysis}
            ready={ready}
            height={bodyHeight}
            told={conclusion.leavesHere}
        />
    );
    if (showsLine) {
        body = <LineList height={bodyHeight} onOpen={openAll} />;
    } else if (showsTree) {
        body = (
            <TreeArea
                table={table}
                analysis={analysis}
                ready={ready}
                tree={tree}
                height={bodyHeight}
            />
        );
    } else if (similar) {
        body = <SimilarPanel at={at} height={bodyHeight} />;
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
                    at={at}
                    shown={shown}
                    onShow={show}
                    similar={similar && at.moves.length === 0}
                    tree={tree}
                    analysis={{
                        ...analysis,
                        toggle() {
                            setAsksLine(false);
                            analysis.toggle();
                        },
                    }}
                    reads={reads}
                />
                <RecordConclusion place={conclusion} played={table.played} best={table.best} />
                {notes && (
                    <AnalysisNote analysis={analysis} exporting={exporting} trouble={trouble} />
                )}
                <div
                    className={cn(
                        "flex min-h-0 flex-col",
                        fixed && "flex-1",
                        shown === "table" && similar && "md:px-3",
                    )}
                >
                    {body}
                </div>
            </section>
            {!phone && !showsTree && <LinePanel onOpen={openAll} />}
        </div>
    );
}
