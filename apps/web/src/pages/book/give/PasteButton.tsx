import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import { useGive } from "./context";
import { PasteEditor } from "./PasteEditor";

/** 幅 768px 以上の `棋譜・局面を貼る`。読めなければ、すぐ下に貼り付け欄を重ねる。 */
export function PasteButton() {
    const { editor, surface, paste, closeEditor } = useGive();
    return (
        <Popover
            open={surface === "popover" && editor !== null}
            onOpenChange={(open) => !open && closeEditor()}
        >
            <PopoverTrigger asChild>
                <Button
                    variant="outline"
                    className="px-3"
                    data-usage-action="book.give_kifu"
                    onClick={(event) => {
                        // 欄を開くかどうかは、クリップボードを読んでから決まる。
                        event.preventDefault();
                        void paste();
                    }}
                >
                    {t("bookPage.give.paste")}
                </Button>
            </PopoverTrigger>
            <PopoverContent align="end" aria-label={t("bookPage.give.paste")} className="w-[420px]">
                <PasteEditor />
            </PopoverContent>
        </Popover>
    );
}
