import { cn } from "@shogi/design-system";
import { useState } from "react";
import { BOOK_HEADER_HEIGHT } from "../layout";
import { useBookViewer } from "../viewer/context";
import { CandidateHeader, UnreadableBook } from "./CandidateHeader";
import { candidateRows } from "./candidateRows";
import { moveRowFocus } from "./moveRowFocus";
import { useAhead } from "./useAhead";
import type { ShownPosition } from "./useShownPosition";
import { VirtualRows } from "./VirtualRows";

/**
 * 読み込んでいる間、前の局面の行を薄くして残す。すぐ届くときは、ちらつかせない。
 * キーでは押せてしまうので、選ぶ側でも前の局面の手を捨てる。
 */
export const staleClass = (loading: boolean) =>
    cn(loading && "pointer-events-none opacity-60 transition-opacity duration-0 delay-100");

interface CandidatePanelProps extends ShownPosition {
    height: number;
}

/** 候補手の欄。幅 768px 以上の画面で使う。 */
export function CandidatePanel({ at, next, played, height }: CandidatePanelProps) {
    const { layout, loading, failure, actions, setPreview } = useBookViewer();
    const [visible, setVisible] = useState<string[]>([]);
    const ahead = useAhead(at, visible);
    return (
        <section className="flex h-full min-w-0 flex-col">
            <CandidateHeader at={at} />
            {failure ? (
                <UnreadableBook />
            ) : (
                <VirtualRows
                    rows={candidateRows({
                        at,
                        next,
                        played,
                        ahead,
                        onSelect: (usi) => !loading && actions.choose(usi),
                        onPreview: setPreview,
                    })}
                    height={height - BOOK_HEADER_HEIGHT}
                    top={0}
                    anchor={at.sfen}
                    contain={layout.pageHeight === layout.h}
                    className={staleClass(loading)}
                    onVisible={setVisible}
                    onKeyDown={moveRowFocus}
                />
            )}
        </section>
    );
}
