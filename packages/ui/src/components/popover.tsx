import * as PopoverPrimitive from "@radix-ui/react-popover";
import { cn } from "@shogi/design-system";
import type { ComponentPropsWithoutRef, ComponentRef, ReactElement } from "react";
import { forwardRef } from "react";

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverAnchor = PopoverPrimitive.Anchor;

type PopoverContentProps = ComponentPropsWithoutRef<typeof PopoverPrimitive.Content> &
    // モーダルのダイアログやシートの中から開くときは、その中身の要素を渡す。外に置くと、モーダルが
    // フォーカスを中へ引き戻し、一覧をキーボードで選べない。
    Pick<ComponentPropsWithoutRef<typeof PopoverPrimitive.Portal>, "container">;

export const PopoverContent = forwardRef<
    ComponentRef<typeof PopoverPrimitive.Content>,
    PopoverContentProps
>(function PopoverContent(
    { className, align = "center", sideOffset = 6, container, ...props },
    ref,
): ReactElement {
    return (
        <PopoverPrimitive.Portal container={container}>
            <PopoverPrimitive.Content
                className={cn(
                    "z-popover w-72 rounded-md border bg-popover p-4 text-popover-foreground shadow-popover outline-none data-[state=open]:animate-in data-[state=open]:motion-reduce:animate-none data-[state=closed]:animate-out data-[state=closed]:motion-reduce:animate-none data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2",
                    className,
                )}
                ref={ref}
                align={align}
                sideOffset={sideOffset}
                {...props}
            />
        </PopoverPrimitive.Portal>
    );
});
