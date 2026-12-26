import { t } from "@shogi/i18n";
import { BookCandidateHeader } from "@shogi/ui/components/book/BookCandidate";
import { withTurnMark } from "@shogi/ui/notation/moveDisplay";
import { type KeyboardEvent, useState } from "react";
import { BOOK_PHONE_HEADER_HEIGHT } from "../layout";
import { useBookViewer } from "../viewer/context";
import { PANEL_TITLE_HEIGHT, Panel } from "../viewer/Panel";
import { useOverlay } from "../viewer/useOverlay";
import { candidateCounts } from "./CandidateHeader";
import { candidateRows } from "./candidateRows";
import { candidateLabels } from "./labels";
import { moveRowFocus } from "./moveRowFocus";
import { useAhead } from "./useAhead";
import { positionOf } from "./useShownPosition";
import { VirtualRows } from "./VirtualRows";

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

    function onKeyDown(event: KeyboardEvent) {
        const move = /^[1-9]$/.test(event.key) ? at.moves[Number(event.key) - 1] : undefined;
        if (!move || event.ctrlKey || event.altKey || event.metaKey) return;
        event.preventDefault();
        choose(move.usi);
    }

    const title = withTurnMark(at.position.turn, t("bookPage.viewer.ply", { n: ply }));
    return (
        // 開いたダイアログとして扱われる間、後ろの手送りと検討はキーを受けない。
        <div
            role="dialog"
            data-state="open"
            aria-label={title}
            // 空いた所を押しても、キーを受けられるようにする。
            tabIndex={-1}
            className="absolute inset-0 z-20 bg-background outline-none"
            onKeyDown={onKeyDown}
        >
            <Panel
                title={title}
                onClose={onClose}
                fixed={
                    <BookCandidateHeader
                        {...candidateCounts(at)}
                        compact
                        labels={candidateLabels()}
                    />
                }
                scroll={false}
            >
                <VirtualRows
                    rows={candidateRows({ at, next, played, ahead, onSelect: choose })}
                    height={height - PANEL_TITLE_HEIGHT - BOOK_PHONE_HEADER_HEIGHT}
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
