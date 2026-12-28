import { cn } from "@shogi/design-system";
import { t } from "@shogi/i18n";
import { cardVariants } from "@shogi/ui/components/card";
import { SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { CARD_BORDER, rem } from "../layout";
import { isBookRoute } from "../view";
import { useBookViewer } from "../viewer/context";
import { LineList } from "./LineList";

/** 棋譜の欄。幅 768px 以上の画面で使う。 */
export function LinePanel() {
    const { layout, view } = useBookViewer();
    return (
        <section
            className={cn(
                cardVariants({ variant: "wafuu", elevation: "raised" }),
                "shrink-0 overflow-hidden",
            )}
            style={{ width: rem(layout.lineWidth) }}
        >
            <div
                className="flex items-center border-b border-border px-3"
                style={{ height: rem(layout.headHeight) }}
            >
                <h2 className={SECTION_TITLE_CLASS}>
                    {t(isBookRoute(view) ? "bookPage.line.route" : "bookPage.line.title")}
                </h2>
            </div>
            <LineList height={layout.lineHeight - CARD_BORDER - layout.headHeight} />
        </section>
    );
}
