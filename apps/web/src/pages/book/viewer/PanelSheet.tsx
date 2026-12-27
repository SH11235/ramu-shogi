import { CloseIconButton } from "@shogi/ui/components/close-icon-button";
import {
    Sheet,
    SheetClose,
    SheetContent,
    SheetTitle,
    SheetTrigger,
} from "@shogi/ui/primitives/sheet";
import type { ReactElement, ReactNode, Ref } from "react";
import { APP_HEADER_HEIGHT, rem } from "../layout";
import { useCloseOnBack } from "./useOverlay";

interface PanelSheetProps {
    title: string;
    /** 開くボタン。 */
    trigger: ReactElement;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** 縦に送る所。 */
    ref?: Ref<HTMLDivElement>;
    children: ReactNode;
}

/** スマホの欄に入り切らない中身を、帯の下いっぱいに重ねて出す。 */
export function PanelSheet({ title, trigger, open, onOpenChange, ref, children }: PanelSheetProps) {
    useCloseOnBack(open, () => onOpenChange(false));
    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetTrigger asChild>{trigger}</SheetTrigger>
            <SheetContent
                side="bottom"
                className="flex flex-col gap-0 bg-background p-0 pb-[env(safe-area-inset-bottom)]"
                style={{ top: rem(APP_HEADER_HEIGHT) }}
            >
                <div className="flex h-11 shrink-0 items-center justify-between border-b border-border px-2">
                    <SheetTitle>{title}</SheetTitle>
                    <SheetClose asChild>
                        <CloseIconButton className="size-10" />
                    </SheetClose>
                </div>
                <div ref={ref} className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain p-2">
                    {children}
                </div>
            </SheetContent>
        </Sheet>
    );
}
