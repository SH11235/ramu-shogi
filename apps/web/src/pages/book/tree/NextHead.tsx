import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { rem } from "../layout";
import { useBookViewer, type ViewerPosition } from "../viewer/context";
import { moveNameAt } from "../viewer/values";
import { ColumnHead } from "./ColumnHead";

/** 次の候補の列の見出し。いまの手と、その次の手数。 */
export function NextHead({ at, height }: { at: ViewerPosition; height: number }) {
    const { line } = useBookViewer();
    const notation = useMoveDisplayNotation();
    const index = at.ply - line[0].ply;
    // 次の局面が届くまでは、前の局面の候補が残っている。
    const isOnLine = line.at(index)?.sfen === at.sfen;
    const { turn } = at.position;
    return (
        <div className="border-b border-border bg-wafuu-washi" style={{ height: rem(height) }}>
            <ColumnHead
                parent={isOnLine && index > 0 ? moveNameAt(line, index, notation, true) : null}
                ply={at.ply + 1}
                room={Number.POSITIVE_INFINITY}
                className="gap-1 ps-3"
            >
                <span
                    aria-hidden="true"
                    className={turn === "sente" ? "text-wafuu-shu" : "text-wafuu-ai"}
                >
                    {turn === "sente" ? "☗" : "☖"}
                </span>
            </ColumnHead>
        </div>
    );
}
