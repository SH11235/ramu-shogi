import type { CSSProperties } from "react";
import { AddedPanel } from "../added/AddedPanel";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import { CutPanel } from "../cut/CutPanel";
import { ExportPanel } from "../export/ExportPanel";
import type { BookExport } from "../export/useBookExport";
import { ImagePanel } from "../image/ImagePanel";
import { APP_HEADER_HEIGHT, BOOK_GAP, BOOK_STACK_GAP, rem } from "../layout";
import { MovesArea } from "../moves/MovesArea";
import { useLineless } from "../moves/useShownPosition";
import { PlacePanel } from "../place/PlacePanel";
import { TreeArea, useShowsTree } from "../tree/TreeArea";
import type { TreeView } from "../tree/useTreeView";
import { useBookViewer } from "./context";
import { useNoticeRoom } from "./useBookLayout";

/** 横長は盤の右、ほかは盤の下に、欄の全部を 1 つの枠で出す。 */
function areaStyle({ layout, view }: ReturnType<typeof useBookViewer>): CSSProperties {
    const { kind, cell, pageHeight, panelHeight, movesWidth, lineWidth } = layout;
    if (kind === "phone") {
        const height =
            view.panel === "image" ? pageHeight - APP_HEADER_HEIGHT - 9 * cell - 20 : null;
        return { width: rem(movesWidth), height: rem(height ?? panelHeight) };
    }
    const width = kind === "middle" ? movesWidth : movesWidth + BOOK_GAP + lineWidth;
    return {
        width: rem(width),
        height: rem(panelHeight),
        ...(kind === "tall" && { marginTop: rem(BOOK_STACK_GAP) }),
    };
}

interface PanelAreaProps {
    analysis: AnalysisSwitch;
    exporting: BookExport;
    tree: TreeView;
}

/** 盤の塊のほかの所。`moves` と `analyze` は手順の欄と並べるか木にし、ほかは全部を使う。 */
export function PanelArea({ analysis, exporting, tree }: PanelAreaProps) {
    const viewer = useBookViewer();
    const { view, layout, image } = viewer;
    const { panel } = view;
    const room = useNoticeRoom(layout);
    const lineless = useLineless(viewer.current);
    const showsTree = useShowsTree(tree) && !lineless;
    // 画像は履歴に残らないので、戻る・進むで欄だけが開くことがある。
    if (panel === "moves" || panel === "analyze" || (panel === "image" && !image)) {
        return (
            <div style={areaStyle(viewer)}>
                {showsTree ? (
                    <TreeArea analysis={analysis} exporting={exporting.running} tree={tree} />
                ) : (
                    <MovesArea analysis={analysis} exporting={exporting.running} />
                )}
            </div>
        );
    }
    const content = {
        image: <ImagePanel key="image" />,
        place: <PlacePanel key="place" />,
        added: <AddedPanel key="added" analysis={analysis} />,
        export: <ExportPanel key="export" exporting={exporting} />,
        cut: <CutPanel key="cut" />,
    }[panel];
    const page = layout.kind === "phone" && panel !== "image" && panel !== "place";
    if (!page) {
        return (
            <div style={{ ...areaStyle(viewer), paddingBottom: rem(room.panel) }}>{content}</div>
        );
    }
    // スマホの足した手・書き出し・切り出しは、帯の下の全部を覆う。下の盤は残しておく。
    return (
        <div
            className="absolute inset-x-0 bottom-0 z-20 bg-background"
            style={{ top: rem(APP_HEADER_HEIGHT), paddingBottom: rem(room.panel + room.page) }}
        >
            {content}
        </div>
    );
}
