import { listLegalMoves } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import {
    BOOK_COLUMNS_HEIGHT,
    BookCandidateColumns,
    BookMoreRow,
} from "@shogi/ui/components/book/BookCandidate";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { formatBookMove, withTurnMark } from "@shogi/ui/notation/moveDisplay";
import { useLayoutEffect, useRef, useState } from "react";
import { useAdditionEdits } from "../added/useAdditionEdits";
import { AnalysisStatus } from "../analyze/AnalysisStatus";
import { type MoveRow, type RowAction, rowAction } from "../analyze/adding";
import { RowButton } from "../analyze/RowButton";
import { MULTI_PV } from "../analyze/reader";
import { StepsNote } from "../analyze/StepsNote";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { rem, unitPx } from "../layout";
import { SimilarPanel } from "../similar/SimilarPanel";
import { useBookViewer } from "../viewer/context";
import { signed } from "../viewer/values";
import { candidateRows, readColumns } from "./candidateRows";
import { moveRowFocus } from "./moveRowFocus";
import { UnreadableBook } from "./UnreadableBook";
import { useAhead } from "./useAhead";
import type { MoveTable } from "./useMoveTable";
import { rowsHeight, type VirtualRow, VirtualRows } from "./VirtualRows";

/** 「ほか n」を押した所から下に、少なくとも見せる行の数。端数で、まだ続くと分かるようにする。 */
const REVEALED = 3.5;

interface CandidatePanelProps {
    table: MoveTable;
    analysis: AnalysisSwitch;
    /** 検討のエンジンの準備ができた。 */
    ready: boolean;
    /** 使える高さ。行が少なければ、欄はこれより低くなる。 */
    height: number;
    /** 定跡に無い棋譜の手を、欄の上の結論が言っている。 */
    told: boolean;
}

/**
 * 表と、定跡に無い局面を検討している間は、その下に続く似た局面。
 * 手を足して定跡にある局面になっても、表を作り直さない。
 */
export function CandidateBody(props: CandidatePanelProps) {
    const { layout } = useBookViewer();
    const { table, height } = props;
    const { at, reads } = table;
    const stacks = reads && at.known !== null && at.moves.length === 0;
    const scroller = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        if (at.sfen && scroller.current) scroller.current.scrollTop = 0;
    }, [at.sfen]);
    return (
        <div
            ref={scroller}
            data-kifu-scroll={stacks ? "" : undefined}
            className={cn(
                stacks && "overflow-y-auto",
                stacks && layout.pageHeight === layout.h && "overscroll-y-contain",
            )}
            style={{ maxHeight: rem(height) }}
        >
            <CandidatePanel {...props} height={stacks ? Number.POSITIVE_INFINITY : height} />
            {stacks && (
                <div className="border-t border-border pt-1 md:px-3">
                    <SimilarPanel at={at} />
                </div>
            )}
        </div>
    );
}

/** 次の手の表。検討の間は、同じ行に「今の読み」の列が増える。 */
function CandidatePanel({ table, analysis, ready, height, told }: CandidatePanelProps) {
    const { state, line, layout, loading, failure, actions, setPreview } = useBookViewer();
    const { at, hidden, full, reading, reads, revealed, played, leaves } = table;
    const notation = useMoveDisplayNotation();
    const edits = useAdditionEdits();
    const [visible, setVisible] = useState<string[]>([]);
    const [noteHeight, setNoteHeight] = useState(0);
    const ahead = useAhead(
        at,
        at.moves.map(({ usi }) => usi).filter((usi) => visible.includes(usi)),
    );
    if (failure && !reads) return <UnreadableBook />;

    async function undo(id: string) {
        const removed = await edits.remove(id);
        if (!removed) return;
        actions.notify({
            message: removed.message,
            action: {
                label: t("bookPage.added.restore"),
                onSelect: () => void edits.restore(removed),
            },
        });
    }
    async function apply(usi: string, action: RowAction) {
        if (action.kind === "undo") return undo(action.group.id);
        const { position } = at;
        const move = withTurnMark(position.turn, formatBookMove(position, usi, notation));
        const movesEarlier = await edits.add(action.steps);
        if (movesEarlier === null) return;
        const value = signed(action.steps.at(-1)?.value ?? 0);
        const replaced = movesEarlier
            ? t("bookPage.analyze.replacedEarlier", { move, value })
            : t("bookPage.analyze.replaced", { move, value });
        const added = movesEarlier
            ? t("bookPage.analyze.addedEarlier", { move })
            : t("bookPage.analyze.added", { move });
        actions.notify({ message: action.kind === "revise" ? replaced : added });
    }
    function buttonOf(row: MoveRow) {
        const action = loading
            ? null
            : rowAction({
                  line,
                  index: at.ply - line[0].ply,
                  row,
                  ahead: ahead(row.usi),
                  groups: state.additions.groups,
                  writable: state.writable,
                  reading: analysis.reading,
              });
        return (
            action && (
                <RowButton
                    action={action}
                    move={formatBookMove(at.position, row.usi, notation)}
                    busy={edits.busy}
                    onPress={() => void apply(row.usi, action)}
                    onLook={(looking) => setPreview(looking ? row.usi : null)}
                />
            )
        );
    }

    // 見ているだけの間は、欄の上の結論が、定跡に無い棋譜の手の行を兼ねる。
    const rows = leaves && !reads && told ? table.rows.slice(1) : table.rows;
    const all: VirtualRow[] = candidateRows({
        ...table,
        rows,
        position: at.position,
        height: layout.moveRow,
        ahead,
        reads: reads ? { waits: analysis.reading ? table.wants : [], action: buttonOf } : undefined,
        // 読み込んでいる間は、前の局面の行が残っている。
        onSelect: (usi) => !loading && actions.choose(usi),
        onPreview: setPreview,
    });
    if (hidden > 0 || full) {
        all.push({
            key: "more",
            height: layout.moveRow,
            // 全部出した長い表でも、送らずに畳める。
            stays: full,
            node: () => (
                <BookMoreRow
                    label={
                        full
                            ? t("bookPage.moves.fold")
                            : t("bookPage.line.moreCount", { n: hidden })
                    }
                    name={
                        full
                            ? t("bookPage.moves.fold")
                            : t("bookPage.line.moreAt", { n: at.ply + 1, more: hidden })
                    }
                    open={full}
                    onPress={() => (full ? table.fold() : table.open(at.sfen, true))}
                />
            ),
        });
    }
    if (reads && analysis.reading && rows.every(({ book }) => book === null)) {
        // 初めの手が出そろったときに、下にあるものを動かさない。棋譜の手は、上位に入らなければ 1 行増える。
        const extra = leaves && !reading?.moves.some(({ usi }) => usi === played) ? 1 : 0;
        const lines = Math.min(MULTI_PV, listLegalMoves(at.position).length);
        const expected = lines + extra - rows.length;
        if (expected > 0) {
            all.push({ key: "wait", height: expected * layout.moveRow, node: () => null });
        }
    }
    const bodyHeight = height - (reads ? BOOK_COLUMNS_HEIGHT + noteHeight : 0);
    return (
        <>
            {reads && (
                <>
                    <div
                        ref={(element) => {
                            if (!element) return;
                            const observer = new ResizeObserver(() =>
                                setNoteHeight(element.offsetHeight / unitPx()),
                            );
                            observer.observe(element);
                            return () => observer.disconnect();
                        }}
                    >
                        <StepsNote
                            at={at}
                            rows={rows}
                            busy={edits.busy}
                            onUndo={(id) => void undo(id)}
                        />
                    </div>
                    <BookCandidateColumns {...readColumns()}>
                        <AnalysisStatus table={table} analysis={analysis} ready={ready} />
                    </BookCandidateColumns>
                </>
            )}
            <VirtualRows
                rows={all}
                height={Math.min(bodyHeight, rowsHeight(all))}
                top={
                    revealed === null
                        ? 0
                        : Math.max(0, (revealed + REVEALED) * layout.moveRow - bodyHeight)
                }
                // 検討を始めたら、送ってあった表を上へ戻して、読んだ値を見せる。
                anchor={`${at.sfen}${reads ? " reads" : ""}`}
                contain={layout.pageHeight === layout.h}
                // すぐ届くときは、薄くしてちらつかせない。
                className={cn(
                    loading &&
                        "pointer-events-none opacity-60 transition-opacity duration-0 delay-100",
                )}
                onVisible={setVisible}
                onKeyDown={moveRowFocus}
            />
        </>
    );
}
