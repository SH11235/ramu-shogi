import type { Square } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import {
    formatBookMove,
    type MoveDisplayNotation,
    squareLabel,
    withTurnMark,
} from "@shogi/ui/notation/moveDisplay";
import { useEffect, useEffectEvent } from "react";
import { lineEnd } from "../view";
import { type BookViewer, useBookViewer, type ViewerPosition } from "../viewer/context";
import { moveNameAt } from "../viewer/values";
import { type Conclusion, concludeRecord } from "./conclusion";
import { recordEnd } from "./receive";

/** 棋譜の結論。棋譜の手順の上にいなければ undefined、まだ決まらなければ null。 */
export function useConclusion(): Conclusion | null | undefined {
    const { view, line } = useBookViewer();
    const end = recordEnd(view);
    if (end === null) return undefined;
    return concludeRecord(
        line.filter(({ ply }) => ply <= end),
        view.opened.cut,
    );
}

/** 途中で止めた手の名前。`line` は、その手前までの棋譜。書き方を読めなければ空。 */
export function cutMoveName(
    { view, line }: Pick<BookViewer, "view" | "line">,
    notation: MoveDisplayNotation,
): string {
    const { cut, line: record } = view.opened;
    const last = line.at(record.moves.length);
    if (!cut?.usi || !last) return "";
    const { turn, board } = last.position;
    const [from, to] = [cut.usi.slice(0, 2), cut.usi.slice(2, 4)];
    // 駒の無い升から動かす手には駒の名前が無く、棋譜の書き方にすると USI のまま出る。
    const isEmpty = board[from as Square] === null;
    const move = isEmpty
        ? `${squareLabel(notation, from)} → ${squareLabel(notation, to)}`
        : formatBookMove(last.position, cut.usi, notation);
    return withTurnMark(turn, move);
}

const cutText = (
    viewer: Pick<BookViewer, "view" | "line">,
    n: number,
    notation: MoveDisplayNotation,
) => {
    const move = cutMoveName(viewer, notation);
    const m = n - 1;
    return move
        ? t("bookPage.record.illegal", { n, move, m })
        : t("bookPage.record.unreadable", { n, m });
};

/** 途中で止めたことを知らせた棋譜の印。戻る・進むで同じ棋譜へ来ても、もう一度は出さない。 */
const told = new Set<string>();

/** 棋譜を途中で止めていて、欄の結論がほかのことを書いているとき、止めたことを 1 度だけ知らせる。 */
export function useCutNotice() {
    const viewer = useBookViewer();
    const { view, actions } = viewer;
    const notation = useMoveDisplayNotation();
    const conclusion = useConclusion();
    const { cut, given, line } = view.opened;
    const mark = cut && conclusion && conclusion.kind !== "cut" ? given : null;
    const tell = useEffectEvent((id: string) => {
        if (told.has(id)) return;
        told.add(id);
        actions.notify({ message: cutText(viewer, lineEnd(line) + 1, notation) });
    });
    useEffect(() => {
        if (mark) tell(mark);
    }, [mark]);
}

export function conclusionText(
    conclusion: Conclusion,
    viewer: { view: BookViewer["view"]; line: readonly ViewerPosition[] },
    notation: MoveDisplayNotation,
): string {
    switch (conclusion.kind) {
        case "left":
        case "ended": {
            const { kind, ply: n } = conclusion;
            const move = moveNameAt(viewer.line, n - viewer.line[0].ply, notation);
            return kind === "left"
                ? t("bookPage.record.left", { n, move })
                : t("bookPage.record.ended", { n, move });
        }
        case "throughout":
            return t("bookPage.record.throughout");
        case "returned":
            return t("bookPage.record.returned");
        case "unknown":
            return t("bookPage.record.unknown");
        case "cut":
            return cutText(viewer, conclusion.ply, notation);
    }
}
