import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { ChevronIcon } from "@shogi/ui/components/chevron-icon";
import { PAGE_TITLE_CLASS, SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import { textWidth } from "../layout";
import { bookName, openingName, viewName } from "../open/text";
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

/** スマホの帯で、名前と「⌄」のほかの物、「⌄」、戻るボタンが取る幅。 */
const PHONE_REST = 216;
const CHEVRON_WIDTH = 16;
const PHONE_RETURN = 100;
/** 見出しに使う字の大きさ。1 行で入る大きい方を選び、どれも入らなければ 2 行にする。 */
const LETTERS = [
    { size: 20, className: "" },
    { size: 16, className: "text-base leading-5" },
    { size: 14, className: "text-sm leading-5" },
] as const;
/** 題の下に書く定跡の名前の字と、その上に置く見出しの字の上限。大きいと、帯の上の端に詰まる。 */
const UNDER_LETTER = 12;
const OVER_LETTER = 16;

/**
 * 見ているものの名前。見本の定跡では、棋譜や画像を開いた後でも、押すと戦型を選べる。
 * `returns` は、スマホの帯に戻るボタンもあること。
 */
export function BookTitle({ returns = false }: { returns?: boolean }) {
    const { book, view, layout, actions } = useBookViewer();
    const { open, setOpen, trigger, pick, onCloseAutoFocus } = useMenu();
    const { from, opened } = view;
    const phone = layout.kind === "phone";
    const name = viewName(view, book);
    // 戻るボタンのある間は、名前の方に幅を使う。
    const room = layout.w - PHONE_REST - (returns ? PHONE_RETURN : CHEVRON_WIDTH);
    const fits = (text: string, size: number) => textWidth(text, size) <= room;
    const isSample = book.id === SAMPLE_ID;
    const isLong = phone && !fits(name, LETTERS[LETTERS.length - 1].size);
    // 棋譜や戦型の名前だけでは、どの定跡で調べているのか分からない。幅のある画面では、題の横に書く。
    const place = bookName(book);
    const under = phone && isSample && !isLong && fits(place, UNDER_LETTER) ? place : null;
    const letter = LETTERS.find(({ size }) => fits(name, size) && (!under || size <= OVER_LETTER));
    const className = cn(
        phone ? cn(SECTION_TITLE_CLASS, letter?.className) : PAGE_TITLE_CLASS,
        "min-w-0",
        // スマホの帯に 1 行で入らない名前は、切らずに 2 行にする。
        isLong
            ? "line-clamp-2 text-balance text-sm leading-tight break-words [word-break:auto-phrase]"
            : "truncate text-nowrap",
    );
    if (!isSample) return <h1 className={className}>{name}</h1>;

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
                    <span className={cn("min-w-0 text-left", !isLong && "truncate")}>
                        {name}
                        {under && (
                            <span className="block truncate font-sans text-xs leading-4 font-normal text-wafuu-sumi-light">
                                {under}
                            </span>
                        )}
                    </span>
                    {!(phone && returns) && <ChevronIcon className="opacity-100" />}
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
