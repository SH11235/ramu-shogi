import { cn } from "@shogi/design-system";
import type { ReactElement, RefObject } from "react";
import { useLayoutEffect, useRef, useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "../popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "../tooltip";

const bubbleClass = "w-fit max-w-[min(20rem,calc(100vw-1.5rem))] px-3 py-2 text-sm leading-snug";

export function StudyModeReason({
    label,
    reason,
    className,
    compact,
    restoreTo,
}: {
    label: string;
    reason: string;
    className: string;
    compact: boolean;
    /** 説明が要らなくなってボタンが消えたときに、フォーカスを移す先。 */
    restoreTo: RefObject<HTMLButtonElement | HTMLInputElement | null>;
}): ReactElement {
    const [popoverOpen, setPopoverOpen] = useState(false);
    const [tooltipOpen, setTooltipOpen] = useState(false);
    const triggerRef = useRef<HTMLButtonElement>(null);
    const align = compact ? "end" : "start";

    useLayoutEffect(() => {
        const trigger = triggerRef.current;
        return () => {
            const doc = trigger?.ownerDocument;
            if (!doc || doc.activeElement !== trigger) return;
            // 説明ボタンが消えたときは、使えるようになった操作にフォーカスを戻す。
            queueMicrotask(() => {
                const next = restoreTo.current;
                if (doc.activeElement === doc.body && next?.isConnected && !next.disabled) {
                    next.focus({ preventScroll: true });
                }
            });
        };
    }, [restoreTo]);

    return (
        <Popover
            open={popoverOpen}
            onOpenChange={(open) => {
                setPopoverOpen(open);
                setTooltipOpen(false);
            }}
        >
            <TooltipProvider delayDuration={260} skipDelayDuration={0}>
                <Tooltip open={tooltipOpen && !popoverOpen} onOpenChange={setTooltipOpen}>
                    <TooltipTrigger asChild>
                        <PopoverTrigger asChild>
                            <button
                                type="button"
                                ref={triggerRef}
                                aria-label={label}
                                data-study-mode-reason=""
                                className={cn(
                                    "absolute inset-y-0 z-10 cursor-help rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                                    className,
                                )}
                            >
                                <svg
                                    aria-hidden="true"
                                    viewBox="0 0 16 16"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="1.4"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    className="pointer-events-none absolute end-1 top-0.5 size-3 text-wafuu-sumi-light"
                                >
                                    <rect x="3" y="7" width="10" height="7" rx="1.5" />
                                    <path d="M5 7V5a3 3 0 0 1 6 0v2m-3 3v1" />
                                </svg>
                            </button>
                        </PopoverTrigger>
                    </TooltipTrigger>
                    <TooltipContent
                        data-study-mode-explanation="hover"
                        side="top"
                        align={align}
                        collisionPadding={8}
                        className={bubbleClass}
                    >
                        {reason}
                    </TooltipContent>
                </Tooltip>
            </TooltipProvider>
            <PopoverContent
                data-study-mode-explanation="tap"
                side="top"
                align={align}
                collisionPadding={8}
                aria-label={label}
                onOpenAutoFocus={(event) => event.preventDefault()}
                className={bubbleClass}
            >
                {reason}
            </PopoverContent>
        </Popover>
    );
}
