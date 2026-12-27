import { useState } from "react";
import type { MoveRow } from "../analyze/adding";
import { bestOf, bookValueOf, type Reading } from "../analyze/reading";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { SHOWN_MOVES } from "../layout";
import { useBookViewer } from "../viewer/context";
import { shortlist } from "./shortlist";
import { type ShownPosition, useShownPosition } from "./useShownPosition";

interface OpenedMoves {
    sfen: string;
    /** 表の「ほか n」を押した。棋譜から開いたときは、上から見せる。 */
    reveals: boolean;
}

/** 検討の間の行の順。読みが進んでも、足した手で定跡の順位が替わっても、行を動かさない。 */
export interface HeldOrder {
    sfen: string;
    /** 定跡の手。空なら、定跡に無い局面。 */
    book: readonly string[];
    /** 初めに見せる、定跡の手。 */
    brief: readonly string[];
    /** 検討で見つけた手。定跡の手の下に、見つけた順に続ける。 */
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

/** `held` に、新しく見つけた手を足す。変わる所が無ければ、`held` をそのまま返す。 */
export function holdOrder(
    held: HeldOrder | null,
    { at, brief, reading, stopped }: OrderInput,
): HeldOrder {
    const base: HeldOrder =
        held?.sfen === at.sfen
            ? held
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
    if (sorts) {
        const sign = at.position.turn === "sente" ? 1 : -1;
        const worth = (usi: string) => {
            const move = placed.find((read) => read.usi === usi);
            return move ? sign * bookValueOf(move.score) : Number.NEGATIVE_INFINITY;
        };
        found.sort((a, b) => worth(b) - worth(a));
    }
    return { ...base, found, sorted: stopped && (sorts || base.sorted) };
}

/** スマホで送らずに見える所に置く、棋譜の手の行の位置。 */
const PLAYED_AT = 3;

/** 棋譜で指した手を、定跡に無くても必ず出す。行の少ない画面では、送らずに見える所まで上げる。 */
export function withPlayed(
    listed: readonly string[],
    played: string | null,
    raises: boolean,
): readonly string[] {
    if (played === null) return listed;
    const at = listed.indexOf(played);
    if (at !== -1 && (!raises || at <= PLAYED_AT)) return listed;
    const others = listed.filter((usi) => usi !== played);
    return raises
        ? [...others.slice(0, PLAYED_AT), played, ...others.slice(PLAYED_AT)]
        : [...others, played];
}

export interface MoveTable extends ShownPosition {
    /** 定跡の手と、棋譜で指した手の行。 */
    rows: readonly MoveRow[];
    /** 「ほか n」にまとめた手の数。 */
    hidden: number;
    /** 検討で見つけた手の行。 */
    found: readonly MoveRow[];
    /** 検討の値を並べている。 */
    reads: boolean;
    /** 並べている読み。まだ 1 つも読めていなければ null。 */
    reading: Reading | null;
    /** 丸を塗り、盤に太い矢印を引く手。 */
    best: string | null;
    /** 「ほか n」を押して出した、初めの行の位置。押していなければ null。 */
    revealed: number | null;
    /** 局面 `sfen` の手を全部出す。 */
    open: (sfen: string, reveals: boolean) => void;
}

/**
 * 次の手の欄に出す行と、最善の手。表・木・盤の矢印・数字のキーが同じものを使うので、1 つだけ置く。
 */
export function useMoveTable(
    analysis: AnalysisSwitch,
    readings: ReadonlyMap<string, Reading>,
): MoveTable {
    const { view, layout } = useBookViewer();
    const shown = useShownPosition();
    const { at, next, played } = shown;
    const [opened, setOpened] = useState<OpenedMoves | null>(null);
    const [held, setHeld] = useState<HeldOrder | null>(null);

    const found = view.panel === "analyze" ? readings.get(at.sfen) : undefined;
    const reading = found && found.placed.length > 0 ? found : null;
    const reads =
        view.panel === "analyze" && at.known !== null && (analysis.reading || reading !== null);

    const order = holdOrder(reads ? held : null, {
        at,
        brief: shortlist(at.moves, SHOWN_MOVES, [next, played]).map(({ usi }) => usi),
        reading,
        stopped: !analysis.reading && reading !== null && !reading.running,
    });
    const keeps = reads ? order : null;
    if (keeps !== held) setHeld(keeps);

    const full = opened?.sfen === at.sfen;
    const known = full ? order.book : order.brief;
    const listed = withPlayed(known, played, layout.kind === "phone");
    const rowOf = (usi: string): MoveRow => {
        const index = at.moves.findIndex((move) => move.usi === usi);
        return {
            usi,
            book: at.moves[index] ?? null,
            rank: index === -1 ? null : index + 1,
            read: reading?.placed.find((move) => move.usi === usi) ?? null,
        };
    };
    const first = at.moves.at(0);
    return {
        ...shown,
        rows: listed.map(rowOf),
        hidden: order.book.length - known.length,
        found: order.found.filter((usi) => !listed.includes(usi)).map(rowOf),
        reads,
        reading,
        best: (reading && bestOf(reading)) ?? (first?.value != null ? first.usi : null),
        revealed:
            full && opened.reveals
                ? order.book.findIndex((usi) => !order.brief.includes(usi))
                : null,
        open: (sfen, reveals) => setOpened({ sfen, reveals }),
    };
}
