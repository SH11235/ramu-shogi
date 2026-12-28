import { listLegalMoves } from "@shogi/app-core";
import type { AddedStep } from "@shogi/book-client";
import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import {
    BOOK_COLUMNS_HEIGHT,
    BookCandidateColumns,
    BookMoreRow,
    BookToFirst,
    BookWaitingRow,
} from "@shogi/ui/components/book/BookCandidate";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { formatBookMove, withTurnMark } from "@shogi/ui/notation/moveDisplay";
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAdditionEdits } from "../added/useAdditionEdits";
import { AddingNote, type BetterMove } from "../analyze/AddingNote";
import { AnalysisStatus } from "../analyze/AnalysisStatus";
import { type MoveRow, type RowAction, rowAction, stepsBefore } from "../analyze/adding";
import { BestRead } from "../analyze/BestRead";
import { RowButton } from "../analyze/RowButton";
import { MULTI_PV } from "../analyze/reader";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { useLandings } from "../analyze/useLandings";
import { type BookLayout, rem, rowSize } from "../layout";
import { SimilarPanel } from "../similar/SimilarPanel";
import { useBookViewer } from "../viewer/context";
import { moveKey, signed } from "../viewer/values";
import { candidateRows, columnNames } from "./candidateRows";
import { moveRowFocus } from "./moveRowFocus";
import { UnreadableBook } from "./UnreadableBook";
import { useAhead } from "./useAhead";
import { useLookOnWheel } from "./useLookOnWheel";
import type { MoveTable } from "./useMoveTable";
import { useWholes } from "./useWholes";
import { cutHeight, rowsHeight, SHIFT_MS, type VirtualRow, VirtualRows } from "./VirtualRows";

/** 「ほか n」を押した所から下に、少なくとも見せる行の数。 */
const REVEALED = 4;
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

/**
 * 送る表の、見える高さ。スマホでは画面の下端まで使い、行が途中で切れて見えるように、行の高さの方を決めてある。
 * 低い窓では、1 行目と見比べる 2 行目を切らない方を取る。
 */
function seenHeight(
    rows: readonly VirtualRow[],
    room: number,
    fills: boolean,
    { kind, moveRow }: Pick<BookLayout, "kind" | "moveRow">,
): number {
    const cut = cutHeight(rows, room);
    if (cut === rowsHeight(rows)) return cut;
    return fills || kind === "phone" || cut < 2 * moveRow ? room : cut;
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
    /** 横に、欄の下端まで続く列がある。 */
    fills?: boolean;
    /** 検討の深さと最善の手を、欄の上に出してある。 */
    slim?: boolean;
}

/**
 * 表と、定跡に無い局面を検討している間は、その下に続く似た局面。
 * 手を足して定跡にある局面になっても、表を作り直さない。
 */
export function CandidateBody(props: CandidatePanelProps) {
    const { layout, setPreview } = useBookViewer();
    const { table, height } = props;
    const wheel = useLookOnWheel(setPreview);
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
            {...wheel}
            onPointerLeave={() => {
                wheel.onPointerLeave();
                table.keepStill(false);
            }}
        >
            <CandidatePanel {...props} height={stacks ? undefined : height} />
            {stacks && (
                <div className="border-t border-border pt-1 md:px-3">
                    <SimilarPanel at={at} flows slim={props.slim} />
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
    fills = false,
    slim = false,
}: CandidateTableProps) {
    const viewer = useBookViewer();
    const { state, line, layout, loading, failure, changed, preview, actions, setPreview } = viewer;
    const { at, hidden, full, reading, reads, revealed, played, leaves, best, unfolded } = table;
    const notation = useMoveDisplayNotation();
    const edits = useAdditionEdits();
    const [visible, setVisible] = useState<string[]>([]);
    const [seesBest, setSeesBest] = useState(true);
    /** 最後に続きを開いた行。 */
    const [grown, setGrown] = useState<{ sfen: string; usi: string } | null>(null);
    /** 「1位へ」を押した回数。押した後は、「ほか n」の所でなく、いちばん上を見せる。 */
    const [homed, setHomed] = useState({ sfen: at.sfen, times: 0 });
    const [together, setTogether] = useState<Together | null>(null);
    const [settling, startSettling] = useSettling();
    /** 読み上げにだけ使う。目では、行の値が光って替わるのが見える。 */
    const [told, setTold] = useState("");
    const ahead = useAhead(
        at,
        at.moves.map(({ usi }) => usi).filter((usi) => visible.includes(usi)),
    );
    const whole = useWholes(at, unfolded);
    // 離れて戻ったら、また 1 位から見せる。
    if (grown && grown.sfen !== at.sfen) setGrown(null);
    if (homed.sfen !== at.sfen) setHomed({ sfen: at.sfen, times: 0 });
    // 見ているだけの間は、欄の上の結論が、定跡に無い棋譜の手の行を兼ねる。
    const rows = leaves && !reads && isTold ? table.rows.slice(1) : table.rows;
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
    const nameOf = (usi: string) => formatBookMove(at.position, usi, notation, at.move);
    async function add(usi: string, steps: AddedStep[], revises = false) {
        const move = withTurnMark(at.position.turn, nameOf(usi));
        const done = await edits.add(steps);
        if (!done) return;
        const value = signed(done.value ?? steps.at(-1)?.value ?? 0);
        const said = revises
            ? t("bookPage.analyze.replaced", { move, value })
            : t("bookPage.analyze.added", { move, value });
        setTold(done.withEarlier(said));
    }
    const { groups } = state.additions;
    const index = at.ply - line[0].ply;
    const actionOf = (row: MoveRow) =>
        rowAction({
            line,
            index,
            row,
            ahead: ahead(row.usi),
            lands: landing(row.usi),
            groups,
            writable: state.writable,
            reading: analysis.reading,
        });
    function buttonOf(row: MoveRow) {
        const action = loading ? null : actionOf(row);
        return (
            action && (
                <RowButton
                    action={action}
                    move={nameOf(row.usi)}
                    slim={slim}
                    busy={edits.busy}
                    locked={settling}
                    onPress={(pressed: RowAction) =>
                        void (pressed.kind === "undo"
                            ? undo(pressed.id)
                            : add(row.usi, pressed.steps, pressed.kind === "revise"))
                    }
                    onLook={(looking) => setPreview(looking ? row.usi : null)}
                />
            )
        );
    }
    /** 足した手だけで値の決まる局面で、まだ入っていない、それより良い今の読みの最善。 */
    function findBetter(): BetterMove | null {
        const row = rows.find(({ usi, book }) => usi === best && !book);
        const action = row && !loading ? actionOf(row) : null;
        const now = at.moves.at(0)?.value;
        if (!row || action?.kind !== "add" || now == null) return null;
        const value = action.lands ?? action.steps.at(-1)?.value ?? 0;
        const { turn } = at.position;
        if (turn === "sente" ? value <= now : value >= now) return null;
        const name = withTurnMark(turn, nameOf(row.usi));
        return { usi: row.usi, name, value, steps: action.steps };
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
        reads: reads ? { waits: analysis.reading ? table.wants : [], lands: landing } : undefined,
        looked: preview,
        action: buttonOf,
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
                    onPress={() => {
                        setHomed({ sfen: at.sfen, times: 0 });
                        if (full) table.fold();
                        else table.open();
                    }}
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
    const earlier = reads && at.known !== null ? (stepsBefore(line, index) ?? []) : [];
    const key = earlier.map(({ sfen, usi }) => `${sfen} ${usi}`).join("\n");
    if (key !== "" && (together?.sfen !== at.sfen || together.key !== key)) {
        setTogether({ sfen: at.sfen, key, steps: earlier });
    }
    const blocked = reads && !state.writable;
    // 初めの手を足しても行がずれないように、定跡の手がまだ無い局面から出しておく。
    const onlyAdded = at.known !== null && at.moves.every(({ origin }) => origin === "added");
    const notes = reads && (blocked || onlyAdded);
    const above = BOOK_COLUMNS_HEIGHT + (notes ? NOTE_HEIGHT : 0);
    const seen = height === undefined ? undefined : seenHeight(all, height - above, fills, layout);
    const revealTop =
        revealed === null || seen === undefined || homed.times > 0
            ? 0
            : Math.max(0, rowsHeight(all.slice(0, revealed + REVEALED)) - seen);
    let lead: ReactNode = null;
    if (reads && !seesBest && !slim) {
        lead = <BestRead table={table} />;
    } else if (isDown) {
        lead = (
            <BookToFirst
                label={t("bookPage.moves.toFirst")}
                onPress={() => setHomed(({ sfen, times }) => ({ sfen, times: times + 1 }))}
            />
        );
    }
    return (
        <>
            <div className={cn("bg-background", height === undefined && "sticky top-0 z-2")}>
                <BookCandidateColumns {...columnNames(reads)} width={width} lead={lead}>
                    {reads && !slim && (
                        <AnalysisStatus table={table} analysis={analysis} ready={ready} />
                    )}
                </BookCandidateColumns>
                {notes && (
                    <div style={{ height: rem(NOTE_HEIGHT) }}>
                        <AddingNote
                            blocked={blocked}
                            steps={together?.sfen === at.sfen ? together.steps : earlier}
                            done={at.moves.length > 0}
                            better={onlyAdded ? findBetter() : null}
                            busy={edits.busy}
                            onAdd={({ usi, steps }) => void add(usi, steps)}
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
                top={revealTop}
                aim={`${revealed === null ? "" : "revealed"} ${homed.times}`}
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
