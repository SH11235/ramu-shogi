import type { PositionState } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { type BookAhead, BookCandidateRow } from "@shogi/ui/components/book/BookCandidate";
import { evalLevelText } from "@shogi/ui/components/shogi-match/utils/kifFormat";
import type { ReactNode } from "react";
import type { MoveRow } from "../analyze/adding";
import { candidateLabels, pastDepth } from "./labels";
import type { MoveTable } from "./useMoveTable";
import type { VirtualRow } from "./VirtualRows";

interface CandidateRowsOptions extends Pick<MoveTable, "best" | "next" | "played" | "reading"> {
    rows: readonly MoveRow[];
    position: PositionState;
    height: number;
    ahead: (usi: string) => BookAhead | undefined;
    /** 検討の間だけ渡す。 */
    action?: (row: MoveRow) => ReactNode;
    onSelect: (usi: string) => void;
    onPreview: (usi: string | null) => void;
}

/** 次の手の行。`action` があれば、続きの代わりに検討の値を並べる。 */
export function candidateRows({
    rows,
    position,
    height,
    best,
    next,
    played,
    reading,
    ahead,
    action,
    onSelect,
    onPreview,
}: CandidateRowsOptions): VirtualRow[] {
    const labels = candidateLabels();
    return rows.map((row) => {
        const { usi, book, rank, read } = row;
        const isBest = usi === best;
        return {
            key: usi,
            height,
            node: () => (
                <BookCandidateRow
                    position={position}
                    move={book ?? { usi, value: null, origin: null }}
                    rank={rank}
                    best={isBest}
                    word={isBest && book?.value != null ? evalLevelText(book.value) : undefined}
                    ahead={ahead(usi)}
                    next={usi === next}
                    played={usi === played}
                    read={
                        action && {
                            score: read?.score ?? null,
                            pv: read?.pv ?? [],
                            past: read && pastDepth(read, reading),
                        }
                    }
                    action={action?.(row)}
                    onSelect={onSelect}
                    onPreview={onPreview}
                    labels={labels}
                />
            ),
        };
    });
}

/** 検討の値の列の名前。 */
export const readColumns = () => ({
    value: t("bookPage.analyze.book"),
    read: t("bookPage.analyze.reading"),
});
