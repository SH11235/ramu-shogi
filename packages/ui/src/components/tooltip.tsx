import * as TooltipPrimitive from "@radix-ui/react-tooltip";
import { cn } from "@shogi/design-system";
import type { ComponentPropsWithoutRef, ComponentRef, ReactElement } from "react";
import { forwardRef } from "react";

export const TooltipProvider = TooltipPrimitive.Provider;
export const Tooltip = TooltipPrimitive.Root;

/**
 * ツールチップを出す側の要素。キーボードで移ったときと、マウスを重ねたときに出す。
 *
 * ダイアログやシートを閉じると、開いたボタンへフォーカスが戻る。このフォーカスで出すと、指の端末では
 * 消すきっかけが無いまま近くのボタンを覆う。
 */
export const TooltipTrigger = forwardRef<
    ComponentRef<typeof TooltipPrimitive.Trigger>,
    ComponentPropsWithoutRef<typeof TooltipPrimitive.Trigger>
>(function TooltipTrigger({ onFocus, ...props }, ref): ReactElement {
    return (
        <TooltipPrimitive.Trigger
            ref={ref}
            {...props}
            onFocus={(event) => {
                onFocus?.(event);
                // Radix は、止められたフォーカスでは開かない。
                if (!event.currentTarget.matches(":focus-visible")) event.preventDefault();
            }}
        />
    );
});

export const TooltipContent = forwardRef<
    ComponentRef<typeof TooltipPrimitive.Content>,
    ComponentPropsWithoutRef<typeof TooltipPrimitive.Content>
>(function TooltipContent({ className, sideOffset = 6, ...props }, ref): ReactElement {
    // 親に overflow-hidden があると欠けるので、ポップオーバーと同じく body 直下へ出す
    return (
        <TooltipPrimitive.Portal>
            <TooltipPrimitive.Content
                className={cn(
                    "z-popover overflow-hidden rounded-md border bg-popover px-3 py-1.5 text-xs text-popover-foreground shadow-popover animate-in motion-reduce:animate-none fade-in-0 zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:motion-reduce:animate-none data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2",
                    className,
                )}
                ref={ref}
                sideOffset={sideOffset}
                {...props}
            />
        </TooltipPrimitive.Portal>
    );
});
