import type { PositionState } from "@shogi/app-core";
import type { AheadMove } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { aheadCount, placeWhole, replyNames } from "@shogi/ui/components/book/BookAhead";
import {
    BookCandidateRow,
    type BookRowSize,
    showsAhead,
} from "@shogi/ui/components/book/BookCandidate";
import type { MoveDisplayNotation } from "@shogi/ui/notation/moveDisplay";
import type { ReactNode } from "react";
import type { MoveRow } from "../analyze/adding";
import { candidateLabels } from "./labels";
import type { MoveTable } from "./useMoveTable";
import type { VirtualRow } from "./VirtualRows";

interface CandidateRowsOptions extends Pick<MoveTable, "best" | "next" | "played" | "unfolded"> {
    rows: readonly MoveRow[];
    position: PositionState;
    /** 行の手の手数。 */
    ply: number;
    previousMove: string | null;
    notation: MoveDisplayNotation;
    size: BookRowSize;
    ahead: (usi: string) => AheadMove | undefined;
    /** 開いた続きの全部。 */
    whole: (usi: string) => AheadMove | undefined;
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
    onSelect: (usi: string, then?: readonly string[]) => void;
    onOpen: (usi: string) => void;
    onPreview: (usi: string | null) => void;
}

/** 次の手の行。`reads` があれば、検討の値も並べる。 */
export function candidateRows({
    rows,
    position,
    ply,
    previousMove,
    notation,
    size,
    best,
    next,
    played,
    unfolded,
    ahead: aheadOf,
    whole: wholeOf,
    reads,
    looked,
    action,
    isChanged,
    onSelect,
    onOpen,
    onPreview,
}: CandidateRowsOptions): VirtualRow[] {
    const labels = candidateLabels();
    const opened = showsAhead(size.width, reads !== undefined) ? unfolded : [];
    return rows.map((row) => {
        const { usi, book, rank, read } = row;
        const isBest = usi === best;
        const found = book && opened.includes(usi) ? wholeOf(usi) : undefined;
        // 全部を読んだ後は、数えるのをやめた所から先の、本当の終わりが分かる。
        const ahead = found ?? aheadOf(usi);
        const replies = found?.replies.slice(0, aheadCount(found)) ?? [];
        const whole =
            replies.length > 0
                ? placeWhole(
                      replies,
                      replyNames(position, usi, replies, notation),
                      { ply, ...size },
                      labels,
                  )
                : undefined;
        return {
            key: usi,
            height: size.row + (whole?.height ?? 0),
            node: () => (
                <BookCandidateRow
                    size={size}
                    position={position}
                    ply={ply}
                    previousMove={previousMove}
                    move={book ?? { usi, value: reads?.lands(usi) ?? null, origin: null }}
                    rank={rank}
                    best={isBest}
                    ahead={ahead}
                    open={opened.includes(usi)}
                    whole={whole}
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
                    onOpen={onOpen}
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
