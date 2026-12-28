import { useEffect, useEffectEvent, useState } from "react";
import type { MoveRow } from "../analyze/adding";
import { type Reading, type ReadMove, rankMoves } from "../analyze/reading";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import type { ShownRule } from "../layout";
import { useBookViewer } from "../viewer/context";
import { moveKey } from "../viewer/values";
import { rankOf } from "./rankOf";
import { shortlist } from "./shortlist";
import { type Landings, useLandings } from "./useLandings";
import { type ShownPosition, useShownPosition } from "./useShownPosition";

/**
 * 行の順。検討の間は、読みが進んでも、足した手で定跡の順位が替わっても、出ている行を動かさない。定跡に無い局面で
 * 初めて読めたときだけ、読みの良い順にする。
 */
export interface HeldOrder {
    /** 定跡の手を 1 位から。空なら、定跡に無い局面。 */
    book: readonly string[];
    /** 初めに見せた手。 */
    brief: readonly string[];
    /** 出している手。上から。 */
    rows: readonly string[];
    /** `rows` のうち、「ほか n」を開いて出した手。 */
    rest: readonly string[];
    /** 初めて読めた手を並べ終えた。 */
    ranked: boolean;
    /** 止めた後、定跡にある局面なら定跡の値の順、無い局面なら読みの良い順に並べた。 */
    sorted: boolean;
}

interface OrderInput {
    at: ShownPosition["at"];
    /** 初めに見せる手。定跡の手か、候補手の無い局面では、指すと定跡の局面に戻る手。 */
    brief: readonly string[];
    /** いまの手順で選んでいる手。 */
    next?: string | null;
    reading: Reading | null;
    stopped: boolean;
    /** 「ほか n」を開いている。 */
    full?: boolean;
    /** 新しい行を足すのを待つ。 */
    still?: boolean;
}

/** 載せたままのマウスの下で、止めておいた値を新しくする間隔。深い値になるのを待っていることもある。 */
const STILL_INTERVAL = 3000;

/** マウスを載せているボタンの行と、止めている値。 */
interface Still {
    sfen: string;
    usi: string | null;
    read: ReadMove | null;
}

const without = (rows: readonly string[], left: readonly string[]) =>
    left.length === 0 ? rows : rows.filter((usi) => !left.includes(usi));

/** 載せている間は替えない値を、読みに戻す。値と、最善の印と、最善へ送るボタンを、同じ値で決めるため。 */
function withStill(reading: Reading, still: Still | null): Reading {
    const kept = still?.sfen === reading.sfen ? still.read : null;
    if (!kept) return reading;
    const placed = reading.placed.map((move) => (move.usi === kept.usi ? kept : move));
    return { ...reading, placed };
}

/** 「ほか n」を開閉する。開いて出す手は、定跡の順に並んでいる間はその順の所に、検討の間は下に出す。 */
function unfolded(held: HeldOrder, full: boolean): HeldOrder {
    const { book, rows, rest, sorted } = held;
    if (!full) return rest.length === 0 ? held : { ...held, rows: without(rows, rest), rest: [] };
    const hidden = rest.length === 0 ? without(book, rows) : [];
    if (hidden.length === 0) return held;
    const listed = sorted ? [...book, ...without(rows, book)] : [...rows, ...hidden];
    return { ...held, rows: listed, rest: hidden };
}

/** 読んだ手を良い順に、まだ読んでいない手をその下に並べる。 */
function byReading(rows: readonly string[], reading: Reading): string[] {
    const ranked = rankMoves(reading).filter((usi) => rows.includes(usi));
    return [...ranked, ...without(rows, ranked)];
}

/** `held` に、新しく見つけた手を下へ足す。変わる所が無ければ、`held` をそのまま返す。 */
export function holdOrder(
    held: HeldOrder | undefined,
    { at, brief, next = null, reading, stopped, full = false, still = false }: OrderInput,
): HeldOrder {
    const now = at.moves.map(({ usi }) => usi);
    const base = held ?? {
        ...{ book: now, brief, rows: brief, rest: [] },
        ...{ ranked: now.length > 0, sorted: reading === null },
    };
    // 足した手を全部取り消して、定跡に無い局面へ戻ったら、並べ方も定跡に無い局面のものに戻す。
    const emptied = base.book.length > 0 && now.length === 0;
    const open = unfolded(emptied ? { ...base, book: [], brief: [], sorted: false } : base, full);

    const sorts = stopped && reading !== null && !open.sorted;
    const ranks = reading !== null && !open.ranked && !still;
    const added = now.filter((usi) => !open.book.includes(usi) || usi === next);
    const placed = reading?.placed.map(({ usi }) => usi) ?? [];
    // 定跡に戻る手は、検討を始めた後に見つかることがある。
    const returning = now.length === 0 ? brief : [];
    const fresh = without([...new Set([...returning, ...placed, ...added])], open.rows);
    const grows = fresh.length > 0 && (sorts || !still);
    const sorted = stopped ? open.sorted || sorts : reading === null && open.sorted;
    if (!grows && !sorts && !ranks && sorted === open.sorted) return open;

    const rows = grows ? [...open.rows, ...fresh] : open.rows;
    if (ranks) return { ...open, rows: byReading(rows, reading), ranked: true, sorted };
    if (!sorts) return { ...open, rows, sorted };
    return {
        ...open,
        book: now,
        rows: [
            ...now.filter((usi) => rows.includes(usi)),
            ...byReading(without(rows, now), reading),
        ],
        rest: without(open.rest, placed),
        sorted,
    };
}

/** 棋譜の手 `leading` を先頭に出す。定跡の順に並べるときは null。 */
export const listRows = ({ rows }: Pick<HeldOrder, "rows">, leading: string | null) =>
    leading === null ? rows : [leading, ...without(rows, [leading])];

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
    /** 候補手に無い手が、指すと着く定跡の局面。 */
    landings: Landings;
    /** 検討の値を並べている。 */
    reads: boolean;
    /** 並べている読み。まだ 1 つも読めていなければ null。 */
    reading: Reading | null;
    /** 上位に入らなくても、検討で値を出す手。 */
    wants: readonly string[];
    /** 盤に塗った矢印を引く手。検討の間は、今の読みの最善。 */
    best: string | null;
    /** 「ほか n」の手も出す。 */
    open: () => void;
    /** 「ほか n」に畳む。 */
    fold: () => void;
    /**
     * 行 `usi` のボタンか、行の外のボタンにマウスを載せている間は、新しい行を足さず、その行の読んだ値も
     * `STILL_INTERVAL` の間は替えない。見て決めた値と、押したときに入る値を同じにする。
     */
    keepStill: (usi: string | null) => void;
    /** マウスが離れた。 */
    release: () => void;
    /** 続きの全部を開いている手。 */
    unfolded: readonly string[];
    /** 続きを開くか、畳む。離れて戻っても、開いたままにする。 */
    toggle: (usi: string) => void;
}

/**
 * 次の手の欄に出す行と、最善の手。表・ツリー・盤の矢印・数字のキーが同じものを使うので、1 つだけ置く。
 * `scene` は、開いたものと、表かツリーか。替わったら、開いてある続きを畳む。
 */
export function useMoveTable(
    analysis: AnalysisSwitch,
    readings: ReadonlyMap<string, Reading>,
    rule: ShownRule,
    scene = "",
): MoveTable {
    const { view, current } = useBookViewer();
    const shown = useShownPosition();
    const { at, next, played } = shown;
    const inBook = (usi: string) => at.moves.some((move) => move.usi === usi);
    /** 「ほか n」を開いた局面。離れて戻っても、開いたままにする。 */
    const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
    /** 局面ごとの順。離れて戻っても、足した手の行を動かさない。 */
    const [held, setHeld] = useState<ReadonlyMap<string, HeldOrder>>(new Map());
    const [still, setStill] = useState<Still | null>(null);
    const [{ unfolded, from }, setUnfolded] = useState({
        unfolded: new Set() as ReadonlySet<string>,
        from: scene,
    });
    if (from !== scene) setUnfolded({ unfolded: new Set(), from: scene });

    // 検討の上に足した手の欄を重ねている間も、盤の矢印は読みの最善のままにする。
    const found = analysis.open ? readings.get(at.sfen) : undefined;
    const reading = found && found.placed.length > 0 ? withStill(found, still) : null;
    const readNow = (usi: string | null) => found?.placed.find((move) => move.usi === usi) ?? null;
    const renew = useEffectEvent(() =>
        setStill((now) => now && { ...now, read: now.sfen === at.sfen ? readNow(now.usi) : null }),
    );
    const stillKey = still && moveKey(still.sfen, still.usi ?? "");
    useEffect(() => {
        if (stillKey === null) return;
        const timer = setInterval(() => renew(), STILL_INTERVAL);
        return () => clearInterval(timer);
    }, [stillKey]);
    const reads =
        view.panel === "analyze" && at.known !== null && (analysis.reading || reading !== null);

    const seen = [
        ...(held.get(at.sfen)?.rows ?? []),
        ...(reading?.placed ?? []).map(({ usi }) => usi),
        ...(played ? [played] : []),
    ];
    const landings = useLandings(
        at,
        [...new Set(seen)].filter((usi) => !inBook(usi)),
    );

    const full = opened.has(at.sfen);
    const order = holdOrder(reads ? held.get(at.sfen) : undefined, {
        at,
        brief:
            landings.returning ?? shortlist(at.moves, rule, [next, played]).map(({ usi }) => usi),
        next,
        reading,
        stopped: !analysis.reading && reading !== null && !reading.running,
        full,
        still: still !== null,
    });
    if (reads && held.get(at.sfen) !== order) setHeld(new Map(held).set(at.sfen, order));
    // 足した手の一覧を開いて閉じただけなら、同じ順に戻す。
    if (!analysis.open && held.size > 0) setHeld(new Map());
    // 「読みを隠す」を押すと、マウスの下のボタンごと欄が替わり、離れたことが届かない。
    if (view.panel !== "analyze" && still) setStill(null);

    const { book, brief, rows, rest } = order;
    // 検討の間は、足しても先頭のままにする。順位の所へ移ると、足した手も値も見えなくなる。
    const added = at.moves.some(({ usi, origin }) => usi === played && origin === "added");
    const leaves = played !== null && !inBook(played);
    const listed = listRows(order, leaves || (reads && added) ? played : null);
    const rowOf = (usi: string): MoveRow => {
        const index = book.indexOf(usi);
        return {
            usi,
            book: at.moves.find((move) => move.usi === usi) ?? null,
            // 取り消した手は、行だけを残す。
            rank: index === -1 ? null : rankOf(at.moves, usi),
            read: reading?.placed.find((move) => move.usi === usi) ?? null,
        };
    };
    const first = at.moves.at(0);
    const chosen = without(rows, rest);
    const wants = [
        ...(played === null ? [] : [played]),
        ...chosen.filter((usi) => book.includes(usi) || landings.of(usi) !== null),
    ];
    return {
        ...shown,
        rows: listed.map(rowOf),
        found: without(chosen, brief),
        hidden: without(book, rows).length,
        full: rest.length > 0,
        leaves,
        landings,
        reads,
        reading,
        wants: at.sfen === current.sfen ? [...new Set(wants)] : [],
        best: (reading && rankMoves(reading)[0]) ?? (first?.value != null ? first.usi : null),
        open: () => setOpened(new Set(opened).add(at.sfen)),
        fold: () => setOpened(new Set([...opened].filter((sfen) => sfen !== at.sfen))),
        keepStill(usi) {
            if (still?.sfen === at.sfen && still.usi === usi) return;
            setStill({ sfen: at.sfen, usi, read: readNow(usi) });
        },
        release: () => setStill(null),
        unfolded: listed.filter((usi) => unfolded.has(moveKey(at.sfen, usi))),
        toggle(usi) {
            const key = moveKey(at.sfen, usi);
            const next = new Set(unfolded);
            if (!next.delete(key)) next.add(key);
            setUnfolded({ unfolded: next, from: scene });
        },
    };
}
