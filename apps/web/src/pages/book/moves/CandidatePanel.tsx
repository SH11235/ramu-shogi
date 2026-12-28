import { listLegalMoves, type StudyScore } from "@shogi/app-core";
import type { AddedStep } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import {
    BOOK_COLUMNS_HEIGHT,
    BookCandidateColumns,
    BookMoreRow,
    BookToBestRead,
    BookToRow,
    BookWaitingRow,
} from "@shogi/ui/components/book/BookCandidate";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { formatBookMove, withTurnMark } from "@shogi/ui/notation/moveDisplay";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAdditionEdits } from "../added/useAdditionEdits";
import { AddingNote } from "../analyze/AddingNote";
import { AnalysisStatus } from "../analyze/AnalysisStatus";
import { type MoveRow, type RowPut, rowActions, stepsBefore } from "../analyze/adding";
import { actionsWidth, RowButtons } from "../analyze/RowButton";
import { MULTI_PV } from "../analyze/reader";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { rem, rowSize } from "../layout";
import { LeaveText, SimilarPanel } from "../similar/SimilarPanel";
import { useBookViewer } from "../viewer/context";
import { moveKey, signed } from "../viewer/values";
import { candidateRows, columnNames } from "./candidateRows";
import { moveRowFocus } from "./moveRowFocus";
import { UnreadableBook } from "./UnreadableBook";
import { useAhead } from "./useAhead";
import { useLookOnWheel } from "./useLookOnWheel";
import type { MoveTable } from "./useMoveTable";
import { useWholes } from "./useWholes";
import { rowsHeight, SHIFT_MS, type VirtualRow, VirtualRows } from "./VirtualRows";

/** 行の右端のボタンと「ほか n」。行そのものは、下に行が増えても動かない。 */
const PRESSED_BUTTON = "button:not([data-book-candidate]), button[aria-expanded]";
/** 足すと何が入るかを書く行の高さ。 */
const NOTE_HEIGHT = 36;
/** 行が動き終えてから、行のボタンを押せるようにするまで。押そうとしていた所に、別の手が来ている。 */
const SETTLE_MS = 600;

/** 行の位置が替わってから、少しの間だけ true。 */
function useSettling(): [boolean, () => void] {
    const [shifts, setShifts] = useState(0);
    const [settled, setSettled] = useState(0);
    useEffect(() => {
        const timer = setTimeout(() => setSettled(shifts), SHIFT_MS + SETTLE_MS);
        return () => clearTimeout(timer);
    }, [shifts]);
    return [shifts !== settled, () => setShifts((n) => n + 1)];
}

interface CandidatePanelProps {
    table: MoveTable;
    analysis: AnalysisSwitch;
    /** 検討のエンジンの準備ができた。 */
    ready: boolean;
    /** 使える高さ。行が少なければ、欄はこれより低くなる。 */
    height: number;
    width: number;
    /** 定跡に無い棋譜の手を、欄の上の結論が言っている。 */
    told: boolean;
    /** ツリーの、狭い列に出す。 */
    slim?: boolean;
}

/** 表と、候補手の無い局面では、その下に続く似た局面。手を足して候補手ができても、表を作り直さない。 */
export function CandidateBody(props: CandidatePanelProps) {
    const { layout, setPreview } = useBookViewer();
    const { table, height } = props;
    const wheel = useLookOnWheel(setPreview);
    const { at, reads } = table;
    const stacks = at.known !== null && at.moves.length === 0;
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
            {...wheel}
            onPointerLeave={() => {
                wheel.onPointerLeave();
                table.keepStill(false);
            }}
        >
            {stacks && !reads && <LeaveText at={at} className="md:px-3" />}
            <CandidatePanel {...props} height={stacks ? undefined : height} />
            {stacks && (
                <div className="border-t border-border pt-1 md:px-3">
                    <SimilarPanel
                        at={at}
                        flows
                        slim={props.slim}
                        prepared={table.landings.returning !== null}
                    />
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
function CandidatePanel({
    table,
    analysis,
    ready,
    height,
    width,
    told: isTold,
    slim = false,
}: CandidateTableProps) {
    const viewer = useBookViewer();
    const { state, line, layout, loading, failure, changed, preview, actions, setPreview } = viewer;
    const { at, hidden, full, reading, reads, played, leaves, best, unfolded, landings } = table;
    const notation = useMoveDisplayNotation();
    const edits = useAdditionEdits();
    const [visible, setVisible] = useState<string[]>([]);
    const [seesBest, setSeesBest] = useState(true);
    /** 最後に続きを開いた行。 */
    const [grown, setGrown] = useState<{ sfen: string; usi: string } | null>(null);
    /** 列の名前の行の札で送った行と、押した回数。同じ行へ、もう一度送れる。 */
    const [sent, setSent] = useState({ sfen: at.sfen, usi: "", times: 0 });
    const [together, setTogether] = useState<Together | null>(null);
    const [settling, startSettling] = useSettling();
    /** 読み上げにだけ使う。目では、行の値が光って替わるのが見える。 */
    const [told, setTold] = useState("");
    const ahead = useAhead(
        at,
        at.moves.map(({ usi }) => usi).filter((usi) => visible.includes(usi)),
    );
    const whole = useWholes(
        at,
        unfolded.filter((usi) => ahead(usi)?.end === "limit"),
    );
    // 離れて戻ったら、また 1 位から見せる。
    if (grown && grown.sfen !== at.sfen) setGrown(null);
    if (sent.sfen !== at.sfen) setSent({ sfen: at.sfen, usi: "", times: 0 });
    // 見ているだけの間は、欄の上の結論が、定跡に無い棋譜の手の行を兼ねる。
    const rows = leaves && !reads && isTold ? table.rows.slice(1) : table.rows;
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
    const nameOf = (usi: string) => formatBookMove(at.position, usi, notation, at.move);
    async function add(usi: string, steps: AddedStep[], revises = false) {
        const move = withTurnMark(at.position.turn, nameOf(usi));
        const done = await edits.add(steps);
        if (!done) return;
        // 前に取り消した手の「元に戻す」が、いま足した手のことに読める。
        actions.settleNotice();
        const value = signed(done.value ?? steps.at(-1)?.value ?? 0);
        const said = revises
            ? t("bookPage.analyze.replaced", { move, value })
            : t("bookPage.analyze.added", { move, value });
        setTold(done.withEarlier(said));
    }
    const { groups } = state.additions;
    const index = at.ply - line[0].ply;
    const { turn } = at.position;
    const isEmptied = at.moves.every(({ origin }) => origin === "added");
    /** 足した手だけで値の決まる局面で、足すと手前の評価値が良くなる、今の読みの最善。 */
    function isBetter(usi: string, put: RowPut | null): boolean {
        const now = at.moves.at(0)?.value;
        if (usi !== best || put?.kind !== "add" || now == null || !isEmptied) return false;
        const value = put.lands ?? put.steps.at(-1)?.value ?? 0;
        return turn === "sente" ? value > now : value < now;
    }
    function actionOf(row: MoveRow) {
        // 読み込んでいる間は、出ている局面が、いまの手順に無いことがある。
        if (loading) return null;
        const { usi } = row;
        const actions = rowActions({
            line,
            index,
            row,
            ahead: ahead(usi),
            lands: landings.of(usi),
            groups,
            writable: state.writable,
        });
        // 検討していない間は、取り消すほかにできることが無い。
        const shown = reads ? actions : { ...actions, put: null, isDerived: false };
        const width = actionsWidth(shown, slim);
        if (width === 0) return null;
        const node = (
            <RowButtons
                actions={shown}
                move={nameOf(usi)}
                slim={slim}
                better={isBetter(usi, shown.put)}
                busy={edits.busy}
                locked={settling}
                onPut={({ kind, steps }) => void add(usi, steps, kind === "revise")}
                onUndo={({ id }) => void undo(id)}
                onLook={(looking) => setPreview(looking ? usi : null)}
            />
        );
        return { width, node };
    }

    const all: VirtualRow[] = candidateRows({
        ...table,
        rows,
        position: at.position,
        ply: at.ply + 1,
        previousMove: at.move,
        notation,
        size: rowSize(layout, width),
        ahead,
        whole,
        lands: landings.of,
        waits: reads ? (analysis.reading ? table.wants : []) : undefined,
        looked: preview,
        action: actionOf,
        isChanged: (usi) => changed.has(moveKey(at.sfen, usi)),
        // 読み込んでいる間は、前の局面の行が残っている。
        onSelect: (usi, then) => !loading && actions.choose(usi, undefined, then),
        onOpen(usi) {
            setGrown(unfolded.includes(usi) ? null : { sfen: at.sfen, usi });
            table.toggle(usi);
        },
        onPreview: setPreview,
    });
    const [first] = all;
    const isDown = first && visible.length > 0 && !visible.includes(first.key);
    const earlier = reads && !loading ? (stepsBefore(line, index) ?? []) : [];
    const key = earlier.map(({ sfen, usi }) => `${sfen} ${usi}`).join("\n");
    if (key !== "" && (together?.sfen !== at.sfen || together.key !== key)) {
        setTogether({ sfen: at.sfen, key, steps: earlier });
    }
    const blocked = reads && !state.writable;
    const notes = blocked || (reads && together?.sfen === at.sfen);
    const above = BOOK_COLUMNS_HEIGHT + (notes ? NOTE_HEIGHT : 0);
    if (hidden > 0 || full) {
        const { moveRow } = layout;
        // 1 行に満たない余りは「ほか n」に足して、棋譜の欄と下端をそろえる。
        const left = (height ?? 0) - above - rowsHeight(all) - moveRow;
        all.push({
            key: "more",
            height: moveRow + (left > 0 && left < moveRow ? left : 0),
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
                    onPress={full ? table.fold : table.open}
                />
            ),
        });
    }
    if (reads && analysis.reading && rows.every(({ book }) => book === null)) {
        // 初めの手が出そろったときに、下にあるものを動かさない。棋譜の手は、上位に入らなければ 1 行増える。
        const extra = leaves && !reading?.moves.some(({ usi }) => usi === played) ? 1 : 0;
        const lines = Math.min(MULTI_PV, listLegalMoves(at.position).length);
        for (let n = rows.length; n < lines + extra; n++) {
            all.push({
                key: `wait ${n}`,
                height: layout.moveRow,
                node: () => <BookWaitingRow width={width} />,
            });
        }
    }
    const seen = height === undefined ? undefined : Math.min(height - above, rowsHeight(all));
    const sentTo = all.findIndex(({ key }) => key === sent.usi);
    const send = (usi: string) =>
        setSent(({ times }) => ({ sfen: at.sfen, usi, times: times + 1 }));
    let lead: ReactNode = null;
    const bestRead = reading?.placed.find(({ usi }) => usi === best);
    if (reads && bestRead && !seesBest) {
        const to = {
            down:
                all.findIndex(({ key }) => key === best) >
                all.findIndex(({ key }) => key === visible[0]),
            onPress: () => send(bestRead.usi),
        };
        lead = <ToBest {...to} table={table} score={bestRead.score} slim={slim} />;
    } else if (isDown) {
        lead = <BookToRow onPress={() => send(first.key)}>{t("bookPage.moves.toFirst")}</BookToRow>;
    }
    return (
        <>
            <div className={cn("bg-background", height === undefined && "sticky top-0 z-2")}>
                <BookCandidateColumns {...columnNames(at.moves, reads)} width={width} lead={lead}>
                    {reads && (
                        <AnalysisStatus
                            table={table}
                            analysis={analysis}
                            ready={ready}
                            slim={slim}
                        />
                    )}
                </BookCandidateColumns>
                {notes && (
                    <div style={{ height: rem(NOTE_HEIGHT) }}>
                        <AddingNote
                            blocked={blocked}
                            steps={together?.sfen === at.sfen ? together.steps : earlier}
                            done={at.moves.length > 0}
                        />
                    </div>
                )}
                <p role="status" className="sr-only">
                    {told}
                </p>
            </div>
            <VirtualRows
                rows={all}
                height={seen}
                // 検討を始めたら、送ってあった表を上へ戻して、読んだ値を見せる。
                anchor={`${at.sfen}${reads ? " reads" : ""}`}
                top={sentTo < 0 ? 0 : rowsHeight(all.slice(0, sentTo))}
                aim={String(sent.times)}
                grown={grown?.usi}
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
                // 「ほか n」が下へずれただけなら、手の行のボタンはそのまま押せる。
                onShift={(keys) => rows.some(({ usi }) => keys.includes(usi)) && startSettling()}
            />
        </>
    );
}

interface ToBestProps {
    table: Pick<MoveTable, "at" | "best">;
    score: StudyScore;
    down: boolean;
    slim: boolean;
    onPress: () => void;
}

/** 今の読みで最善の手の行が見えないときの、そこへ送る札。 */
function ToBest({ table: { at, best }, score, slim, ...to }: ToBestProps) {
    const notation = useMoveDisplayNotation();
    const { turn } = at.position;
    const name = withTurnMark(turn, formatBookMove(at.position, best ?? "", notation, at.move));
    return (
        <BookToBestRead
            {...to}
            label={t("bookPage.similar.first")}
            turn={turn}
            name={name}
            score={slim ? null : score}
            mate={t("bookPage.analyze.mate")}
        />
    );
}
