import { t } from "@shogi/i18n";
import type { ReactElement } from "react";
import { FloatingWindow } from "../../floating-window";
import { useDetailPanelHost } from "../contexts/DetailPanelHostContext";
import type { EvalHistory } from "../utils/kifFormat";
import { EvalGraph } from "./EvalGraph";

interface EvalGraphModalProps {
    /** 評価値の履歴 */
    evalHistory: EvalHistory[];
    /** 現在の手数 */
    currentPly: number;
    /** ウィンドウの開閉状態 */
    open: boolean;
    /** 閉じる時のコールバック */
    onClose: () => void;
    /** グラフを押した手へ移る（窓は開いたまま） */
    onPlySelect?: (ply: number) => void;
}

const MIN_WIDTH = 300;
const MIN_HEIGHT = 200;
const HEADER_HEIGHT = 40;
const CONTENT_PADDING = 20;
const X_AXIS_LABEL_HEIGHT = 20;
/** 棋譜の列いっぱいに出すときに、縦に間延びさせない高さ */
const MAX_SHEET_GRAPH_HEIGHT = 360;

/**
 * 評価値グラフを拡大表示するドラッグ可能ウィンドウ
 */
export function EvalGraphModal({
    evalHistory,
    currentPly,
    open,
    onClose,
    onPlySelect,
}: EvalGraphModalProps): ReactElement | null {
    const host = useDetailPanelHost();
    return (
        <FloatingWindow
            host={host}
            title={t("match.evalGraph.heading")}
            onClose={onClose}
            open={open}
            initialPosition={{
                x: typeof window !== "undefined" ? window.innerWidth / 2 - 300 : 100,
                y: typeof window !== "undefined" ? window.innerHeight / 2 - 200 : 100,
            }}
            initialSize={{ width: 600, height: 400 }}
            minWidth={MIN_WIDTH}
            minHeight={MIN_HEIGHT}
            headerClassName="box-border h-10"
            bodyClassName="p-3 pb-2 overflow-visible"
        >
            {(size) => (
                <EvalGraph
                    evalHistory={evalHistory}
                    currentPly={currentPly}
                    height={Math.max(
                        Math.min(
                            size.height - HEADER_HEIGHT - CONTENT_PADDING - X_AXIS_LABEL_HEIGHT,
                            host?.mode === "sheet"
                                ? MAX_SHEET_GRAPH_HEIGHT
                                : Number.POSITIVE_INFINITY,
                        ),
                        100,
                    )}
                    compact
                    onPlySelect={onPlySelect}
                />
            )}
        </FloatingWindow>
    );
}
