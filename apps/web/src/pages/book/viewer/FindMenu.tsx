import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { ChevronIcon } from "@shogi/ui/components/chevron-icon";
import { Button } from "@shogi/ui/primitives/button";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import { useGive } from "../give/context";
import { PastePopover } from "../give/PasteEditor";
import { BookMenu } from "./BookMenu";
import { BAND_BUTTON_CLASS } from "./band";
import { useBookViewer } from "./context";
import { useBookEntries } from "./entries";
import { MenuList } from "./MenuList";
import { useMenu } from "./useMenu";

/** 「局面を探す」。幅のある画面では、棋譜を貼る欄も同じ所に開く。 */
export function FindMenu() {
    const phone = useBookViewer().layout.kind === "phone";
    const menu = useMenu();
    const { open, setOpen, trigger, pick, onCloseAutoFocus } = menu;
    const { editor, places, closeEditor } = useGive();
    const entries = useBookEntries();
    const editing = editor !== null && !places;
    if (phone) {
        return (
            <BookMenu
                menu={menu}
                groups={[entries]}
                title={t("bookPage.give.find")}
                align="end"
                className="w-56"
            >
                <Button
                    ref={trigger}
                    variant="outline"
                    size="sm"
                    className={cn(BAND_BUTTON_CLASS, "px-2")}
                >
                    {t("bookPage.give.find")}
                </Button>
            </BookMenu>
        );
    }
    return (
        <Popover
            // 貼る欄を出したまま、盤と棋譜を見比べられるようにする。
            modal={!editing}
            open={open || editing}
            onOpenChange={(next) => {
                setOpen(next);
                if (editing && !next) closeEditor();
            }}
        >
            <PopoverTrigger asChild>
                <Button ref={trigger} variant="outline" className="shrink-0 gap-1 pe-2.5">
                    {t("bookPage.give.find")}
                    <ChevronIcon className="opacity-100" />
                </Button>
            </PopoverTrigger>
            <PopoverContent
                align="end"
                aria-label={editing ? t("bookPage.give.paste") : t("bookPage.give.find")}
                className={editing ? "w-[420px] pt-2" : "w-56 p-1"}
                onCloseAutoFocus={onCloseAutoFocus}
            >
                {editing ? <PastePopover /> : <MenuList groups={[entries]} pick={pick} />}
            </PopoverContent>
        </Popover>
    );
}
