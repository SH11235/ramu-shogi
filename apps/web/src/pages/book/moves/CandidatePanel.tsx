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
import { removedWith, usedMovesOf } from "../added/entries";
import { useAdditionEdits } from "../added/useAdditionEdits";
import { AnalysisStatus } from "../analyze/AnalysisStatus";
import {
    chosenGroup,
    type MoveRow,
    type RowAction,
    rowAction,
    settlesLater,
    stepsBefore,
} from "../analyze/adding";
import { BestRead } from "../analyze/BestRead";
import { RowButton } from "../analyze/RowButton";
import { MULTI_PV } from "../analyze/reader";
import { AddedChain, EarlierSteps } from "../analyze/StepsNote";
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

/** 「ほか n」を押した所から下に、少なくとも見せる行の数。 */
const REVEALED = 4;
/** 一緒に足す手の行の高さ。 */
const STEPS_HEIGHT = 36;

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
            <CandidatePanel {...props} height={stacks ? undefined : height} />
            {stacks && (
                <div className="border-t border-border pt-1 md:px-3">
                    <SimilarPanel at={at} flows />
                </div>
            )}
        </div>
    );
}

interface CandidateTableProps extends Omit<CandidatePanelProps, "height"> {
    /** 使える高さ。省くと、全部の行を並べて、外の欄に送らせる。 */
    height?: number;
}

/** 次の手の表。検討の間は、同じ行に「今の読み」の列が増える。 */
function CandidatePanel({ table, analysis, ready, height, told }: CandidateTableProps) {
    const { state, line, layout, loading, failure, actions, setPreview } = useBookViewer();
    const { at, hidden, full, reading, reads, revealed, played, leaves } = table;
    const notation = useMoveDisplayNotation();
    const edits = useAdditionEdits();
    const [visible, setVisible] = useState<string[]>([]);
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
        // 押した行と同じ名前で知らせる。
        const { position } = at;
        const name = formatBookMove(position, usi, notation, at.move);
        const move = withTurnMark(position.turn, name);
        const done = await edits.add(action.steps);
        if (!done) return;
        const { value, earlier } = done;
        const read = action.steps.at(-1)?.value ?? 0;
        const told =
            action.kind === "revise"
                ? t("bookPage.analyze.replaced", { move, value: signed(read) })
                : value === null || value === read
                  ? t("bookPage.analyze.added", { move })
                  : t("bookPage.analyze.addedFromLater", { move, value: signed(value) });
        actions.notify({
            message: earlier
                ? t("bookPage.analyze.movesEarlier", {
                      told,
                      move: earlier.move,
                      from: signed(earlier.from),
                      to: earlier.to === null ? "—" : signed(earlier.to),
                  })
                : told,
        });
    }
    const { groups } = state.additions;
    const index = at.ply - line[0].ply;
    const actionOf = (row: MoveRow) =>
        loading
            ? null
            : rowAction({
                  line,
                  index,
                  row,
                  ahead: ahead(row.usi),
                  groups,
                  writable: state.writable,
                  reading: analysis.reading,
              });
    function buttonOf(row: MoveRow) {
        const action = actionOf(row);
        return (
            action && (
                <RowButton
                    action={action}
                    move={formatBookMove(at.position, row.usi, notation, at.move)}
                    busy={edits.busy}
                    onPress={() => void apply(row.usi, action)}
                    onLook={(looking) => setPreview(looking ? row.usi : null)}
                />
            )
        );
    }

    // 見ているだけの間は、欄の上の結論が、定跡に無い棋譜の手の行を兼ねる。
    const rows = leaves && !reads && told ? table.rows.slice(1) : table.rows;
    /** 行の手を取り消すと、一緒に消える手があるまとまり。1 手だけ消えるなら、行のボタンで取り消せる。 */
    const chains = new Map(
        (reads && state.writable ? rows : []).flatMap(({ usi }) => {
            const group = chosenGroup(groups, at.sfen, usi);
            if (!group) return [];
            const steps = removedWith(groups, group.id)
                .flatMap(usedMovesOf)
                .map(({ step }) => step);
            return steps.length > 1 ? [[usi, { id: group.id, steps }] as const] : [];
        }),
    );
    // ボタンのある行と無い行が混ざるときだけ、無いわけを書く。
    const isMixed = reads && rows.some((row) => actionOf(row)?.kind === "revise");
    const all: VirtualRow[] = candidateRows({
        ...table,
        rows,
        position: at.position,
        previousMove: at.move,
        height: layout.moveRow,
        ahead,
        reads: reads
            ? {
                  waits: analysis.reading ? table.wants : [],
                  action: buttonOf,
                  note: ({ usi, book, read }) =>
                      isMixed && book && read && settlesLater(ahead(usi), line, at)
                          ? t("bookPage.analyze.settlesLater")
                          : undefined,
                  joins: ({ usi }) => chains.has(usi),
              }
            : undefined,
        // 読み込んでいる間は、前の局面の行が残っている。
        onSelect: (usi) => !loading && actions.choose(usi),
        onPreview: setPreview,
    });
    for (const [usi, { id, steps }] of chains) {
        all.splice(all.findIndex(({ key }) => key === usi) + 1, 0, {
            key: `chain ${usi}`,
            height: layout.moveRow,
            node: () => <AddedChain steps={steps} busy={edits.busy} onUndo={() => void undo(id)} />,
        });
    }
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
                            ? t("bookPage.moves.foldAll", { n: rows.length })
                            : t("bookPage.line.moreCount", { n: hidden })
                    }
                    name={
                        full
                            ? t("bookPage.moves.foldAll", { n: rows.length })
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
    const earlier = reads && at.known !== null ? (stepsBefore(line, index) ?? []) : [];
    const blocked = reads && !state.writable;
    const above =
        (reads ? BOOK_COLUMNS_HEIGHT : 0) + (blocked || earlier.length > 0 ? STEPS_HEIGHT : 0);
    const room = height === undefined ? undefined : height - above;
    // 残りも出した表では、下端に残す「たたむ」の行が、手の行を途中で隠さないようにする。
    const seen =
        room !== undefined && full && rowsHeight(all) > room
            ? Math.floor(room / layout.moveRow) * layout.moveRow
            : room;
    return (
        <>
            {reads && (
                <div className={cn("bg-background", height === undefined && "sticky top-0 z-2")}>
                    <BookCandidateColumns {...readColumns()} best={<BestRead table={table} />}>
                        <AnalysisStatus table={table} analysis={analysis} ready={ready} />
                    </BookCandidateColumns>
                    {(blocked || earlier.length > 0) && (
                        <div style={{ height: rem(STEPS_HEIGHT) }}>
                            <EarlierSteps steps={blocked ? null : earlier} />
                        </div>
                    )}
                </div>
            )}
            <VirtualRows
                rows={all}
                height={seen === undefined ? undefined : Math.min(seen, rowsHeight(all))}
                top={
                    revealed === null || seen === undefined
                        ? 0
                        : Math.max(0, (revealed + REVEALED) * layout.moveRow - seen)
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
