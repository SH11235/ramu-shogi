import { t } from "@shogi/i18n";
import { withTurnMark } from "@shogi/ui/notation/moveDisplay";
import { useState } from "react";
import { useBookViewer } from "../viewer/context";
import { Panel } from "../viewer/Panel";
import { useOverlay } from "../viewer/useOverlay";
import { candidateRows } from "./candidateRows";
import { moveRowFocus } from "./moveRowFocus";
import { useAhead } from "./useAhead";
import { positionOf } from "./useShownPosition";
import { VirtualRows } from "./VirtualRows";

const HEADER_HEIGHT = 44;

interface MoreMovesProps {
    /** この手数に指せた手を出す。 */
    ply: number;
    height: number;
    onClose: () => void;
}

/** ほかの手数の候補を、候補手の欄に重ねて全部出す。 */
export function MoreMoves({ ply, height, onClose }: MoreMovesProps) {
    const { line, view, layout, actions } = useBookViewer();
    const { at, next, played } = positionOf(line, view, ply - 1);
    const [visible, setVisible] = useState<string[]>([]);
    const ahead = useAhead(at, visible);
    useOverlay(true, onClose);

    function choose(usi: string) {
        // 選んだ後は、開いたボタンへ戻さずに、新しい候補手へ移す。
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
        onClose();
        actions.choose(usi, ply - 1);
    }

    return (
        <div className="absolute inset-0 z-20 bg-background">
            <Panel
                title={withTurnMark(at.position.turn, t("bookPage.viewer.ply", { n: ply }))}
                actions={
                    <span className="text-xs text-wafuu-sumi-light">
                        {t("bookPage.moves.candidates", { n: at.moves.length })}
                    </span>
                }
                onClose={onClose}
                scroll={false}
            >
                <VirtualRows
                    rows={candidateRows({ at, next, played, ahead, onSelect: choose })}
                    height={height - HEADER_HEIGHT}
                    top={0}
                    anchor={at.sfen}
                    contain={layout.pageHeight === layout.h}
                    onVisible={setVisible}
                    onKeyDown={moveRowFocus}
                />
            </Panel>
        </div>
    );
}
