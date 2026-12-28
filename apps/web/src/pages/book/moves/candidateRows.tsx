import type { PositionState } from "@shogi/app-core";
import type { AheadMove } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import { type BookWhole, placeWhole, replyNames } from "@shogi/ui/components/book/BookAhead";
import {
    BookCandidateRow,
    type BookCandidateRowProps,
    type BookRowSize,
    showsAhead,
} from "@shogi/ui/components/book/BookCandidate";
import {
    formatBookMove,
    type MoveDisplayNotation,
    withTurnMark,
} from "@shogi/ui/notation/moveDisplay";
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
    /** 続きを途中までしか調べていない手の、続きの全部。 */
    whole: (usi: string) => AheadMove | undefined;
    /** 候補手に無い手を指すと着く、定跡の局面の値。着かなければ null。 */
    lands: (usi: string) => number | null;
    /** 検討の間だけ渡す。これから値が入る手。 */
    waits?: readonly string[];
    /** マウスかキーで見ている行の手。 */
    looked: string | null;
    /** 行の右端のボタン。 */
    action: (row: MoveRow) => BookCandidateRowProps["action"];
    /** 評価値がいま替わった手か。 */
    isChanged: (usi: string) => boolean;
    onSelect: (usi: string, then?: readonly string[]) => void;
    onOpen: (usi: string) => void;
    onPreview: (usi: string | null) => void;
}

/** 次の手の行。`waits` があれば、検討の値も並べる。 */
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
    lands,
    waits,
    looked,
    action,
    isChanged,
    onSelect,
    onOpen,
    onPreview,
}: CandidateRowsOptions): VirtualRow[] {
    const labels = candidateLabels();
    const opened = showsAhead(size.width, waits !== undefined) ? unfolded : [];
    const nameOf = (usi: string) =>
        withTurnMark(position.turn, formatBookMove(position, usi, notation, previousMove));

    function placeOf({ usi, replies, merge, end }: AheadMove): BookWhole {
        const same = merge && { count: merge.count, text: labels.same(nameOf(merge.usi)) };
        const ending = end === "repetition" ? labels.repetition : undefined;
        const names = replyNames(position, usi, replies, notation);
        return placeWhole(replies, names, { ply, same, ending, ...size }, labels);
    }

    return rows.map((row) => {
        const { usi, book, rank, read } = row;
        const isBest = usi === best;
        const open = book !== null && opened.includes(usi);
        // 取り消した手は行だけが残り、先を調べた結果は、足してあったときの物。
        const ahead =
            book === null ? undefined : ((open ? wholeOf(usi) : undefined) ?? aheadOf(usi));
        const shows = open && ahead && ahead.end !== "limit" && ahead.replies.length > 0;
        const whole = shows ? placeOf(ahead) : undefined;
        return {
            key: usi,
            height: size.row + (whole?.height ?? 0),
            node: () => (
                <BookCandidateRow
                    size={size}
                    position={position}
                    ply={ply}
                    previousMove={previousMove}
                    move={book ?? { usi, value: lands(usi), origin: null }}
                    rank={rank}
                    best={isBest}
                    ahead={ahead}
                    open={open}
                    whole={whole}
                    next={usi === next}
                    played={usi === played}
                    looked={usi === looked}
                    read={waits && { score: read?.score ?? null, waits: waits.includes(usi) }}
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

/**
 * 列の名前。`reads` は、検討の値も並べている間、`reading` は、まだ読んでいる間。候補手 `moves` が無ければ、どの行にも
 * 続きが無い。
 */
export const columnNames = (moves: readonly unknown[], reads: boolean, reading: boolean) => ({
    value: reads ? t("bookPage.analyze.book") : t("bookPage.tree.value"),
    read: reads
        ? t(reading ? "bookPage.analyze.reading" : "bookPage.analyze.readValue")
        : undefined,
    ahead:
        moves.length === 0
            ? undefined
            : reads
              ? t("bookPage.analyze.ahead")
              : t("bookPage.moves.ahead"),
});
