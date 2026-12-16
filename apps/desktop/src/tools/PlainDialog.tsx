import { t } from "@shogi/i18n";
import { Button, Dialog, DialogClose, DialogContent, DialogHeader, DialogTitle } from "@shogi/ui";
import { type ReactElement, type ReactNode, useRef } from "react";

/**
 * 題と「閉じる」だけを持つダイアログ。開いた直後の焦点は題に置く
 * (「閉じる」に置くと、何もしていないのに朱の焦点の輪が目立つ)。
 */
export function PlainDialog({
    open,
    onOpenChange,
    title,
    className,
    children,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title: string;
    className: string;
    children: ReactNode;
}): ReactElement {
    const heading = useRef<HTMLHeadingElement>(null);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                className={className}
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    heading.current?.focus();
                }}
            >
                <DialogHeader className="flex-row items-center justify-between gap-3">
                    <DialogTitle ref={heading} tabIndex={-1} className="outline-none">
                        {title}
                    </DialogTitle>
                    <DialogClose asChild>
                        <Button variant="ghost" size="sm">
                            {t("common.closeButton")}
                        </Button>
                    </DialogClose>
                </DialogHeader>
                {children}
            </DialogContent>
        </Dialog>
    );
}
