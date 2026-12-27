import { cn } from "@shogi/design-system";
import type { ReactNode } from "react";

interface ExportFrameProps {
    text: ReactNode;
    /** できなかった理由。 */
    alert?: boolean;
    /** 文の下の操作。段が替わっても、同じ高さの同じ所に出す。 */
    children?: ReactNode;
}

/** 1 行の文と、その下の操作。 */
export function ExportFrame({ text, alert = false, children }: ExportFrameProps) {
    return (
        <div className="flex flex-col gap-2">
            <p
                role={alert ? "alert" : undefined}
                className={cn(
                    "flex min-h-6 flex-wrap items-center gap-x-3 wrap-anywhere [word-break:auto-phrase]",
                    alert ? "text-destructive" : "text-wafuu-sumi-light",
                )}
            >
                {text}
            </p>
            <div className="flex min-h-10 flex-wrap items-center gap-2 empty:hidden">
                {children}
            </div>
        </div>
    );
}
