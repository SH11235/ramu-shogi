import { applyCsaMoveStrict, CsaParseError, formatCsaMove, type Square } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { moveReason } from "@shogi/ui/components/shogi-match/utils/csaParseErrorText";
import {
    formatBookMove,
    type MoveDisplayNotation,
    squareLabel,
    withTurnMark,
} from "@shogi/ui/notation/moveDisplay";
import { useEffect, useEffectEvent, useState } from "react";
import { lineEnd } from "../view";
import { type BookViewer, useBookViewer, type ViewerPosition } from "../viewer/context";
import { moveNameAt } from "../viewer/values";
import { type Conclusion, concludeRecord } from "./conclusion";
import { recordEnd } from "./receive";

/** 渡された棋譜の結論。 */
export interface RecordOutcome {
    given: string | null;
    /** まだ決まらなければ null。 */
    conclusion: Conclusion | null;
    /** 結論を出したときの、棋譜の各局面。 */
    line: readonly ViewerPosition[];
    /** 棋譜から分かれた手順を見ている。棋譜の先の局面は引かれなくなるので、控えておいた結論を出す。 */
    away: boolean;
}

/** 棋譜を開いていて、結論が分かっているか調べている間だけ返す。 */
export function useRecordOutcome(
    view: BookViewer["view"],
    line: readonly ViewerPosition[],
): RecordOutcome | null {
    const [kept, setKept] = useState<RecordOutcome | null>(null);
    const { given, from, cut } = view.opened;
    if (from !== "kifu") return null;
    const known = kept?.given === given ? kept : null;
    const end = recordEnd(view);
    if (end === null) return known && { ...known, away: true };
    const record = line.filter(({ ply }) => ply <= end);
    const latest = concludeRecord(record, cut);
    if (!latest) return known ?? { given, conclusion: null, line, away: false };
    if (JSON.stringify(known?.conclusion) === JSON.stringify(latest)) return known;
    const outcome = { given, conclusion: latest, line, away: false };
    setKept(outcome);
    return outcome;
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

/** 途中で止めた手が反則になる理由。`二歩です` など。分からなければ空。 */
export function cutReason({ view, line }: Pick<BookViewer, "view" | "line">): string {
    const { cut, line: record } = view.opened;
    const last = line.at(record.moves.length);
    if (!cut?.usi || !last) return "";
    const { board, turn } = last.position;
    try {
        applyCsaMoveStrict(formatCsaMove(cut.usi, board, turn), last.position);
        return "";
    } catch (error) {
        const issue = error instanceof CsaParseError ? error.issue : null;
        return issue?.code === "illegalMove" ? moveReason(issue.reason) : "";
    }
}

/** 途中で止めたことを知らせた棋譜の印。戻る・進むで同じ棋譜へ来ても、もう一度は出さない。 */
const told = new Set<string>();

/** 棋譜を途中で止めていて、欄の結論がほかのことを書いているとき、止めたことを 1 度だけ知らせる。 */
export function useCutNotice() {
    const viewer = useBookViewer();
    const { view, actions } = viewer;
    const notation = useMoveDisplayNotation();
    const { cut, given, line } = view.opened;
    const { conclusion } = viewer.record ?? {};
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

/** 途中で外れた手を、手数で並べて書く数の上限。 */
const NAMED_STRAYS = 3;

function straysText(strays: readonly number[]): string {
    const n = strays.length;
    if (n > NAMED_STRAYS) return t("bookPage.record.straysMany", { n });
    return t("bookPage.record.strays", { n, plies: strays.join(t("bookPage.record.comma")) });
}

/** 途中で一度外れた手のこと。結論の下に、小さく添える。 */
export const straysNote = (conclusion: Conclusion): string | null =>
    conclusion.kind === "left" && conclusion.strays.length > 0
        ? t("bookPage.record.alsoStrays", { strays: straysText(conclusion.strays) })
        : null;

export function conclusionText(
    conclusion: Conclusion,
    { view, line }: Pick<BookViewer, "view" | "line">,
    notation: MoveDisplayNotation,
): string {
    switch (conclusion.kind) {
        case "left": {
            const { ply: n } = conclusion;
            const move = moveNameAt(line, n - line[0].ply, notation, true);
            return t("bookPage.record.left", { n, move });
        }
        case "throughout":
            return t("bookPage.record.throughout");
        case "returned":
            return t("bookPage.record.returned", { strays: straysText(conclusion.strays) });
        case "unknown":
            return t("bookPage.record.unknown");
        case "cut":
            return cutText({ view, line }, conclusion.ply, notation);
    }
}
