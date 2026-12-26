import { t } from "@shogi/i18n";
import { Button } from "@shogi/ui/primitives/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@shogi/ui/primitives/sheet";
import { BAND_BUTTON_CLASS } from "./band";
import type { BookEntry } from "./entries";
import { useMenu } from "./useMenu";

/** スマホの「探す」。局面を渡す入口を下から出す。 */
export function FindSheet({ entries }: { entries: readonly BookEntry[] }) {
    const { open, setOpen, trigger, pick, onCloseAutoFocus } = useMenu();
    return (
        <Sheet open={open} onOpenChange={setOpen}>
            <SheetTrigger asChild>
                <Button ref={trigger} variant="outline" size="sm" className={BAND_BUTTON_CLASS}>
                    {t("bookPage.give.find")}
                </Button>
            </SheetTrigger>
            <SheetContent
                side="bottom"
                onCloseAutoFocus={onCloseAutoFocus}
                className="px-2 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))]"
            >
                <SheetTitle className="sr-only">{t("bookPage.give.find")}</SheetTitle>
                {entries.map(({ id, label, usageAction, onSelect }) => (
                    <button
                        key={id}
                        type="button"
                        data-usage-action={usageAction}
                        className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 border-b border-border px-3 text-left text-base text-wafuu-sumi last:border-b-0 active:bg-wafuu-washi-warm focus-visible:focus-ring-inset"
                        onClick={() => pick(onSelect)}
                    >
                        {label}
                        {id === "image" && (
                            <span className="text-xs text-wafuu-sumi-light">
                                {t("bookPage.give.imageNote")}
                            </span>
                        )}
                    </button>
                ))}
            </SheetContent>
        </Sheet>
    );
}
