import { cn } from "@shogi/design-system";
import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import {
    Sheet,
    SheetClose,
    SheetContent,
    SheetTitle,
    SheetTrigger,
} from "@shogi/ui/primitives/sheet";
import type { ReactElement } from "react";
import { useBookViewer } from "./context";
import { MenuList, type MenuListProps } from "./MenuList";
import type { useMenu } from "./useMenu";

interface BookMenuProps extends Pick<MenuListProps, "groups"> {
    menu: Pick<ReturnType<typeof useMenu>, "open" | "setOpen" | "pick" | "onCloseAutoFocus">;
    title: string;
    align: "start" | "end";
    className: string;
    /** 押すと開くボタン。 */
    children: ReactElement;
}

/** 題の行から開くメニュー。スマホでは親指の届く下から、ほかでは押したボタンのそばに出す。 */
export function BookMenu({ menu, title, align, className, groups, children }: BookMenuProps) {
    const { open, setOpen, pick, onCloseAutoFocus } = menu;
    const list = <MenuList groups={groups} pick={pick} />;
    if (useBookViewer().layout.kind === "phone") {
        return (
            <Sheet open={open} onOpenChange={setOpen}>
                <SheetTrigger asChild>{children}</SheetTrigger>
                <SheetContent
                    side="bottom"
                    onCloseAutoFocus={onCloseAutoFocus}
                    className="flex max-h-[80svh] flex-col gap-0 px-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]"
                >
                    <div className="flex shrink-0 items-center justify-between pl-3">
                        <SheetTitle>{title}</SheetTitle>
                        <SheetClose asChild>
                            <CloseIconButton className="size-10" />
                        </SheetClose>
                    </div>
                    <div className="min-h-0 overflow-y-auto overscroll-y-contain">{list}</div>
                </SheetContent>
            </Sheet>
        );
    }
    return (
        <Popover modal open={open} onOpenChange={setOpen}>
            <PopoverTrigger asChild>{children}</PopoverTrigger>
            <PopoverContent
                align={align}
                aria-label={title}
                className={cn("p-1", className)}
                onCloseAutoFocus={onCloseAutoFocus}
            >
                {list}
            </PopoverContent>
        </Popover>
    );
}
