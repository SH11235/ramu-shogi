import { t } from "@shogi/i18n";
import type { ReactNode } from "react";
import { useBookViewer } from "../viewer/context";
import { Panel } from "../viewer/Panel";
import { ExportFigure } from "./ExportFigure";

interface ExportFrameProps {
    /** 図に出す、新しい定跡の局面数。 */
    result: number | null;
    moves: number;
    footer?: ReactNode;
    children: ReactNode;
}

/** どの段でも同じ所に図を出す枠。 */
export function ExportFrame({ result, moves, footer, children }: ExportFrameProps) {
    const { state, actions } = useBookViewer();
    return (
        <Panel
            title={t("bookPage.export.title")}
            onClose={() => actions.setPanel("moves")}
            footer={footer}
        >
            <div className="flex flex-col gap-4 py-3">
                <ExportFigure original={state.positions} result={result} moves={moves} />
                {children}
            </div>
        </Panel>
    );
}
