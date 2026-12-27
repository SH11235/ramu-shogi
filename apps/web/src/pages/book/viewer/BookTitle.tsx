import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { ChevronIcon } from "@shogi/ui/components/chevron-icon";
import { PAGE_TITLE_CLASS, SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import { openingName, viewName } from "../open/text";
import {
    hirateLine,
    isSampleOpening,
    SAMPLE_ID,
    SAMPLE_OPENINGS,
    type SampleOpening,
    sampleLine,
} from "../sample";
import { lineEnd } from "../view";
import { useBookViewer } from "./context";
import { MenuList } from "./MenuList";
import { useMenu } from "./useMenu";

/** 見ているものの名前。見本の定跡では、押すと戦型を選べる。 */
export function BookTitle() {
    const { book, view, layout, actions } = useBookViewer();
    const { open, setOpen, trigger, pick, onCloseAutoFocus } = useMenu();
    const { from, opened } = view;
    const className = cn(
        layout.kind === "phone" ? SECTION_TITLE_CLASS : PAGE_TITLE_CLASS,
        "min-w-0 truncate text-nowrap",
    );
    const name = viewName(view, book);
    const isOpening = from === "book" && opened.from === "book" && book.id === SAMPLE_ID;
    if (!isOpening) return <h1 className={className}>{name}</h1>;

    const opening = isSampleOpening(opened.opening) ? opened.opening : null;
    function openLine(chosen: SampleOpening | null) {
        const line = chosen ? sampleLine(chosen) : hirateLine();
        actions.open(line, "book", { ply: lineEnd(line), opening: chosen });
    }
    return (
        <h1 className="min-w-0">
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverTrigger
                    ref={trigger}
                    className={cn(
                        className,
                        "flex h-10 max-w-full cursor-pointer items-center gap-1 rounded-md pe-1 hover:bg-muted/50 focus-visible:focus-ring",
                    )}
                >
                    <span className="truncate">{name}</span>
                    <ChevronIcon className="opacity-100" />
                </PopoverTrigger>
                <PopoverContent
                    align="start"
                    aria-label={t("bookPage.viewer.chooseOpening")}
                    className="w-48 p-1"
                    onCloseAutoFocus={onCloseAutoFocus}
                >
                    <MenuList
                        groups={[
                            [
                                {
                                    label: openingName(),
                                    current: opening === null,
                                    onSelect: () => openLine(null),
                                },
                                ...SAMPLE_OPENINGS.map((name) => ({
                                    label: openingName(name),
                                    current: name === opening,
                                    onSelect: () => openLine(name),
                                })),
                            ],
                        ]}
                        pick={pick}
                    />
                </PopoverContent>
            </Popover>
        </h1>
    );
}
