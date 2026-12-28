import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import type { ReactNode } from "react";
import { useGive } from "./context";
import { PastePopover } from "./PasteEditor";

interface PasteButtonProps {
    align?: "start" | "end";
    className?: string;
    icon?: ReactNode;
}

/** `棋譜を貼る`。貼り付け欄を、すぐ下に重ねるか、画面の下から出す。 */
export function PasteButton({ align = "end", className, icon }: PasteButtonProps) {
    const { editor, surface, paste, closeEditor } = useGive();
    return (
        <Popover
            open={surface === "popover" && editor !== null}
            onOpenChange={(open) => (open ? void paste() : closeEditor())}
        >
            <PopoverTrigger asChild>
                <Button
                    variant="outline"
                    className={cn("px-3", className)}
                    data-usage-action="book.give_kifu"
                >
                    {icon}
                    {t("bookPage.give.paste")}
                </Button>
            </PopoverTrigger>
            <PopoverContent
                align={align}
                aria-label={t("bookPage.give.paste")}
                className="w-[420px] pt-2"
            >
                <PastePopover />
            </PopoverContent>
        </Popover>
    );
}
