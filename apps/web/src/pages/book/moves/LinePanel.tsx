import { cn } from "@shogi/design-system";
import { cardVariants } from "@shogi/ui/components/card";
import { SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { CARD_BORDER, rem } from "../layout";
import { useBookViewer } from "../viewer/context";
import { lineTitle } from "../viewer/values";
import { LineList } from "./LineList";

interface LinePanelProps {
    onOpen: (sfen: string) => void;
}

/** 棋譜の欄。幅 768px 以上の画面で使う。 */
export function LinePanel({ onOpen }: LinePanelProps) {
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
                <h2 className={SECTION_TITLE_CLASS}>{lineTitle(view).title}</h2>
            </div>
            <LineList
                height={layout.lineHeight - CARD_BORDER - layout.headHeight}
                onOpen={onOpen}
            />
        </section>
    );
}
