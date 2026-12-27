import { listLegalMoves } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { BookCandidateColumns, BookMoreRow } from "@shogi/ui/components/book/BookCandidate";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { formatBookMove, withTurnMark } from "@shogi/ui/notation/moveDisplay";
import { useLayoutEffect, useRef, useState } from "react";
import { useAdditionEdits } from "../added/useAdditionEdits";
import { AnalysisStatus, ReadingWait, STATUS_HEIGHT } from "../analyze/AnalysisStatus";
import { type MoveRow, type RowAction, rowAction } from "../analyze/adding";
import { RowButton } from "../analyze/RowButton";
import { MULTI_PV } from "../analyze/reader";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { rem } from "../layout";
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
const COLUMNS_HEIGHT = 24;

interface CandidatePanelProps {
    table: MoveTable;
    analysis: AnalysisSwitch;
    /** 検討のエンジンの準備ができた。 */
    ready: boolean;
    /** 使える高さ。行が少なければ、欄はこれより低くなる。 */
    height: number;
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
function CandidatePanel({ table, analysis, ready, height }: CandidatePanelProps) {
    const { state, line, layout, loading, failure, actions, setPreview } = useBookViewer();
    const { at, rows, hidden, found, reading, reads, revealed } = table;
    const notation = useMoveDisplayNotation();
    const edits = useAdditionEdits();
    const [said, setSaid] = useState("");
    const [visible, setVisible] = useState<string[]>([]);
    const ahead = useAhead(
        at,
        at.moves.map(({ usi }) => usi).filter((usi) => visible.includes(usi)),
    );
    if (failure && !reads) return <UnreadableBook />;

    async function apply(usi: string, action: RowAction) {
        setSaid("");
        const { position } = at;
        const move = withTurnMark(position.turn, formatBookMove(position, usi, notation));
        if (action.kind === "undo") {
            const removed = await edits.remove(action.group.id);
            if (!removed) return;
            actions.notify({
                message: removed.message,
                action: {
                    label: t("bookPage.added.restore"),
                    onSelect: () => void edits.restore(removed),
                },
            });
        } else if (await edits.add(action.steps)) {
            setSaid(
                action.kind === "revise"
                    ? t("bookPage.analyze.replaced", { move, value: signed(action.value) })
                    : t("bookPage.analyze.added", { move }),
            );
        }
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

    const rowsOf = (list: readonly MoveRow[]) =>
        candidateRows({
            ...table,
            rows: list,
            position: at.position,
            height: layout.moveRow,
            ahead,
            action: reads ? buttonOf : undefined,
            // 読み込んでいる間は、前の局面の行が残っている。
            onSelect: (usi) => !loading && actions.choose(usi),
            onPreview: setPreview,
        });
    const all: VirtualRow[] = rowsOf(rows);
    if (hidden > 0) {
        all.push({
            key: "more",
            height: layout.moveRow,
            node: () => (
                <BookMoreRow
                    label={t("bookPage.line.moreCount", { n: hidden })}
                    name={t("bookPage.line.moreAt", { n: at.ply + 1, more: hidden })}
                    onOpen={() => table.open(at.sfen, true)}
                />
            ),
        });
    }
    all.push(...rowsOf(found));
    if (reads) {
        // 初めの手が出そろったときに、下にあるものを動かさない。
        const expected =
            rows.every(({ book }) => book === null) && analysis.reading
                ? Math.min(MULTI_PV, listLegalMoves(at.position).length) - found.length
                : 0;
        if (expected > 0) {
            all.push({ key: "wait", height: expected * layout.moveRow, node: () => null });
        }
        all.push({
            key: "status",
            height: STATUS_HEIGHT,
            node: () => <AnalysisStatus table={table} analysis={analysis} />,
        });
    }
    const bodyHeight = height - (reads ? COLUMNS_HEIGHT : 0);
    return (
        <>
            <p role="status" className="sr-only">
                {said}
            </p>
            {reads && (
                <BookCandidateColumns {...readColumns()}>
                    {analysis.reading && <ReadingWait reading={reading !== null} ready={ready} />}
                </BookCandidateColumns>
            )}
            <VirtualRows
                rows={all}
                height={Math.min(bodyHeight, rowsHeight(all))}
                top={
                    revealed === null
                        ? 0
                        : Math.max(0, (revealed + REVEALED) * layout.moveRow - bodyHeight)
                }
                anchor={at.sfen}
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
