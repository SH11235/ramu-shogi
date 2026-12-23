import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import type { ReactElement } from "react";

const SIZE_CLASS = {
    md: { button: "h-8 w-8", icon: "h-[18px] w-[18px]" },
    lg: { button: "h-9 w-9", icon: "h-[22px] w-[22px]" },
} as const;

/** 盤の向きを入れ替えるボタン。 */
export function FlipBoardButton({
    flipped,
    onFlippedChange,
    size = "md",
    "data-usage-action": usageAction,
}: {
    flipped: boolean;
    onFlippedChange: (flipped: boolean) => void;
    size?: keyof typeof SIZE_CLASS;
    /** 押した回数を数えるときの項目名。省くと数えない */
    "data-usage-action"?: string;
}): ReactElement {
    return (
        <button
            data-usage-action={usageAction}
            type="button"
            onClick={() => onFlippedChange(!flipped)}
            aria-pressed={flipped}
            aria-label={t("match.playControls.flipBoardButton")}
            title={t("match.playControls.flipBoardButton")}
            className={cn(
                "flex shrink-0 items-center justify-center rounded-md border border-border text-wafuu-sumi transition-colors hover:bg-wafuu-washi-warm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                SIZE_CLASS[size].button,
                flipped ? "bg-wafuu-kin/20" : "bg-card",
            )}
        >
            <svg
                xmlns="http://www.w3.org/2000/svg"
                className={SIZE_CLASS[size].icon}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
            >
                <path d="M7 4v16" />
                <path d="m3 8 4-4 4 4" />
                <path d="M17 20V4" />
                <path d="m21 16-4 4-4-4" />
            </svg>
        </button>
    );
}
