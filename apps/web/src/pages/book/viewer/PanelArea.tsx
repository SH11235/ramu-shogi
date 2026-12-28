import type { CSSProperties } from "react";
import { AddedPanel } from "../added/AddedPanel";
import type { ReaderState } from "../analyze/reader";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { CutPanel } from "../cut/CutPanel";
import type { BookExport } from "../export/useBookExport";
import { ImagePanel } from "../image/ImagePanel";
import { APP_HEADER_HEIGHT, BOOK_GAP, BOOK_STACK_GAP, rem } from "../layout";
import { LinePanel } from "../moves/LinePanel";
import { MovesArea } from "../moves/MovesArea";
import type { MoveTable } from "../moves/useMoveTable";
import { PlacePanel } from "../place/PlacePanel";
import type { TreeView } from "../tree/useTreeView";
import { type BookViewer, useBookViewer } from "./context";
import { useNoticeRoom } from "./useBookLayout";
import { editsBoard } from "./values";

/** 横長は盤の右、ほかは盤の下に、欄の全部を 1 つの枠で出す。 */
function areaStyle(viewer: ReturnType<typeof useBookViewer>): CSSProperties {
    const { layout } = viewer;
    const { kind, cell, pageHeight, panelHeight, movesWidth, lineWidth } = layout;
    if (kind === "phone") {
        const height = editsBoard(viewer)
            ? pageHeight - APP_HEADER_HEIGHT - 9 * cell - 20
            : panelHeight;
        return { width: rem(movesWidth), height: rem(height) };
    }
    const width = kind === "middle" ? movesWidth : movesWidth + BOOK_GAP + lineWidth;
    return {
        width: rem(width),
        height: rem(panelHeight),
        ...(kind === "tall" && { marginTop: rem(BOOK_STACK_GAP) }),
    };
}

/** 次の手の所だけに出し、棋譜の欄を残すか。盤の横か下に、2 つの欄が並ぶ幅だけ。 */
export const besideLine = ({ view, layout }: Pick<BookViewer, "view" | "layout">) =>
    (view.panel === "added" || view.panel === "cut") &&
    (layout.kind === "wide" || layout.kind === "tall");

/** スマホで、帯の下の全部を覆う欄を開いているか。 */
export const coversPage = ({ view, layout }: Pick<BookViewer, "view" | "layout">) =>
    layout.kind === "phone" && (view.panel === "added" || view.panel === "cut");

/** 渡された画像は履歴に残らない。戻る・進むで画像の欄だけが開いたら、代わりに次の手を出す。 */
export const lacksImage = ({ view, image }: Pick<BookViewer, "view" | "image">) =>
    view.panel === "image" && !image;

interface PanelAreaProps {
    analysis: AnalysisSwitch;
    reader: ReaderState;
    table: MoveTable;
    exporting: BookExport;
    tree: TreeView;
}

/** 盤の塊のほかの所。 */
export function PanelArea({ analysis, reader, table, exporting, tree }: PanelAreaProps) {
    const viewer = useBookViewer();
    const { view, layout } = viewer;
    const { panel } = view;
    const room = useNoticeRoom(layout);
    if (panel === "moves" || panel === "analyze" || lacksImage(viewer)) {
        return (
            <div style={areaStyle(viewer)}>
                <MovesArea
                    analysis={analysis}
                    reader={reader}
                    table={table}
                    exporting={exporting.running}
                    tree={tree}
                />
            </div>
        );
    }
    const content = {
        image: <ImagePanel key="image" />,
        place: <PlacePanel key="place" />,
        added: <AddedPanel key="added" analysis={analysis} exporting={exporting} />,
        cut: <CutPanel key="cut" />,
    }[panel];
    if (besideLine(viewer)) {
        // 手を押すと盤と一緒に棋譜も動くので、どこの手かが分かる。切り出しは、棋譜で起点を選べる。
        return (
            <div className="flex items-start" style={{ ...areaStyle(viewer), gap: rem(BOOK_GAP) }}>
                <div
                    className="h-full"
                    style={{ width: rem(layout.movesWidth), paddingBottom: rem(room.panel) }}
                >
                    {content}
                </div>
                <LinePanel />
            </div>
        );
    }
    if (!coversPage(viewer)) {
        return (
            <div style={{ ...areaStyle(viewer), paddingBottom: rem(room.panel) }}>{content}</div>
        );
    }
    // スマホの足した手・切り出しは、帯の下の全部を覆う。下の盤は残しておく。
    return (
        <div
            className="absolute inset-x-0 bottom-0 z-20 bg-background"
            style={{ top: rem(APP_HEADER_HEIGHT), paddingBottom: rem(room.panel + room.page) }}
        >
            {content}
        </div>
    );
}
