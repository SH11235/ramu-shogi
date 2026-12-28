import { applyCsaMoveStrict, CsaParseError, formatCsaMove, type Square } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { moveReason } from "@shogi/ui/components/shogi-match/utils/csaParseErrorText";
import {
    formatBookMove,
    type MoveDisplayNotation,
    squareLabel,
    withTurnMark,
} from "@shogi/ui/notation/moveDisplay";
import { useState } from "react";
import type { Departure } from "../similar/outside";
import { lineEnd } from "../view";
import type { BookViewer, ViewerPosition } from "../viewer/context";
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

/** 途中で止めた棋譜。`line` は、その手前までの各局面。 */
interface CutRecord {
    view: { opened: Pick<BookViewer["view"]["opened"], "line" | "cut"> };
    line: readonly Pick<ViewerPosition, "position">[];
}

/** 途中で止めた手の名前。書き方を読めなければ空。 */
function cutMoveName({ view, line }: CutRecord, notation: MoveDisplayNotation): string {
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

/** 途中で止めた手。 */
export const cutText = (viewer: CutRecord, n: number, notation: MoveDisplayNotation) => {
    const move = cutMoveName(viewer, notation);
    if (move) return t("bookPage.line.illegal", { n, move });
    const text = viewer.view.opened.cut?.written;
    return text
        ? t("bookPage.line.unreadableMove", { n, text })
        : t("bookPage.line.unreadable", { n });
};

/** 途中で止めた手で止まる理由。`二歩です` など。分からなければ空。 */
export function cutReason({ view, line }: Pick<BookViewer, "view" | "line">): string {
    const { cut, line: record } = view.opened;
    if (cut?.written) return t("bookPage.line.unreadableReason");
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

/** 結論の下に、小さく添えること。途中で止めたことか、また定跡の局面に戻ること。 */
export function conclusionNote(
    conclusion: Conclusion,
    viewer: Pick<BookViewer, "view" | "line">,
    notation: MoveDisplayNotation,
): string | null {
    const { cut, line } = viewer.view.opened;
    if (cut && conclusion.kind !== "cut") return cutText(viewer, lineEnd(line) + 1, notation);
    if (conclusion.kind !== "left") return null;
    const [{ until: n }, second] = conclusion.departures;
    // 2 度以上出た棋譜では、出た手を手数で並べるので、戻る所は棋譜の行に任せる。
    return n === null || second ? null : t("bookPage.record.backAt", { n });
}

/**
 * 定跡から外れた所。候補手に無い手を指したのか、定跡の方が終わっていたのかを言い分ける。終わっていた所で
 * 次の手を名指しすると、その手が悪いと読まれる。
 */
export function leaveText(
    { ply, ends, until }: Departure,
    line: BookViewer["line"],
    notation: MoveDisplayNotation,
): string {
    const n = ends ? ply - 1 : ply;
    const move = moveNameAt(line, n - line[0].ply, notation, true);
    if (ends) return t("bookPage.record.until", { n, move });
    // 後で定跡に戻るなら、ここから先が全部無いとは言わない。
    return until === null
        ? t("bookPage.record.left", { n, move })
        : t("bookPage.record.leftOnce", { n, move });
}

/** 結論の 1 行。定跡から 2 度以上出た棋譜では、初めに出た所。 */
export function conclusionText(
    conclusion: Conclusion,
    { view, line }: Pick<BookViewer, "view" | "line">,
    notation: MoveDisplayNotation,
): string {
    switch (conclusion.kind) {
        case "left":
            return leaveText(conclusion.departures[0], line, notation);
        case "throughout":
            return t("bookPage.record.throughout");
        case "unknown":
            return t("bookPage.record.unknown");
        case "cut":
            return cutText({ view, line }, conclusion.ply, notation);
    }
}
