import type { PositionState } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { type BookAhead, BookCandidateRow } from "@shogi/ui/components/book/BookCandidate";
import type { ReactNode } from "react";
import type { MoveRow } from "../analyze/adding";
import { candidateLabels } from "./labels";
import type { MoveTable } from "./useMoveTable";
import type { VirtualRow } from "./VirtualRows";

interface CandidateRowsOptions extends Pick<MoveTable, "best" | "next" | "played"> {
    rows: readonly MoveRow[];
    position: PositionState;
    previousMove: string | null;
    height: number;
    ahead: (usi: string) => BookAhead | undefined;
    /** 検討の間だけ渡す。 */
    reads?: {
        /** これから値が入る手。 */
        waits: readonly string[];
        action: (row: MoveRow) => ReactNode;
        /** ボタンの無い行で、そのわけ。 */
        note: (row: MoveRow) => string | undefined;
        /** すぐ下に、一緒に足した手が続く行。 */
        joins: (row: MoveRow) => boolean;
    };
    onSelect: (usi: string) => void;
    onPreview: (usi: string | null) => void;
}

/** 次の手の行。`reads` があれば、検討の値も並べる。 */
export function candidateRows({
    rows,
    position,
    previousMove,
    height,
    best,
    next,
    played,
    ahead,
    reads,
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
                    previousMove={previousMove}
                    move={book ?? { usi, value: null, origin: null }}
                    rank={rank}
                    best={isBest}
                    ahead={ahead(usi)}
                    next={usi === next}
                    played={usi === played}
                    read={
                        reads && {
                            score: read?.score ?? null,
                            pv: read?.pv ?? [],
                            waits: reads.waits.includes(usi),
                        }
                    }
                    action={reads?.action(row)}
                    note={reads?.note(row)}
                    joins={reads?.joins(row)}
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
