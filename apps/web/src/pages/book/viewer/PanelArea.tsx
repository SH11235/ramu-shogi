import { t } from "@shogi/i18n";
import { type CSSProperties, lazy, type ReactNode, Suspense } from "react";
import type { AnalysisSwitch } from "../analyze/useAnalysisSwitch";
import type { BookExport } from "../export/useBookExport";
import { APP_HEADER_HEIGHT, BOOK_GAP, BOOK_STACK_GAP } from "../layout";
import { MovesArea } from "../moves/MovesArea";
import { useBookViewer } from "./context";
import { EmptyPanel } from "./Panel";

const ImagePanel = lazy(async () => ({ default: (await import("./panels")).ImagePanel }));
const PlacePanel = lazy(async () => ({ default: (await import("./panels")).PlacePanel }));
const AddedPanel = lazy(async () => ({ default: (await import("./panels")).AddedPanel }));
const ExportPanel = lazy(async () => ({ default: (await import("./panels")).ExportPanel }));
const CutPanel = lazy(async () => ({ default: (await import("./panels")).CutPanel }));

/** 横長は盤の右、ほかは盤の下に、欄の全部を 1 つの枠で出す。 */
function areaStyle({ layout, view }: ReturnType<typeof useBookViewer>): CSSProperties {
    const { kind, cell, pageHeight, panelHeight, movesWidth, lineWidth } = layout;
    if (kind === "phone") {
        const height =
            view.panel === "image" ? pageHeight - APP_HEADER_HEIGHT - 9 * cell - 20 : null;
        return { width: movesWidth, height: height ?? panelHeight };
    }
    const width = kind === "middle" ? movesWidth : movesWidth + BOOK_GAP + lineWidth;
    return { width, height: panelHeight, ...(kind === "tall" && { marginTop: BOOK_STACK_GAP }) };
}

interface PanelAreaProps {
    analysis: AnalysisSwitch;
    exporting: BookExport;
}

/** 盤の塊のほかの所。`moves` と `analyze` は手順の欄と並べ、ほかは全部を使う。 */
export function PanelArea({ analysis, exporting }: PanelAreaProps) {
    const viewer = useBookViewer();
    const { view, layout, image } = viewer;
    const { panel } = view;
    // 画像は履歴に残らないので、戻る・進むで欄だけが開くことがある。
    if (panel === "moves" || panel === "analyze" || (panel === "image" && !image)) {
        return (
            <div style={areaStyle(viewer)}>
                <MovesArea analysis={analysis} exporting={exporting.running} />
            </div>
        );
    }
    const [title, node]: [string, ReactNode] = {
        image: [t("bookPage.give.image"), <ImagePanel key="image" />],
        place: [t("bookPage.give.place"), <PlacePanel key="place" />],
        added: [t("bookPage.viewer.added"), <AddedPanel key="added" analysis={analysis} />],
        export: [t("bookPage.viewer.export"), <ExportPanel key="export" exporting={exporting} />],
        cut: [t("bookPage.viewer.cut"), <CutPanel key="cut" />],
    }[panel] as [string, ReactNode];
    const frame = <EmptyPanel title={title} />;
    const content = <Suspense fallback={frame}>{node}</Suspense>;
    const page = layout.kind === "phone" && panel !== "image" && panel !== "place";
    if (!page) return <div style={areaStyle(viewer)}>{content}</div>;
    // スマホの足した手・書き出し・切り出しは、帯の下の全部を覆う。下の盤は残しておく。
    return (
        <div
            className="absolute inset-x-0 bottom-0 z-20 bg-background"
            style={{ top: APP_HEADER_HEIGHT }}
        >
            {content}
        </div>
    );
}
