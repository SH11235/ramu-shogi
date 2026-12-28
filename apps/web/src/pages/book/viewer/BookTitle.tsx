import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { textWidth } from "@shogi/ui/components/book/textWidth";
import { ChevronIcon } from "@shogi/ui/components/chevron-icon";
import { PAGE_TITLE_CLASS, SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { bookName, openingName, viewName } from "../open/text";
import { isSampleOpening, SAMPLE_ID, type SampleOpening, sampleView } from "../sample";
import { BookMenu } from "./BookMenu";
import { useBookViewer } from "./context";
import type { MenuItem } from "./MenuList";
import { useMenu } from "./useMenu";
import { useOpenings } from "./useOpenings";
import type { WayBack } from "./useWayBack";

/** スマホの帯で、名前と「⌄」のほかの物、「⌄」が取る幅。 */
const PHONE_REST = 216;
const CHEVRON_WIDTH = 16;
/** 戻るボタンの字の大きさと幅の上限、字のほかの幅。隣との間も含む。 */
const RETURN_LETTER = 12;
const RETURN_TEXT_MAX = 96;
const RETURN_REST = 44;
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

/** スマホの帯で、戻るボタンが取る幅。 */
function returnWidth({ name = "", short }: WayBack): number {
    const widths = [name, short].map((text) => textWidth(text, RETURN_LETTER));
    return Math.min(RETURN_TEXT_MAX, Math.max(...widths)) + RETURN_REST;
}

/**
 * 見ているものの名前。棋譜や画像を開いた後でも、押すと、定跡にある戦型か別の定跡を選べる。
 * `way` は、スマホの帯に並ぶ戻るボタン。
 */
export function BookTitle({ way = null }: { way?: WayBack | null }) {
    const { book, view, layout, entering, actions } = useBookViewer();
    const menu = useMenu();
    const openings = useOpenings(book);
    const { from, opened, panel } = view;
    const phone = layout.kind === "phone";
    const room = layout.w - PHONE_REST - CHEVRON_WIDTH - (way ? returnWidth(way) : 0);
    const fits = (text: string, size: number) => textWidth(text, size) <= room;
    const isKifu = opened.from === "kifu" && (from === "kifu" || from === "book");
    // 名前の無い棋譜は、「続きから」の札と同じく、長さで呼ぶ。
    const full =
        isKifu && !opened.names
            ? t("bookPage.open.record", { n: opened.line.moves.length })
            : viewName(view, book);
    // 対局者の名前は、1 人ずつ 2 段に書いても入らなければ省く。途中で切ると、誰の棋譜か分からない。
    const stacks = opened.names?.every((name) => fits(`${name} 対`, SMALLEST.size)) ?? false;
    const isShort = phone && isKifu && !fits(full, SMALLEST.size) && !stacks;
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
            <BookMenu
                menu={menu}
                groups={[lines, others].filter((items) => items.length > 0)}
                title={t("bookPage.viewer.chooseOpening")}
                align="start"
                className="w-52"
            >
                <button
                    ref={menu.trigger}
                    type="button"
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
                </button>
            </BookMenu>
        </h1>
    );
}
