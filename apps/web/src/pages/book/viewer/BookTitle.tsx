import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { ChevronIcon } from "@shogi/ui/components/chevron-icon";
import { PAGE_TITLE_CLASS, SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import { openingName, viewName } from "../open/text";
import {
    isSampleOpening,
    SAMPLE_ID,
    SAMPLE_OPENINGS,
    type SampleOpening,
    sampleView,
} from "../sample";
import { useBookViewer } from "./context";
import { MenuList } from "./MenuList";
import { useMenu } from "./useMenu";

/** スマホの帯で、名前のほかの物が取る幅と、見出しの大きさの 1 字の幅。 */
const PHONE_REST = 248;
const PHONE_LETTER = 20;

/** 見ているものの名前。見本の定跡では、棋譜や画像を開いた後でも、押すと戦型を選べる。 */
export function BookTitle() {
    const { book, view, layout, actions } = useBookViewer();
    const { open, setOpen, trigger, pick, onCloseAutoFocus } = useMenu();
    const { from, opened } = view;
    const phone = layout.kind === "phone";
    const name = viewName(view, book);
    const isLong = phone && name.length > (layout.w - PHONE_REST) / PHONE_LETTER;
    const className = cn(
        phone ? SECTION_TITLE_CLASS : PAGE_TITLE_CLASS,
        "min-w-0",
        // スマホの帯に 1 行で入らない名前は、切らずに 2 行にする。
        isLong ? "line-clamp-2 text-sm leading-tight break-words" : "truncate text-nowrap",
    );
    if (book.id !== SAMPLE_ID) return <h1 className={className}>{name}</h1>;

    const isOpening = from === "book" && opened.from === "book";
    const opening = isSampleOpening(opened.opening) ? opened.opening : null;
    function openLine(chosen: SampleOpening | null) {
        const { line, ply } = sampleView(chosen);
        actions.open(line, "book", { ply, opening: chosen });
    }
    return (
        <h1 className="min-w-0">
            <Popover modal open={open} onOpenChange={setOpen}>
                <PopoverTrigger
                    ref={trigger}
                    className={cn(
                        className,
                        "flex h-10 max-w-full cursor-pointer items-center gap-1 rounded-md pe-1 hover:bg-muted/50 focus-visible:focus-ring",
                    )}
                >
                    <span className={cn(isLong ? "text-left" : "truncate")}>{name}</span>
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
                                    current: isOpening && opening === null,
                                    onSelect: () => openLine(null),
                                },
                                ...SAMPLE_OPENINGS.map((name) => ({
                                    label: openingName(name),
                                    current: isOpening && name === opening,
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
