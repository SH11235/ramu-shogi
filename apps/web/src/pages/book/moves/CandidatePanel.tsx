import { listLegalMoves } from "@shogi/app-core";
import type { AddedStep } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import {
    BOOK_COLUMNS_HEIGHT,
    BookCandidateColumns,
    BookMoreRow,
    BookWaitingRow,
} from "@shogi/ui/components/book/BookCandidate";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { formatBookMove, withTurnMark } from "@shogi/ui/notation/moveDisplay";
import { useLayoutEffect, useRef, useState } from "react";
import { useAdditionEdits } from "../added/useAdditionEdits";
import { AnalysisStatus } from "../analyze/AnalysisStatus";
import { type MoveRow, type RowAction, rowAction, stepsBefore } from "../analyze/adding";
import { BestRead } from "../analyze/BestRead";
import { RowButton } from "../analyze/RowButton";
import { MULTI_PV } from "../analyze/reader";
import { EarlierSteps } from "../analyze/StepsNote";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { useLandings } from "../analyze/useLandings";
import { type BookLayout, rem } from "../layout";
import { SimilarPanel } from "../similar/SimilarPanel";
import { useBookViewer } from "../viewer/context";
import { moveKey, signed } from "../viewer/values";
import { candidateRows, readColumns } from "./candidateRows";
import { moveRowFocus } from "./moveRowFocus";
import { UnreadableBook } from "./UnreadableBook";
import { useAhead } from "./useAhead";
import type { MoveTable } from "./useMoveTable";
import { cutHeight, rowsHeight, type VirtualRow, VirtualRows } from "./VirtualRows";

/** 「ほか n」を押した所から下に、少なくとも見せる行の数。 */
const REVEALED = 4;
/** 行の右端のボタンと「ほか n」。行そのものは、下に行が増えても動かない。 */
const PRESSED_BUTTON = "button:not([data-book-candidate]), button[aria-expanded]";
/** 一緒に足す手の行の高さ。 */
const STEPS_HEIGHT = 36;

/**
 * 送る表の、見える高さ。スマホでは画面の下端まで使い、行が途中で切れて見えるように、行の高さの方を決めてある。
 * 低い窓では、1 行目と見比べる 2 行目を切らない方を取る。
 */
function seenHeight(
    rows: readonly VirtualRow[],
    room: number,
    { kind, moveRow }: Pick<BookLayout, "kind" | "moveRow">,
): number {
    const cut = cutHeight(rows, room);
    return cut < rowsHeight(rows) && (kind === "phone" || cut < 2 * moveRow) ? room : cut;
}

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
            onPointerOver={({ target }) =>
                table.keepStill((target as Element).closest(PRESSED_BUTTON) !== null)
            }
            onPointerLeave={() => table.keepStill(false)}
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

/** 局面 `sfen` で、行の手と一緒に足す手。足した後も、下の行を動かさないように出しておく。 */
interface Together {
    sfen: string;
    key: string;
    steps: readonly AddedStep[];
}

interface CandidateTableProps extends Omit<CandidatePanelProps, "height"> {
    /** 使える高さ。省くと、全部の行を並べて、外の欄に送らせる。 */
    height?: number;
}

/** 次の手の表。検討の間は、同じ行に「今の読み」の列が増える。 */
function CandidatePanel({ table, analysis, ready, height, told }: CandidateTableProps) {
    const { state, line, layout, loading, failure, changed, actions, setPreview } = useBookViewer();
    const { at, hidden, full, reading, reads, revealed, played, leaves, best } = table;
    const notation = useMoveDisplayNotation();
    const edits = useAdditionEdits();
    const [visible, setVisible] = useState<string[]>([]);
    const [seesBest, setSeesBest] = useState(true);
    const [together, setTogether] = useState<Together | null>(null);
    const ahead = useAhead(
        at,
        at.moves.map(({ usi }) => usi).filter((usi) => visible.includes(usi)),
    );
    // 見ているだけの間は、欄の上の結論が、定跡に無い棋譜の手の行を兼ねる。
    const rows = leaves && !reads && told ? table.rows.slice(1) : table.rows;
    const outside = rows.filter(({ book, read }) => !book && read).map(({ usi }) => usi);
    const landing = useLandings(at, state.writable ? outside : []);
    if (failure && !reads) return <UnreadableBook />;

    async function undo(id: string) {
        const removed = await edits.remove(id);
        if (!removed) return;
        actions.notify({
            message: removed.said,
            action: {
                label: t("bookPage.added.restore"),
                onSelect: () => void edits.restore(removed.removal),
            },
        });
    }
    async function apply(usi: string, action: RowAction) {
        if (action.kind === "undo") return undo(action.id);
        // 押した行と同じ名前で知らせる。
        const { position } = at;
        const name = formatBookMove(position, usi, notation, at.move);
        const move = withTurnMark(position.turn, name);
        const done = await edits.add(action.steps);
        if (!done) return;
        const { value: landed, withEarlier } = done;
        const read = action.steps.at(-1)?.value ?? 0;
        const said =
            action.kind === "revise"
                ? t("bookPage.analyze.replaced", { move, value: signed(read) })
                : t("bookPage.analyze.added", { move, value: signed(landed ?? read) });
        actions.notify({ message: withEarlier(said) });
    }
    const { groups } = state.additions;
    const index = at.ply - line[0].ply;
    // 足した手だけで値の決まる局面に、それより良い読みの手がまだ入っていない。
    const lacksBest = at.moves.length > 0 && at.moves.every(({ origin }) => origin === "added");
    function buttonOf(row: MoveRow) {
        if (loading) return null;
        const action = rowAction({
            line,
            index,
            row,
            ahead: ahead(row.usi),
            lands: landing(row.usi),
            groups,
            writable: state.writable,
            reading: analysis.reading,
        });
        return (
            action && (
                <RowButton
                    action={action}
                    move={formatBookMove(at.position, row.usi, notation, at.move)}
                    busy={edits.busy}
                    urges={lacksBest && action.kind === "add" && row.usi === best}
                    onPress={(pressed) => void apply(row.usi, pressed)}
                    onLook={(looking) => setPreview(looking ? row.usi : null)}
                />
            )
        );
    }

    const all: VirtualRow[] = candidateRows({
        ...table,
        rows,
        position: at.position,
        previousMove: at.move,
        height: layout.moveRow,
        ahead,
        reads: reads ? { waits: analysis.reading ? table.wants : [] } : undefined,
        action: buttonOf,
        isChanged: (usi) => changed.has(moveKey(at.sfen, usi)),
        // 読み込んでいる間は、前の局面の行が残っている。
        onSelect: (usi) => !loading && actions.choose(usi),
        onPreview: setPreview,
    });
    if (hidden > 0 || full) {
        all.push({
            key: "more",
            height: layout.moveRow,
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
        for (let n = rows.length; n < lines + extra; n++) {
            all.push({ key: `wait ${n}`, height: layout.moveRow, node: () => <BookWaitingRow /> });
        }
    }
    const earlier = reads && at.known !== null ? (stepsBefore(line, index) ?? []) : [];
    const key = earlier.map(({ sfen, usi }) => `${sfen} ${usi}`).join("\n");
    if (key !== "" && (together?.sfen !== at.sfen || together.key !== key)) {
        setTogether({ sfen: at.sfen, key, steps: earlier });
    }
    const named = reads && together?.sfen === at.sfen ? together.steps : earlier;
    const blocked = reads && !state.writable;
    const notes = blocked || named.length > 0;
    const above = (reads ? BOOK_COLUMNS_HEIGHT : 0) + (notes ? STEPS_HEIGHT : 0);
    const seen = height === undefined ? undefined : seenHeight(all, height - above, layout);
    return (
        <>
            {reads && (
                <div className={cn("bg-background", height === undefined && "sticky top-0 z-2")}>
                    <BookCandidateColumns
                        {...readColumns()}
                        best={!seesBest && <BestRead table={table} />}
                    >
                        <AnalysisStatus table={table} analysis={analysis} ready={ready} />
                    </BookCandidateColumns>
                    {notes && (
                        <div style={{ height: rem(STEPS_HEIGHT) }}>
                            <EarlierSteps
                                steps={blocked ? null : named}
                                done={earlier.length === 0}
                            />
                        </div>
                    )}
                </div>
            )}
            <VirtualRows
                rows={all}
                height={seen}
                top={
                    revealed === null || seen === undefined
                        ? 0
                        : Math.max(0, Math.ceil(revealed + REVEALED - seen / layout.moveRow)) *
                          layout.moveRow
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
                watch={reads ? best : null}
                covered={height === undefined ? above : 0}
                onWatch={setSeesBest}
                onKeyDown={moveRowFocus}
            />
        </>
    );
}
