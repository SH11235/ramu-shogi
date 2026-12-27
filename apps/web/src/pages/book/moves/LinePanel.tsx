import { cn } from "@shogi/design-system";
import { cardVariants } from "@shogi/ui/components/card";
import { SECTION_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { CARD_BORDER, rem } from "../layout";
import { useBookViewer } from "../viewer/context";
import { PANEL_TITLE_HEIGHT, Panel } from "../viewer/Panel";
import { useOverlay } from "../viewer/useOverlay";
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

interface LineSheetProps extends LinePanelProps {
    height: number;
    onClose: () => void;
}

/** スマホの棋譜。盤と手送りを残して、次の手の欄を覆う。 */
export function LineSheet({ height, onOpen, onClose }: LineSheetProps) {
    const { title } = lineTitle(useBookViewer().view);
    useOverlay(true, onClose);
    return (
        <div
            role="dialog"
            data-state="open"
            aria-label={title}
            className="absolute inset-0 z-20 border-t border-border bg-background"
        >
            <Panel title={title} onClose={onClose} scroll={false}>
                <LineList height={height - PANEL_TITLE_HEIGHT} onOpen={onOpen} />
            </Panel>
        </div>
    );
}
