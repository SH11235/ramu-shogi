import { listLegalMoves, type StudyScore } from "@shogi/app-core";
import type { AddedStep, AheadMove } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import {
    actionRoom,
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
import { AnalysisStatus } from "../analyze/AnalysisStatus";
import { type MoveRow, rowActions } from "../analyze/adding";
import { actionsWidth, RowButtons } from "../analyze/RowButton";
import { MULTI_PV } from "../analyze/reader";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { CLICK_WAIT } from "../analyze/usePressed";
import { moreHeight, rem, rowSize, unitPx } from "../layout";
import { OutsideHead, SimilarPanel } from "../similar/SimilarPanel";
import { useBookViewer } from "../viewer/context";
import { moveKey, signed } from "../viewer/values";
import { candidateRows, columnNames } from "./candidateRows";
import { moveRowFocus } from "./moveRowFocus";
import { TurnMark } from "./TurnMark";
import { UnreadableBook } from "./UnreadableBook";
import { linePassing, useAhead } from "./useAhead";
import { useLookOnWheel } from "./useLookOnWheel";
import type { MoveTable } from "./useMoveTable";
import { useWholes } from "./useWholes";
import { rowsHeight, SHIFT_MS, type VirtualRow, VirtualRows } from "./VirtualRows";

/** 行の右端のボタンと「ほか n」。行そのものは、下に行が増えても動かない。 */
const PRESSED_BUTTON = "button:not([data-book-candidate]), button[aria-expanded]";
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
    /** ツリーの列。いままでの手の列と同じく、列の頭に手数を書く。 */
    column?: boolean;
}

/** 表と、候補手の無い局面では、その下に続く似た局面。手を足して候補手ができても、表を作り直さない。 */
export function CandidateBody(props: CandidatePanelProps) {
    const { layout, failure, setPreview } = useBookViewer();
    const { table, height } = props;
    const wheel = useLookOnWheel(setPreview);
    const { at, reads } = table;
    const outside = at.known !== null && at.moves.length === 0;
    // 似た局面も定跡から読む。読めなくなったら、札を並べずに、読めなくなったことだけを知らせる。
    const stacks = outside && failure === null;
    // 検討の間は読めた手を残すので、読めなくなったことは表の下で知らせ、行を動かさない。1 行も残らない低い窓
    // (`crowded`) でだけ、知らせを先に出し、表と続けて送る。
    const lost = failure !== null && reads;
    const [lostHeight, setLostHeight] = useState(0);
    const left = height - (lost ? lostHeight : 0);
    const crowded = lost && left < BOOK_COLUMNS_HEIGHT + layout.moveRow;
    const flows = stacks || crowded;
    // 表の代わりに出す知らせも、低い窓では入りきらない。
    const scrolls = flows || (failure !== null && !reads);
    const scroller = useRef<HTMLDivElement>(null);
    // 送れない形の間に戻した位置は効かず、送れる形になると、前に送った位置が戻る。
    const shown = scrolls && `${at.sfen} ${crowded}`;
    useLayoutEffect(() => {
        if (shown && scroller.current) scroller.current.scrollTop = 0;
    }, [shown]);
    const rows = <CandidatePanel key="rows" {...props} height={flows ? undefined : left} />;
    const notice = lost && (
        <div
            key="notice"
            ref={(element) => {
                if (!element) return;
                const observer = new ResizeObserver(() =>
                    setLostHeight(element.offsetHeight / unitPx()),
                );
                observer.observe(element);
                return () => observer.disconnect();
            }}
            className="px-3"
        >
            <UnreadableBook />
        </div>
    );
    return (
        <div
            ref={scroller}
            data-kifu-scroll={scrolls ? "" : undefined}
            className={cn(
                scrolls && "overflow-y-auto",
                scrolls && layout.pageHeight === layout.h && "overscroll-y-contain",
            )}
            style={{ maxHeight: rem(height) }}
            onPointerOver={({ target }) => {
                const button = (target as Element).closest(PRESSED_BUTTON);
                if (!button) return table.release();
                table.keepStill(
                    button.closest<HTMLElement>("[data-book-row]")?.dataset.bookRow ?? null,
                );
            }}
            {...wheel}
            onPointerLeave={({ pointerType }) => {
                wheel.onPointerLeave();
                // 指は、離してから押したことになるまでの間にも、ここを通る。
                if (pointerType === "mouse") table.release();
                else setTimeout(table.release, CLICK_WAIT);
            }}
        >
            {outside && !reads && (
                <OutsideHead
                    at={at}
                    analysis={props.analysis}
                    returns={!!table.landings.returning?.length}
                    className="md:px-3"
                />
            )}
            {crowded ? [notice, rows] : [rows, notice]}
            {stacks && (
                <div
                    className="border-t border-border pt-1 md:px-3"
                    // 札にマウスが載っていても、読んだ手は上の表に足していく。
                    onPointerOver={(event) => {
                        event.stopPropagation();
                        table.release();
                    }}
                >
                    <SimilarPanel
                        at={at}
                        flows
                        slim={props.slim}
                        returning={table.landings.returning}
                    />
                </div>
            )}
        </div>
    );
}

/**
 * 手 `ahead` の値を決めている先の手がある局面へ、最善の続きをたどって移る。たどっている間に別の局面へ移ったら、
 * やめる。
 */
function useGoToSource(at: MoveTable["at"]) {
    const viewer = useBookViewer();
    const { book, view, actions } = viewer;
    const path = linePassing(viewer, at);
    const place = JSON.stringify([path, view.ply]);
    const tracing = useRef<AbortController>(undefined);
    useEffect(() => {
        const stop = () => tracing.current?.abort();
        return place ? stop : undefined;
    }, [place]);
    return async (ahead: AheadMove | undefined) => {
        if (!ahead || !path) return;
        tracing.current?.abort();
        const controller = new AbortController();
        tracing.current = controller;
        const { signal } = controller;
        const { usi, end } = ahead;
        const found =
            end === "limit"
                ? await book.continuation({ line: path, move: usi }, signal).catch(() => null)
                : ahead;
        if (found && !signal.aborted) actions.choose(usi, at.ply, found.replies.slice(0, -1));
    };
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
    column = false,
}: CandidateTableProps) {
    const { state, line, layout, loading, failure, changed, preview, actions, setPreview } =
        useBookViewer();
    const { at, hidden, full, reading, reads, played, leaves, best, unfolded, landings } = table;
    const notation = useMoveDisplayNotation();
    const edits = useAdditionEdits();
    const goToSource = useGoToSource(at);
    const [visible, setVisible] = useState<string[]>([]);
    const [bestRow, setBestRow] = useState({ seen: true, below: false });
    /** 最後に続きを開いた行。 */
    const [grown, setGrown] = useState<{ sfen: string; usi: string } | null>(null);
    /** 列の名前の行の札で送った行と、押した回数。同じ行へ、もう一度送れる。 */
    const [sent, setSent] = useState({ sfen: at.sfen, usi: "", times: 0 });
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
    if (failure && !reads) return <UnreadableBook className="px-3" />;

    async function undo(id: string) {
        const removed = await edits.remove([id]);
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
        const whole = done.withEarlier(said);
        // 棋譜の欄が出ていなければ、手前の手の値が替わったことは、行を見ても分からない。
        if (whole === said) setTold(said);
        else actions.notify({ message: whole });
    }
    const { groups } = state.additions;
    const index = at.ply - line[0].ply;
    const fit = { slim, room: actionRoom(width) };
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
        const shown = reads ? actions : { ...actions, put: null, source: null };
        const width = actionsWidth(shown, fit);
        if (width === 0) return null;
        // 書いてある値と違う値で足さない。
        const waits = shown.put?.kind === "add" && shown.put.lands !== null && landings.outdated;
        const node = (
            <RowButtons
                actions={shown}
                move={nameOf(usi)}
                fit={fit}
                best={usi === best}
                busy={edits.busy}
                locked={settling || waits}
                onPut={({ kind, steps }) => void add(usi, steps, kind === "revise")}
                onUndo={({ id }) => void undo(id)}
                onSource={() => void goToSource(ahead(usi))}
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
    if (hidden > 0 || full) {
        const { moveRow } = layout;
        // 1 行に満たない余りは「ほか n」に足して、棋譜の欄と下端をそろえる。
        const left =
            height === undefined ? 0 : height - BOOK_COLUMNS_HEIGHT - rowsHeight(all) - moveRow;
        all.push({
            key: "more",
            height: moreHeight(moveRow, left),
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
    const seen =
        height === undefined ? undefined : Math.min(height - BOOK_COLUMNS_HEIGHT, rowsHeight(all));
    const sentTo = all.findIndex(({ key }) => key === sent.usi);
    const send = (usi: string) =>
        setSent(({ times }) => ({ sfen: at.sfen, usi, times: times + 1 }));
    let lead: ReactNode = column && (
        <>
            <span className="font-semibold text-wafuu-sumi">
                {t("bookPage.viewer.ply", { n: at.ply + 1 })}
            </span>{" "}
            <TurnMark turn={at.position.turn} />
        </>
    );
    const bestRead = reading?.placed.find(({ usi }) => usi === best);
    if (reads && bestRead && !bestRow.seen) {
        const to = {
            // 外の欄に送らせる間は、隠れている行も `visible` に入る。
            down:
                height === undefined
                    ? bestRow.below
                    : all.findIndex(({ key }) => key === best) >
                      all.findIndex(({ key }) => key === visible[0]),
            onPress: () => send(bestRead.usi),
        };
        lead = <ToBest {...to} table={table} score={bestRead.score} slim={slim} />;
    } else if (isDown) {
        lead = <BookToRow onPress={() => send(first.key)}>{t("bookPage.moves.toFirst")}</BookToRow>;
    }
    return (
        // 列の名前を、下に続く似た局面の上には残さない。
        <div>
            <div className={cn("bg-background", height === undefined && "sticky top-0 z-2")}>
                <BookCandidateColumns
                    {...columnNames(at.moves, reads, analysis.reading)}
                    width={width}
                    lead={lead}
                >
                    {(room) => (
                        <AnalysisStatus
                            table={table}
                            analysis={analysis}
                            ready={ready}
                            room={room}
                        />
                    )}
                </BookCandidateColumns>
                <p role="status" className="sr-only">
                    {told}
                </p>
            </div>
            <VirtualRows
                rows={all}
                height={seen}
                // 検討を始めたら、送ってあった表を上へ戻して、読んだ値を見せる。
                anchor={`${at.sfen}${reads ? " reads" : ""}`}
                ply={at.ply}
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
                covered={height === undefined ? BOOK_COLUMNS_HEIGHT : 0}
                onWatch={(seen, below) => setBestRow({ seen, below })}
                onKeyDown={moveRowFocus}
                // 「ほか n」が下へずれただけなら、手の行のボタンはそのまま押せる。
                onShift={(keys) => rows.some(({ usi }) => keys.includes(usi)) && startSettling()}
            />
        </div>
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
