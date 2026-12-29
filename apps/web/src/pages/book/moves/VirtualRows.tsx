import { cn } from "@shogi/design-system";
import {
    type KeyboardEvent,
    type ReactNode,
    useEffect,
    useEffectEvent,
    useLayoutEffect,
    useRef,
    useState,
} from "react";
import { rem, unitPx } from "../layout";

export interface VirtualRow {
    key: string;
    height: number;
    node: () => ReactNode;
}

interface VirtualRowsProps {
    rows: readonly VirtualRow[];
    /** 見える高さ。省くと、送れる欄にせずに全部の行を描き、外の欄に送らせる。 */
    height?: number;
    /** 並べている物。同じ間は、順の替わった行を動かして見せる。 */
    anchor: string;
    /** 並べている局面の手数。進めば右から、戻れば左から滑らせて、別の局面の行に替わったことを見せる。 */
    ply?: number;
    /** 上端に合わせる位置。`anchor` か `aim` が替わったときにだけ合わせる。 */
    top: number;
    aim?: string;
    /** 合わせるときに、ここが見えていれば送らない。押した行を、マウスの下から動かさないため。 */
    keeps?: { top: number; height: number };
    /** 高さが替わったときに、下端まで見えるように送る行。入りきらなければ、行の上端に合わせる。 */
    grown?: string | null;
    /** 端まで送ったとき、外のページを送らない。 */
    contain: boolean;
    className?: string;
    /** 見えている行。 */
    onVisible?: (keys: string[]) => void;
    /** 見えているかを `onWatch` で知らせる行。半分から先が見えなければ、見えていないとする。 */
    watch?: string | null;
    /** `below` は、外の欄に送らせていて、見えない行がまだ下にある。 */
    onWatch?: (seen: boolean, below: boolean) => void;
    /** 外の欄に送らせるとき、その欄の上端に貼り付いて行を隠している見出しの高さ。 */
    covered?: number;
    onKeyDown?(event: KeyboardEvent<HTMLElement>): void;
    /** 同じ `anchor` のまま、描いてある行 `keys` の順が替わった。 */
    onShift?: (keys: string[]) => void;
}

/** 行の位置が替わったとき、前の位置から動かして見せる時間。 */
export const SHIFT_MS = 300;
/** 別の局面の行に替わったとき、滑らせて見せる時間と長さ。 */
const STEP_MS = 200;
const STEP_SHIFT = 32;
/** これより短い間に続けて替わるのは、キーを押し続けて通り過ぎている所。 */
const PASSING_MS = 250;

/** 送った端で空白が見えないように、余分に描く高さ。 */
const OVERSCAN = 160;
/** 欄の中のどこまで送っても届かない長さ (px)。 */
const BEYOND = 1_000_000;
/** 描き直す間隔。1px ごとには描き直さない。 */
const STEP = 40;

const floorToStep = (y: number) => Math.floor(y / STEP) * STEP;
const stepOf = ({ scrollTop }: HTMLElement) => floorToStep(scrollTop / unitPx());

export const rowsHeight = (rows: readonly VirtualRow[]) =>
    rows.reduce((sum, { height }) => sum + height, 0);

/**
 * 下端まで送ったときの、見える所の上端。端に合わせると上の行が途中から見えるなら、下を空けて
 * 次の行の上端まで送れるようにする。
 */
function lastTop(rows: readonly VirtualRow[], height: number): number {
    const end = rowsHeight(rows) - height;
    let top = 0;
    for (const row of rows) {
        if (top >= end) break;
        top += row.height;
    }
    return top;
}

function topsOf(rows: readonly VirtualRow[]): ReadonlyMap<string, number> {
    let top = 0;
    return new Map(
        rows.map(({ key, height }) => {
            top += height;
            return [key, top - height];
        }),
    );
}

function rowsBetween(rows: readonly VirtualRow[], from: number, to: number) {
    let top = 0;
    let first = rows.length;
    let last = -1;
    let offset = 0;
    rows.forEach((row, i) => {
        const bottom = top + row.height;
        if (bottom > from && top < to) {
            if (i < first) {
                first = i;
                offset = top;
            }
            last = i;
        }
        top = bottom;
    });
    return { first, last, offset, total: top };
}

/** 送れる欄の下端に重ねて、行の切れ目がどこに来ても、下に続きがあると分かるようにする影。行の字は隠さない。 */
export const MoreBelow = () => (
    <span
        aria-hidden="true"
        data-more-below=""
        className="pointer-events-none absolute inset-x-0 bottom-0 h-2.5 bg-gradient-to-t from-wafuu-sumi/20"
    />
);

/** 高さの決まった行を、見える分だけ描く送れる欄。候補手は 1 局面に 400 件を超えることがある。 */
export function VirtualRows({
    rows,
    height: room,
    anchor,
    ply,
    top,
    aim = "",
    keeps,
    grown = null,
    contain,
    className,
    onVisible,
    watch = null,
    onWatch,
    covered = 0,
    onKeyDown,
    onShift,
}: VirtualRowsProps) {
    const scroller = useRef<HTMLDivElement>(null);
    const list = useRef<HTMLUListElement>(null);
    const scrolls = room !== undefined;
    const height = room ?? rowsHeight(rows);
    const [from, setFrom] = useState(() => floorToStep(top));

    const end = lastTop(rows, height);
    const [aligned, setAligned] = useState<{ anchor: string; aim: string } | null>(null);
    const align = useEffectEvent(() => {
        const element = scroller.current;
        if (!element) return;
        const seenFrom = element.scrollTop / unitPx();
        const stays =
            keeps &&
            aligned &&
            aligned.anchor !== anchor &&
            keeps.top >= seenFrom &&
            keeps.top + keeps.height <= seenFrom + height;
        if (!stays) element.scrollTop = Math.min(top, end) * unitPx();
        // 外の欄が送っているときは、その欄に送らせる。
        if (!scrolls && aligned?.anchor === anchor) {
            const at = [...topsOf(rows)].find(([, start]) => start === top)?.[0];
            const row = [...(list.current?.children ?? [])].at(
                rows.findIndex(({ key }) => key === at),
            );
            row?.scrollIntoView({ block: "nearest" });
        }
        setFrom(stepOf(element));
        setAligned({ anchor, aim });
    });
    useLayoutEffect(() => {
        if (aligned?.anchor !== anchor || aligned.aim !== aim) align();
    }, [aligned, anchor, aim]);

    // 外の欄に送らせる形と行き来すると、この欄の送った位置は、知らせの来ないまま替わる。
    useLayoutEffect(() => {
        if (scroller.current) setFrom(scrolls ? stepOf(scroller.current) : 0);
    }, [scrolls]);

    const grownHeight = rows.find(({ key }) => key === grown)?.height;
    const bringIn = useEffectEvent((key: string, tall: number) => {
        const element = scroller.current;
        const rowTop = topsOf(rows).get(key);
        if (!element || rowTop === undefined) return;
        const seenFrom = element.scrollTop / unitPx();
        const under = rowTop + tall - (seenFrom + height);
        if (under > 0) element.scrollTop = Math.min(seenFrom + under, rowTop) * unitPx();
        setFrom(stepOf(element));
    });
    useLayoutEffect(() => {
        if (grown !== null && grownHeight !== undefined) bringIn(grown, grownHeight);
    }, [grown, grownHeight]);

    const { first, last, offset, total } = rowsBetween(
        rows,
        from - OVERSCAN,
        from + height + STEP + OVERSCAN,
    );
    const drawn = rows.slice(first, last + 1);
    const seen = rowsBetween(rows, from, from + height + STEP);
    const visible = rows
        .slice(seen.first, seen.last + 1)
        .map(({ key }) => key)
        .join("\n");
    const report = useEffectEvent((keys: string) => onVisible?.(keys ? keys.split("\n") : []));
    useEffect(() => report(visible), [visible]);

    const watched = useRef<HTMLLIElement>(null);
    const isDrawn = drawn.some(({ key }) => key === watch);
    const tell = useEffectEvent((seen: boolean, below = false) => onWatch?.(seen, below));
    useEffect(() => {
        if (watch === null) return tell(true);
        const row = watched.current;
        if (!isDrawn || !row) return tell(false);
        const at = { seen: true, below: false };
        function observe(name: keyof typeof at, when: boolean, frame?: IntersectionObserverInit) {
            const observer = new IntersectionObserver(
                (entries) => {
                    // すぐ行って戻ると、出たのと入ったのが一度に届く。
                    const { intersectionRatio } = entries[entries.length - 1];
                    at[name] = intersectionRatio >= 0.5 === when;
                    tell(at.seen, at.below);
                },
                { threshold: 0.5, ...frame },
            );
            observer.observe(row as HTMLLIElement);
            return () => observer.disconnect();
        }
        if (covered === 0) return observe("seen", true);
        const root = scroller.current?.closest("[data-kifu-scroll]");
        const within = (above: number) => ({ root, rootMargin: `${above}px 0px 0px` });
        const stops = [
            observe("seen", true, within(-Math.round(covered * unitPx()))),
            // 見えないまま一気に通り過ぎても気づけるように、上へ広げた所からも外れているかで、下に隠れたと見る。
            observe("below", false, within(BEYOND)),
        ];
        return () => {
            for (const stop of stops) stop();
        };
    }, [watch, isDrawn, covered]);

    const placed = useRef<{
        anchor: string;
        keys: readonly string[];
        tops: ReadonlyMap<string, number>;
        ply: number | undefined;
        /** `ply` が替わった時刻。 */
        time: number;
    }>(null);
    const reducesMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    function step(by: number) {
        if (reducesMotion()) return;
        const from = `translateX(${rem(Math.sign(by) * STEP_SHIFT)})`;
        list.current?.animate?.(
            [
                { transform: from, opacity: 0 },
                { transform: "none", opacity: 1 },
            ],
            { duration: STEP_MS, easing: "ease-out" },
        );
    }
    const place = useEffectEvent(() => {
        const before = placed.current;
        const tops = topsOf(rows);
        const keys = rows.map(({ key }) => key);
        const by = (ply ?? 0) - (before?.ply ?? ply ?? 0);
        const now = performance.now();
        placed.current = { anchor, keys, tops, ply, time: by === 0 && before ? before.time : now };
        if (before && by !== 0 && now - before.time > PASSING_MS) step(by);
        if (before?.anchor !== anchor) return;
        const shifts = drawn.map(({ key }) => {
            const top = tops.get(key) ?? 0;
            return (before.tops.get(key) ?? top) - top;
        });
        if (shifts.every((shift) => shift === 0)) return;
        const moved = drawn.filter(
            ({ key }) =>
                before.keys.includes(key) && before.keys.indexOf(key) !== keys.indexOf(key),
        );
        if (moved.length > 0) onShift?.(moved.map(({ key }) => key));
        if (reducesMotion()) return;
        shifts.forEach((shift, i) => {
            if (shift === 0) return;
            list.current?.children[i]?.animate?.(
                [{ transform: `translateY(${rem(shift)})` }, { transform: "none" }],
                { duration: SHIFT_MS, easing: "ease-in-out" },
            );
        });
    });
    const order = rows.map(({ key, height }) => `${key} ${height}`).join("\n");
    useLayoutEffect(() => place(), [order, anchor]);

    // フォーカスのある行が、送って描かれなくなったら、次の Tab がこの欄から続くように欄で受ける。
    const focused = useRef<string | null>(null);
    useLayoutEffect(() => {
        if (document.activeElement !== document.body) return;
        if (rows.some(({ key }) => key === focused.current)) {
            scroller.current?.focus({ preventScroll: true });
        }
        focused.current = null;
    });

    /** 下に隠れている高さ。`from` は刻んであるので、下端の手前でも、その分だけ多く出る。 */
    const under = total - height - from;
    const rowList = (
        <div
            ref={scroller}
            tabIndex={-1}
            data-kifu-scroll={scrolls ? "" : undefined}
            className={cn(
                scrolls && "overflow-y-auto overflow-x-hidden [overflow-anchor:none]",
                // 送る物が無い欄でも、指とホイールの動きをここで止めて、外の欄へ渡さない。
                scrolls && contain && "overscroll-y-contain",
                className,
            )}
            style={{ height: rem(height) }}
            onScroll={(event) => setFrom(stepOf(event.currentTarget))}
        >
            <ul
                ref={list}
                style={{
                    height: rem(Math.max(total, end > 0 ? end + height : 0)),
                    paddingTop: rem(offset),
                }}
                onKeyDown={onKeyDown}
                onBlur={() => {
                    focused.current = null;
                }}
            >
                {drawn.map((row) => (
                    <li
                        key={row.key}
                        ref={row.key === watch ? watched : undefined}
                        style={{ height: rem(row.height), scrollMarginTop: rem(covered) }}
                        onFocus={() => {
                            focused.current = row.key;
                        }}
                    >
                        {row.node()}
                    </li>
                ))}
            </ul>
        </div>
    );
    return (
        <div className="relative">
            {rowList}
            {scrolls && under > (from === 0 ? 1 : STEP) && <MoreBelow />}
        </div>
    );
}
