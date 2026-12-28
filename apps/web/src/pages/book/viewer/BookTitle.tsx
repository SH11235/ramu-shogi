import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { textWidth } from "@shogi/ui/components/book/textWidth";
import { ChevronIcon } from "@shogi/ui/components/chevron-icon";
import { PAGE_TITLE_CLASS, SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { Popover, PopoverContent, PopoverTrigger } from "@shogi/ui/primitives/popover";
import { bookName, openingName, viewName } from "../open/text";
import { isSampleOpening, SAMPLE_ID, type SampleOpening, sampleView } from "../sample";
import { useBookViewer } from "./context";
import { type MenuItem, MenuList } from "./MenuList";
import { useMenu } from "./useMenu";
import { useOpenings } from "./useOpenings";

/** スマホの帯で、名前と「⌄」のほかの物、「⌄」、戻るボタンが取る幅。 */
const PHONE_REST = 216;
const CHEVRON_WIDTH = 16;
const PHONE_RETURN = 96;
/** 見出しに使う字の大きさ。1 行で入る大きい方を選ぶ。 */
const LETTERS = [
    { size: 20, className: "" },
    { size: 16, className: "text-base leading-5" },
    { size: 14, className: "text-sm leading-5" },
    { size: 12, className: "text-xs leading-5" },
] as const;
const SMALLEST = LETTERS[LETTERS.length - 1];
/** 題の下に書く定跡の名前の字と、その上に置く見出しの字の上限。大きいと、帯の上の端に詰まる。 */
const UNDER_LETTER = 12;
const OVER_LETTER = 16;

/**
 * 見ているものの名前。棋譜や画像を開いた後でも、押すと、定跡にある戦型か別の定跡を選べる。
 * `returns` は、スマホの帯に戻るボタンもあること。
 */
export function BookTitle({ returns = false }: { returns?: boolean }) {
    const { book, view, layout, entering, actions } = useBookViewer();
    const { open, setOpen, trigger, pick, onCloseAutoFocus } = useMenu();
    const openings = useOpenings(book);
    const { from, opened, panel } = view;
    const phone = layout.kind === "phone";
    const room = layout.w - PHONE_REST - CHEVRON_WIDTH - (returns ? PHONE_RETURN : 0);
    const fits = (text: string, size: number) => textWidth(text, size) <= room;
    const full = viewName(view, book);
    const isKifu = opened.from === "kifu" && (from === "kifu" || from === "book");
    // 対局者の名前は、入らなければ省く。途中で切ると、誰の棋譜か分からない。名前の無い棋譜は、
    // 戻るボタンが出ても呼び名が変わらないように、いつも短く書く。
    const isShort = phone && isKifu && (!opened.names || !fits(full, SMALLEST.size));
    const name = isShort ? t("bookPage.viewer.recordShort") : full;
    const wraps = phone && !fits(name, SMALLEST.size);
    // 棋譜や戦型の名前だけでは、どの定跡で調べているのか分からない。幅のある画面では、題の横に書く。
    const place = bookName(book);
    const under = phone && !wraps && place !== name && fits(place, UNDER_LETTER) ? place : null;
    const letter =
        LETTERS.find(({ size }) => fits(name, size) && (!under || size <= OVER_LETTER)) ?? SMALLEST;
    const className = cn(
        phone ? cn(SECTION_TITLE_CLASS, letter.className) : PAGE_TITLE_CLASS,
        "min-w-0 truncate text-nowrap",
    );
    if (entering) {
        return (
            <h1 className={className}>
                {panel === "place" ? t("bookPage.give.place") : t("bookPage.give.image")}
            </h1>
        );
    }

    const isOpening = from === "book" && opened.from === "book";
    const opening = isSampleOpening(opened.opening) ? opened.opening : null;
    function openLine(chosen: SampleOpening | null) {
        const { line, ply } = sampleView(chosen);
        actions.open(line, "book", { ply, opening: chosen });
    }
    const lines = openings.map(
        (name): MenuItem => ({
            label: openingName(name ?? undefined),
            // 手元の定跡では、戦型を選ぶまで、題は定跡の名前。
            current: isOpening && name === opening && (name !== null || book.id === SAMPLE_ID),
            onSelect: () => openLine(name),
        }),
    );
    const others = [{ label: t("bookPage.viewer.openOther"), onSelect: actions.closeBook }];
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
                    <span
                        className={cn(
                            "min-w-0 text-left",
                            wraps
                                ? "line-clamp-2 leading-4 wrap-anywhere whitespace-normal [word-break:auto-phrase]"
                                : "truncate",
                        )}
                    >
                        {name}
                        {under && (
                            <span className="block truncate font-sans text-xs leading-4 font-normal text-wafuu-sumi-light">
                                {under}
                            </span>
                        )}
                    </span>
                    <ChevronIcon className="opacity-100" />
                </PopoverTrigger>
                <PopoverContent
                    align="start"
                    aria-label={t("bookPage.viewer.chooseOpening")}
                    className="w-52 p-1"
                    onCloseAutoFocus={onCloseAutoFocus}
                >
                    <MenuList
                        groups={[lines, others].filter((items) => items.length > 0)}
                        pick={pick}
                    />
                </PopoverContent>
            </Popover>
        </h1>
    );
}
