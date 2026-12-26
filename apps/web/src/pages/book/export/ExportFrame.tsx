import { t } from "@shogi/i18n";
import type { ReactNode } from "react";
import { useBookViewer } from "../viewer/context";
import { Panel, PanelBody } from "../viewer/Panel";
import { ExportFigure } from "./ExportFigure";

interface ExportFrameProps {
    /** 図に出す、新しい定跡の局面数。 */
    result: number | null;
    moves: number;
    /** 値の無い手を 0 として計算することを知らせる。 */
    warnsUnscored?: boolean;
    /** 新しい定跡に入るもの。図のすぐ下に出す。 */
    added?: ReactNode;
    footer?: ReactNode;
    children: ReactNode;
}

/** どの段でも同じ所に図を出す枠。 */
export function ExportFrame({
    result,
    moves,
    warnsUnscored = false,
    added,
    footer,
    children,
}: ExportFrameProps) {
    const { state, layout, actions } = useBookViewer();
    // 盤の下に置く欄は低いので、図と操作を横に並べ、選ぶ所を送らずに見せる。
    const beside = layout.kind === "tall";
    const figure = (
        <ExportFigure
            original={state.positions}
            result={result}
            moves={moves}
            unscored={warnsUnscored && state.unscored === true}
        />
    );
    return (
        <Panel
            title={t("bookPage.export.title")}
            onClose={() => actions.setPanel("moves")}
            footer={footer}
            scroll={!beside}
        >
            {beside ? (
                <div className="flex min-h-0 flex-1 gap-8">
                    <PanelBody>
                        <div className="flex flex-col gap-3 pt-3">
                            {figure}
                            {added}
                        </div>
                    </PanelBody>
                    <PanelBody footer={footer}>
                        <div className="flex flex-col gap-4 pt-3">{children}</div>
                    </PanelBody>
                </div>
            ) : (
                <div className="flex flex-col gap-4 py-3">
                    {figure}
                    {added}
                    {children}
                </div>
            )}
        </Panel>
    );
}
