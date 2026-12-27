import type { BookMove } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import {
    type BookAhead,
    BookCandidateRow,
    BookMoreRow,
} from "@shogi/ui/components/book/BookCandidate";
import type { ViewerPosition } from "../viewer/context";
import { candidateLabels } from "./labels";
import type { VirtualRow } from "./VirtualRows";

interface CandidateRowsOptions {
    at: ViewerPosition;
    /** いまの手順で選んでいる手。 */
    next: string | null;
    /** 棋譜で指した手。 */
    played: string | null;
    /** 出す手。残りは「ほか n」にまとめる。 */
    shown: readonly BookMove[];
    height: number;
    ahead: (usi: string) => BookAhead | undefined;
    onSelect: (usi: string) => void;
    onPreview?: (usi: string | null) => void;
    onOpen: () => void;
}

/** 次の手の行。残りがあれば、最後に「ほか n」の行が付く。 */
export function candidateRows({
    at,
    next,
    played,
    shown,
    height,
    ahead,
    onSelect,
    onPreview,
    onOpen,
}: CandidateRowsOptions): VirtualRow[] {
    const labels = candidateLabels();
    const rows: VirtualRow[] = at.moves.flatMap((move, i) =>
        shown.includes(move)
            ? {
                  key: move.usi,
                  height,
                  node: () => (
                      <BookCandidateRow
                          position={at.position}
                          move={move}
                          rank={i + 1}
                          best={i === 0}
                          ahead={ahead(move.usi)}
                          next={move.usi === next}
                          played={move.usi === played}
                          onSelect={onSelect}
                          onPreview={onPreview}
                          labels={labels}
                      />
                  ),
              }
            : [],
    );
    const more = at.moves.length - shown.length;
    if (more > 0) {
        rows.push({
            key: "more",
            height,
            node: () => (
                <BookMoreRow
                    label={t("bookPage.line.moreCount", { n: more })}
                    name={t("bookPage.line.moreAt", { n: at.ply + 1, more })}
                    onOpen={onOpen}
                />
            ),
        });
    }
    return rows;
}
