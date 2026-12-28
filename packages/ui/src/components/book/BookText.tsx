import { cn } from "@shogi/design-system";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

interface BookScoreProps {
    value: number;
    /** 太くしない。色は、いつも値の向きだけを表す。 */
    faint?: boolean;
}

export function BookScore({ value, faint = false }: BookScoreProps) {
    return (
        <span
            className={cn(
                "font-mono",
                !faint && "font-bold",
                Math.abs(value) >= 10000 && "text-xs",
                value === 0
                    ? "text-wafuu-sumi-light"
                    : value > 0
                      ? "text-wafuu-shu"
                      : "text-wafuu-ai",
            )}
        >
            {value > 0 ? "+" : ""}
            {value}
        </span>
    );
}

/** 値の無い所。0 と見分けられるように、数でなく線にする。`label` は読み上げる言葉。 */
export function BookNoValue({ label }: { label: string }) {
    return (
        <span className="text-wafuu-sumi-light">
            <span aria-hidden="true">—</span>
            <span className="sr-only">{label}</span>
        </span>
    );
}

interface EitherTextProps {
    children: ReactNode;
    /** `children` が 1 行に入らないときに、代わりに出すもの。 */
    short: ReactNode;
}

/** 1 行に入る方を出す。字を横に縮めると、隣の行と書体が違って見える。 */
export function EitherText({ children, short }: EitherTextProps) {
    const box = useRef<HTMLSpanElement>(null);
    const full = useRef<HTMLSpanElement>(null);
    const [shortens, setShortens] = useState(false);
    useLayoutEffect(() => {
        const outer = box.current;
        const text = full.current;
        if (!outer || !text) return;
        const measure = () =>
            setShortens(outer.clientWidth > 0 && text.offsetWidth > outer.clientWidth);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(outer);
        observer.observe(text);
        return () => observer.disconnect();
    }, []);
    return (
        <span ref={box} className="relative block min-w-0 overflow-hidden whitespace-nowrap">
            {/* 隠した方が、親の幅を広げないようにする。 */}
            <span ref={full} className={cn("block w-max", shortens && "invisible absolute")}>
                {children}
            </span>
            {shortens && <span className="block truncate">{short}</span>}
        </span>
    );
}
