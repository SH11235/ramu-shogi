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
        /** 定跡に無い手を足すと入る、先の局面の値。定跡に戻らなければ null。 */
        lands: (usi: string) => number | null;
    };
    /** マウスかキーで見ている行の手。 */
    looked: string | null;
    /** 行の右端のボタン。 */
    action: (row: MoveRow) => ReactNode;
    /** 評価値がいま替わった手か。 */
    isChanged: (usi: string) => boolean;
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
    looked,
    action,
    isChanged,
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
                    move={book ?? { usi, value: reads?.lands(usi) ?? null, origin: null }}
                    rank={rank}
                    best={isBest}
                    ahead={ahead(usi)}
                    next={usi === next}
                    played={usi === played}
                    looked={usi === looked}
                    read={
                        reads && {
                            score: read?.score ?? null,
                            waits: reads.waits.includes(usi),
                        }
                    }
                    action={action(row)}
                    changed={isChanged(usi)}
                    onSelect={onSelect}
                    onPreview={onPreview}
                    labels={labels}
                />
            ),
        };
    });
}

/** 列の名前。`reads` は、検討の値も並べている間。 */
export const columnNames = (reads: boolean) => ({
    value: reads ? t("bookPage.analyze.book") : t("bookPage.tree.value"),
    read: reads ? t("bookPage.analyze.reading") : undefined,
    ahead: t("bookPage.moves.ahead"),
});
