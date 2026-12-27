import { cn } from "@shogi/design-system";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";

interface BookScoreProps {
    value: number;
    /** 塗った札の中で、周りの字の色のまま書く。 */
    plain?: boolean;
    /** まだ通っていない手の値。通った手の値より弱く書く。 */
    faint?: boolean;
}

export function BookScore({ value, plain = false, faint = false }: BookScoreProps) {
    return (
        <span
            className={cn(
                "font-mono",
                !faint && "font-bold",
                Math.abs(value) >= 10000 && "text-xs",
                !plain &&
                    (faint || value === 0
                        ? "text-wafuu-sumi-light"
                        : value > 0
                          ? "text-wafuu-shu"
                          : "text-wafuu-ai"),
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

interface FitTextProps {
    children: ReactNode;
    short?: ReactNode;
    align?: "center" | "start";
}

export function FitText({ children, short, align = "center" }: FitTextProps) {
    const box = useRef<HTMLSpanElement>(null);
    const full = useRef<HTMLSpanElement>(null);
    const compact = useRef<HTMLSpanElement>(null);
    const [fit, setFit] = useState({ short: false, scale: 1 });
    useLayoutEffect(() => {
        const outer = box.current,
            normal = full.current,
            reduced = compact.current;
        if (!outer || !normal) return;
        function measure() {
            if (!outer || !normal || !outer.clientWidth) return;
            const useShort = !!reduced && normal.offsetWidth > outer.clientWidth;
            const width = useShort ? reduced.offsetWidth : normal.offsetWidth;
            setFit({ short: useShort, scale: Math.min(1, outer.clientWidth / width) });
        }
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(outer);
        observer.observe(normal);
        if (reduced) observer.observe(reduced);
        return () => observer.disconnect();
    }, []);
    return (
        <span
            ref={box}
            className={cn(
                "grid min-w-0 w-full grid-cols-1 overflow-hidden whitespace-nowrap",
                align === "center" ? "justify-items-center" : "justify-items-start",
            )}
        >
            <span
                ref={full}
                className={cn(
                    "col-start-1 row-start-1 w-max",
                    align === "start" && "origin-left",
                    fit.short && "invisible",
                )}
                style={{ transform: `scaleX(${fit.scale})` }}
            >
                {children}
            </span>
            {short != null && (
                <span
                    ref={compact}
                    className={cn("col-start-1 row-start-1 w-max", !fit.short && "invisible")}
                    style={{ transform: `scaleX(${fit.scale})` }}
                >
                    {short}
                </span>
            )}
        </span>
    );
}
