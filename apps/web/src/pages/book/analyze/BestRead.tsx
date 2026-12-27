import { t } from "@shogi/i18n";
import { BookBestRead } from "@shogi/ui/components/book/BookCandidate";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { formatBookMove, withTurnMark } from "@shogi/ui/notation/moveDisplay";
import type { MoveTable } from "../moves/useMoveTable";
import { rankMoves } from "./reading";

/** 今の読みで最善の手。まだ読めていなければ出さない。 */
export function BestRead({ table }: { table: Pick<MoveTable, "at" | "reading"> }) {
    const { at, reading } = table;
    const notation = useMoveDisplayNotation();
    const first = reading && rankMoves(reading).at(0);
    const best = reading?.placed.find(({ usi }) => usi === first);
    if (!best) return null;
    const { position, move } = at;
    return (
        <BookBestRead
            label={t("bookPage.similar.first")}
            turn={position.turn}
            name={withTurnMark(position.turn, formatBookMove(position, best.usi, notation, move))}
            score={best.score}
            mate={t("bookPage.analyze.mate")}
        />
    );
}
