import { cn } from "@shogi/design-system";
import type { ReactElement, ReactNode } from "react";

function LineIcon({ className, children }: { className?: string; children: ReactNode }) {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            className={cn("h-4 w-4 shrink-0", className)}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            {children}
        </svg>
    );
}

/** 盤の向きを入れ替える。対局画面の反転ボタンと同じ上下の矢印。 */
export function FlipBoardIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <path d="M7 4v16" />
            <path d="m3 8 4-4 4 4" />
            <path d="M17 20V4" />
            <path d="m21 16-4 4-4-4" />
        </LineIcon>
    );
}

export function CopyIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <rect x="8" y="8" width="12" height="12" rx="2" />
            <path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" />
        </LineIcon>
    );
}

export function CheckIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <path d="m5 12 5 5 9-10" />
        </LineIcon>
    );
}

export function EvalChartIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <path d="M4 4v16h16" />
            <path d="m7 15 4-5 3 3 5-6" />
        </LineIcon>
    );
}

/** 表示言語。ヘッダーの言語の切り替えに使う。 */
export function GlobeIcon({ className }: { className?: string }): ReactElement {
    return (
        <LineIcon className={className}>
            <circle cx="12" cy="12" r="9" />
            <path d="M3 12h18" />
            <path d="M12 3a14 14 0 0 1 0 18" />
            <path d="M12 3a14 14 0 0 0 0 18" />
        </LineIcon>
    );
}
