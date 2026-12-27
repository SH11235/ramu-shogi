import { useState } from "react";
import type { MoveRow } from "../analyze/adding";
import { type Reading, rankMoves } from "../analyze/reading";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { SHOWN_MOVES } from "../layout";
import { useBookViewer } from "../viewer/context";
import { fillGaps, shortlist } from "./shortlist";
import { type ShownPosition, useShownPosition } from "./useShownPosition";

interface OpenedMoves {
    sfen: string;
    /** 表の「ほか n」を押した。棋譜から開いたときは、上から見せる。 */
    reveals: boolean;
}

/** 検討の間の行の順と順位。読みが進んでも、足した手で定跡の順位が替わっても、動かさない。 */
export interface HeldOrder {
    sfen: string;
    /** 定跡の手を 1 位から。空なら、定跡に無い局面。 */
    book: readonly string[];
    /** 初めに見せる、定跡の手。 */
    brief: readonly string[];
    /** 初めに見せた手のほかに、検討で見つけた手。見つけた順。 */
    found: readonly string[];
    /** 止めた後、良い順に並べた。 */
    sorted: boolean;
}

interface OrderInput {
    at: ShownPosition["at"];
    brief: readonly string[];
    reading: Reading | null;
    stopped: boolean;
}

/** 足した手を全部取り消して、定跡に無い局面へ戻ったら、並べ方も定跡に無い局面のものに戻す。 */
const emptied = (held: HeldOrder, { moves }: OrderInput["at"]): HeldOrder =>
    held.book.length === 0 || moves.length > 0
        ? held
        : {
              ...held,
              book: [],
              brief: [],
              found: [...new Set([...held.book, ...held.found])],
              sorted: false,
          };

/** `held` に、新しく見つけた手を足す。変わる所が無ければ、`held` をそのまま返す。 */
export function holdOrder(
    held: HeldOrder | null,
    { at, brief, reading, stopped }: OrderInput,
): HeldOrder {
    const base: HeldOrder =
        held?.sfen === at.sfen
            ? emptied(held, at)
            : {
                  sfen: at.sfen,
                  book: at.moves.map(({ usi }) => usi),
                  brief,
                  found: [],
                  sorted: false,
              };
    const placed = reading?.placed ?? [];
    const shown = new Set([...base.brief, ...base.found]);
    const added = at.moves.map(({ usi }) => usi).filter((usi) => !base.book.includes(usi));
    const fresh = [...new Set([...placed.map(({ usi }) => usi), ...added])].filter(
        (usi) => !shown.has(usi),
    );
    const sorts = stopped && base.book.length === 0 && !base.sorted;
    if (fresh.length === 0 && !sorts && (stopped || !base.sorted)) return base;

    const found = [...base.found, ...fresh];
    if (sorts && reading) {
        const ranked = rankMoves(reading);
        const rank = (usi: string) => (ranked.includes(usi) ? ranked.indexOf(usi) : ranked.length);
        found.sort((a, b) => rank(a) - rank(b));
    }
    return { ...base, found, sorted: stopped && (sorts || base.sorted) };
}

interface Listed {
    /** 棋譜で指した手。 */
    played: string | null;
    /** 定跡の手を全部出す。 */
    full: boolean;
}

/** 行の順。定跡に無い棋譜の手、定跡の手を 1 位から、検討で見つけた定跡に無い手。 */
export function listRows(
    { book, brief, found }: Pick<HeldOrder, "book" | "brief" | "found">,
    { played, full }: Listed,
): readonly string[] {
    const shown = fillGaps(book, new Set([...brief, ...found]));
    const known = full ? book : book.filter((usi) => shown.has(usi));
    const others = found.filter((usi) => usi !== played && !book.includes(usi));
    const outside = played !== null && !book.includes(played) ? [played] : [];
    return [...outside, ...known, ...others];
}

export interface MoveTable extends ShownPosition {
    /** 次の手の行。 */
    rows: readonly MoveRow[];
    /** 初めに見せた手のほかに、検討で見つけた手。 */
    found: readonly string[];
    /** 「ほか n」にまとめた手の数。 */
    hidden: number;
    /** 「ほか n」の手も出してある。 */
    full: boolean;
    /** `rows` の先頭が、定跡に無い棋譜の手。 */
    leaves: boolean;
    /** 検討の値を並べている。 */
    reads: boolean;
    /** 並べている読み。まだ 1 つも読めていなければ null。 */
    reading: Reading | null;
    /** 上位に入らなくても、検討で値を出す手。 */
    wants: readonly string[];
    /** 盤に塗った矢印を引く手。検討の間は、今の読みの最善。 */
    best: string | null;
    /** 「ほか n」を押して出した、初めの行の位置。押していなければ null。 */
    revealed: number | null;
    /** 局面 `sfen` の手を全部出す。 */
    open: (sfen: string, reveals: boolean) => void;
    /** 「ほか n」に畳む。 */
    fold: () => void;
}

/**
 * 次の手の欄に出す行と、最善の手。表・木・盤の矢印・数字のキーが同じものを使うので、1 つだけ置く。
 */
export function useMoveTable(
    analysis: AnalysisSwitch,
    readings: ReadonlyMap<string, Reading>,
): MoveTable {
    const { view, current } = useBookViewer();
    const shown = useShownPosition();
    const { at, next } = shown;
    const [opened, setOpened] = useState<OpenedMoves | null>(null);
    const [held, setHeld] = useState<HeldOrder | null>(null);
    // 離れて戻ったら、また近い手だけにする。
    if (opened && opened.sfen !== current.sfen) setOpened(null);

    const found = view.panel === "analyze" ? readings.get(at.sfen) : undefined;
    const reading = found && found.placed.length > 0 ? found : null;
    const reads =
        view.panel === "analyze" && at.known !== null && (analysis.reading || reading !== null);
    // 盤の下の「›」で進む手。薦める手と同じなら、印を 2 つ付けない。
    const leads = next !== null && (reads || next !== at.moves.at(0)?.usi) ? next : null;
    const played = shown.played ?? leads;

    const order = holdOrder(reads ? held : null, {
        at,
        brief: shortlist(at.moves, SHOWN_MOVES, [next, played]).map(({ usi }) => usi),
        reading,
        stopped: !analysis.reading && reading !== null && !reading.running,
    });
    const keeps = reads ? order : null;
    if (keeps !== held) setHeld(keeps);

    const full = opened?.sfen === at.sfen;
    const listed = listRows(order, { played, full });
    const rowOf = (usi: string): MoveRow => {
        const index = order.book.indexOf(usi);
        return {
            usi,
            book: at.moves.find((move) => move.usi === usi) ?? null,
            // 取り消した手は、行だけを残す。
            rank: index === -1 || !at.moves.some((move) => move.usi === usi) ? null : index + 1,
            read: reading?.placed.find((move) => move.usi === usi) ?? null,
        };
    };
    const first = at.moves.at(0);
    const inBook = (usi: string) => order.book.includes(usi);
    const known = listRows(order, { played, full: false }).filter(inBook);
    const isHidden = (usi: string) => inBook(usi) && !known.includes(usi);
    const wants = [...(played === null ? [] : [played]), ...order.brief, ...known];
    return {
        ...shown,
        played,
        rows: listed.map(rowOf),
        found: order.found,
        hidden: full ? 0 : order.book.length - known.length,
        full: full && order.book.length > known.length,
        leaves: played !== null && !order.book.includes(played),
        reads,
        reading,
        wants: at.sfen === current.sfen ? [...new Set(wants)] : [],
        best: (reading && rankMoves(reading)[0]) ?? (first?.value != null ? first.usi : null),
        revealed: full && opened.reveals ? listed.findIndex(isHidden) : null,
        open: (sfen, reveals) => setOpened({ sfen, reveals }),
        fold: () => setOpened(null),
    };
}
