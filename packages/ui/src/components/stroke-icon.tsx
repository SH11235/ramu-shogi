import { cn } from "@shogi/design-system";
import type { ReactElement, ReactNode } from "react";

export interface IconProps {
    className?: string;
}

export function StrokeIcon({
    className,
    children,
    filled = false,
}: IconProps & { children: ReactNode; filled?: boolean }): ReactElement {
    return (
        <svg
            className={cn("h-4 w-4 shrink-0", className)}
            viewBox="0 0 24 24"
            fill={filled ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            {children}
        </svg>
    );
}
