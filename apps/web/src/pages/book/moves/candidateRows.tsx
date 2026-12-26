import type { AheadMove } from "@shogi/book-client";
import { BookCandidateRow } from "@shogi/ui/components/book/BookCandidate";
import { BOOK_ROW_HEIGHT } from "../layout";
import type { ViewerPosition } from "../viewer/context";
import { candidateLabels } from "./labels";
import type { VirtualRow } from "./VirtualRows";

interface CandidateRowsOptions {
    at: ViewerPosition;
    /** 手順で次に進む手。 */
    next: string | null;
    /** 棋譜で指した手。 */
    played: string | null;
    ahead?: (usi: string) => AheadMove | undefined;
    onSelect: (usi: string) => void;
    onPreview?: (usi: string | null) => void;
}

export function candidateRows({
    at,
    next,
    played,
    ahead,
    onSelect,
    onPreview,
}: CandidateRowsOptions): VirtualRow[] {
    const labels = candidateLabels();
    return at.moves.map((move) => ({
        key: move.usi,
        height: BOOK_ROW_HEIGHT,
        node: () => (
            <BookCandidateRow
                position={at.position}
                move={move}
                ahead={ahead?.(move.usi)}
                next={move.usi === next}
                played={move.usi === played}
                onSelect={onSelect}
                onPreview={onPreview}
                labels={labels}
            />
        ),
    }));
}
