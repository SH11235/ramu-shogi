import { cn } from "@shogi/design-system";
import { Button } from "@shogi/ui/primitives/button";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import type { ReactNode } from "react";
import { useGive } from "./context";
import { PastePopover, pasteLabel } from "./PasteEditor";

interface PasteButtonProps {
    /** 開かずに、並べている盤に写すボタンか。 */
    places?: boolean;
    align?: "start" | "end";
    className?: string;
    icon?: ReactNode;
}

/** `棋譜を貼る`・`局面を貼る`。貼り付け欄を、すぐ下に重ねるか、画面の下から出す。 */
export function PasteButton({ places = false, align = "end", className, icon }: PasteButtonProps) {
    const { editor, surface, paste, pastePosition, closeEditor, ...give } = useGive();
    const label = pasteLabel(places);
    return (
        <Popover
            open={surface === "popover" && editor !== null && give.places === places}
            onOpenChange={(open) =>
                open ? void (places ? pastePosition() : paste()) : closeEditor()
            }
        >
            <PopoverTrigger asChild>
                <Button
                    variant="outline"
                    className={cn("px-3", className)}
                    data-usage-action={places ? undefined : "book.give_kifu"}
                >
                    {icon}
                    {label}
                </Button>
            </PopoverTrigger>
            <PopoverContent align={align} aria-label={label} className="w-[420px] pt-2">
                <PastePopover />
            </PopoverContent>
        </Popover>
    );
}
