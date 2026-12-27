import { t } from "@shogi/i18n";
import { BookBestRead } from "@shogi/ui/components/book/BookCandidate";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { formatBookMove, withTurnMark } from "@shogi/ui/notation/moveDisplay";
import type { MoveTable } from "../moves/useMoveTable";
import { useBookViewer } from "../viewer/context";

/** 今の読みで最善の手。まだ読めていなければ出さない。押すと、その手へ進む。 */
export function BestRead({ table }: { table: Pick<MoveTable, "at" | "best" | "reading"> }) {
    const { loading, actions } = useBookViewer();
    const { at, best: first, reading } = table;
    const notation = useMoveDisplayNotation();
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
            onSelect={() => !loading && actions.choose(best.usi)}
        />
    );
}
