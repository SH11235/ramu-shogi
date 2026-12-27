import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import { useGive } from "./context";
import { PasteEditor } from "./PasteEditor";

/** `棋譜・局面を貼る`。貼り付け欄を、すぐ下に重ねるか、画面の下から出す。 */
export function PasteButton({ align = "end" }: { align?: "start" | "end" }) {
    const { editor, surface, paste, closeEditor } = useGive();
    return (
        <Popover
            open={surface === "popover" && editor !== null}
            onOpenChange={(open) => (open ? void paste() : closeEditor())}
        >
            <PopoverTrigger asChild>
                <Button variant="outline" className="px-3" data-usage-action="book.give_kifu">
                    {t("bookPage.give.paste")}
                </Button>
            </PopoverTrigger>
            <PopoverContent
                align={align}
                aria-label={t("bookPage.give.paste")}
                className="w-[420px]"
            >
                <PasteEditor />
            </PopoverContent>
        </Popover>
    );
}
