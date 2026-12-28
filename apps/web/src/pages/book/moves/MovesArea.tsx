import { cn } from "@shogi/design-system";
import { cardVariants } from "@shogi/ui/components/card";
import { useState } from "react";
import { ADDING_NOTE_HEIGHT, AddingNote } from "../analyze/AddingNote";
import { AnalysisNote, NOTE_HEIGHT } from "../analyze/AnalysisNote";
import type { ReaderState } from "../analyze/reader";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { useTogether } from "../analyze/useTogether";
import { BOOK_GAP, BOOK_STACK_GAP, CARD_BORDER, rem, tableWidth } from "../layout";
import { SimilarPanel, useShowsSimilar } from "../similar/SimilarPanel";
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
import { useRepeatGuard } from "./useRepeatGuard";

interface MovesAreaProps {
    analysis: AnalysisSwitch;
    /** 検討が読んだ結果。 */
    reader: ReaderState;
    table: MoveTable;
    exporting: boolean;
    tree: TreeView;
}

/** 閲覧と検討の、盤のほかの所。次の手の横に、棋譜か、いままでの手の列を並べる。 */
export function MovesArea({ analysis, reader, table, exporting, tree }: MovesAreaProps) {
    const { layout, view, state } = useBookViewer();
    const [asksLine, setAsksLine] = useState(false);
    const box = useKeepFocus();
    const guard = useRepeatGuard();
    const { at, reads, landings } = table;
    // 候補手の無い局面でも、1 手で定跡に戻る手があれば、似た局面の上に表を出す。
    const isOutside = at.known !== null && at.moves.length === 0;
    const offers = reads || (isOutside && !!landings.returning?.length);
    const similar = useShowsSimilar(at) && !offers;
    const phone = layout.kind === "phone";
    // 窓を広げると、棋譜は隣の欄に出る。
    const showsLine = phone && asksLine;
    const showsTree = useShowsTree(tree) && !showsLine;
    const stacked = layout.kind === "middle";
    const { trouble, ready } = reader;
    const conclusion = useConclusionPlace(table);
    const together = useTogether(at, reads);
    const blocked = reads && !state.writable;
    // 検討の間は、棋譜が定跡のどこまでに当たるかより、足すと何が入るかを、同じ段に書く。
    const tells = !showsLine && (blocked || together.length > 0);
    const band = conclusion.height || (tells ? ADDING_NOTE_HEIGHT : 0);
    const notes = view.panel === "analyze" && (exporting || trouble !== null);

    const height =
        (showsTree ? layout.panelHeight : layout.movesHeight) - useNoticeRoom(layout).panel;
    const bodyHeight =
        height - (phone ? 0 : CARD_BORDER) - layout.headHeight - band - (notes ? NOTE_HEIGHT : 0);
    // ツリーとスマホの欄は、中身の量で高さを変えない。
    const fixed = phone || showsTree;

    function show(shown: MovesShown) {
        setAsksLine(shown === "line");
        if (shown !== "line") tree.show(shown);
    }
    const shown = showsLine ? "line" : showsTree ? "tree" : "table";

    const told = conclusion.leavesHere;
    const candidates = { table, analysis, ready, height: bodyHeight, told };
    let body = <CandidateBody {...candidates} width={tableWidth(layout)} />;
    if (showsLine) {
        body = <LineList height={bodyHeight} />;
    } else if (showsTree) {
        body = <TreeArea {...candidates} tree={tree} similar={similar} />;
    } else if (similar) {
        body = (
            <SimilarPanel
                at={at}
                height={bodyHeight}
                returning={landings.returning}
                analysis={analysis}
            />
        );
    }

    return (
        <div
            className={cn("flex", stacked ? "flex-col justify-between" : "items-start")}
            style={{
                gap: rem(stacked ? BOOK_STACK_GAP : BOOK_GAP),
                height: stacked ? rem(layout.panelHeight) : undefined,
            }}
            onClickCapture={guard}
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
                    similar={similar}
                    asks={isOutside && !reads && !showsLine && !analysis.reading}
                    analysis={analysis}
                />
                {tells ? (
                    <AddingNote
                        height={band}
                        blocked={blocked}
                        steps={together}
                        done={at.moves.length > 0}
                    />
                ) : (
                    <RecordConclusion place={conclusion} played={table.played} />
                )}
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
            {!phone && !showsTree && <LinePanel />}
        </div>
    );
}
