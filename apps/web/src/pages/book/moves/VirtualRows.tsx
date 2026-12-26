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
    /** 送っても、見える所の端に残す。 */
    stays?: boolean;
    node: () => ReactNode;
}

interface VirtualRowsProps {
    rows: readonly VirtualRow[];
    /** 見える高さ。 */
    height: number;
    /** 上端に合わせる位置。`anchor` か位置が替わったときに合わせ直す。 */
    top: number;
    anchor: string;
    /** 利用者が送っている間は、送り終えるまで合わせ直すのを待つ。1 手を超えて移ったときは待たない。 */
    yields?: boolean;
    /** 最後の行の手前でも上端に合わせられるように、下を空ける。 */
    fills?: boolean;
    snap?: boolean;
    /** 端まで送ったとき、外のページを送らない。 */
    contain: boolean;
    className?: string;
    /** 見えている行。 */
    onVisible?: (keys: string[]) => void;
    onKeyDown?(event: KeyboardEvent<HTMLElement>): void;
}

/** 送った端で空白が見えないように、余分に描く高さ。 */
const OVERSCAN = 160;
/** 描き直す間隔。1px ごとには描き直さない。 */
const STEP = 40;
/** 利用者が送り終えたとみなすまで。 */
const USER_SCROLL_MS = 3000;
/** 1 手送ったときに、合わせる位置が動く幅の上限。間に見出しの行が入っても収まる。 */
const ONE_MOVE = 80;

const floorToStep = (y: number) => Math.floor(y / STEP) * STEP;
const stepOf = ({ scrollTop }: HTMLElement) => floorToStep(scrollTop / unitPx());

export const rowsHeight = (rows: readonly VirtualRow[]) =>
    rows.reduce((sum, { height }) => sum + height, 0);

/** 高さ `y` にかかる行の上端。行の途中から見せないために使う。 */
export function rowTopAt(rows: readonly VirtualRow[], y: number): number {
    let top = 0;
    for (const { height } of rows) {
        if (top + height > y) break;
        top += height;
    }
    return top;
}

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

function rowsBetween(
    rows: readonly VirtualRow[],
    from: number,
    to: number,
    includes = (_row: VirtualRow) => false,
) {
    let top = 0;
    let first = rows.length;
    let last = -1;
    let offset = 0;
    rows.forEach((row, i) => {
        const bottom = top + row.height;
        if ((bottom > from && top < to) || includes(row)) {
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

/** 高さの決まった行を、見える分だけ描く送れる欄。候補手は 1 局面に 400 件を超えることがある。 */
export function VirtualRows({
    rows,
    height,
    top,
    anchor,
    yields = false,
    fills = false,
    snap = false,
    contain,
    className,
    onVisible,
    onKeyDown,
}: VirtualRowsProps) {
    const scroller = useRef<HTMLDivElement>(null);
    const userScrolledAt = useRef(0);
    const [from, setFrom] = useState(() => floorToStep(top));

    const [aligned, setAligned] = useState({ key: "", top: 0 });
    // 行が足りずに合わせきれなかったときは、後から行が増えたところで合わせ直す。
    const end = lastTop(rows, height);
    const reach = fills ? top : Math.min(top, end);
    const alignment = `${anchor} ${reach} ${height}`;
    /** 合わせる。待つなら、残りの時間を返す。 */
    const align = useEffectEvent((): number => {
        const element = scroller.current;
        const near = yields && Math.abs(reach - aligned.top) <= ONE_MOVE;
        const rest = near ? userScrolledAt.current + USER_SCROLL_MS - Date.now() : 0;
        if (!element || rest > 0) return rest;
        element.scrollTop = reach * unitPx();
        setFrom(stepOf(element));
        setAligned({ key: alignment, top: reach });
        return 0;
    });
    useLayoutEffect(() => {
        if (aligned.key === alignment) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const attempt = () => {
            const rest = align();
            if (rest > 0) timer = setTimeout(attempt, rest);
        };
        attempt();
        return () => clearTimeout(timer);
    }, [aligned.key, alignment]);

    const { first, last, offset, total } = rowsBetween(
        rows,
        from - OVERSCAN,
        from + height + STEP + OVERSCAN,
        ({ stays = false }) => stays,
    );
    const seen = rowsBetween(rows, from, from + height + STEP);
    const visible = rows
        .slice(seen.first, seen.last + 1)
        .map(({ key }) => key)
        .join("\n");
    const report = useEffectEvent((keys: string) => onVisible?.(keys ? keys.split("\n") : []));
    useEffect(() => report(visible), [visible]);

    // フォーカスのある行が、送って描かれなくなったら、次の Tab がこの欄から続くように欄で受ける。
    const focused = useRef<string | null>(null);
    useLayoutEffect(() => {
        if (document.activeElement !== document.body) return;
        if (rows.some(({ key }) => key === focused.current)) {
            scroller.current?.focus({ preventScroll: true });
        }
        focused.current = null;
    });

    const markUserScroll = () => {
        userScrolledAt.current = Date.now();
    };

    return (
        <div
            ref={scroller}
            tabIndex={-1}
            data-kifu-scroll=""
            className={cn(
                "overflow-y-auto overflow-x-hidden [overflow-anchor:none]",
                contain && "overscroll-y-contain",
                snap && "snap-y snap-proximity",
                className,
            )}
            style={{ height: rem(height) }}
            onScroll={(event) => setFrom(stepOf(event.currentTarget))}
            onWheel={markUserScroll}
            onTouchMove={markUserScroll}
            onTouchEnd={markUserScroll}
            onPointerDown={(event) => {
                // スクロールバーをつかんだとき。
                if (event.target === event.currentTarget) markUserScroll();
            }}
        >
            <ul
                style={{
                    height: rem(Math.max(total, fills ? top + height : end > 0 ? end + height : 0)),
                    paddingTop: rem(offset),
                }}
                onKeyDown={onKeyDown}
                onBlur={() => {
                    focused.current = null;
                }}
            >
                {rows.slice(first, last + 1).map((row) => (
                    <li
                        key={row.key}
                        className={cn(
                            snap && "snap-start",
                            row.stays && "sticky top-0 bottom-0 z-1",
                        )}
                        style={{ height: rem(row.height) }}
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
}
