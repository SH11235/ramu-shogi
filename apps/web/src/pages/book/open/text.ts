import type { RecentBook } from "@shogi/book-client";
import { formatNumber, t } from "@shogi/i18n";
import {
    formatBookMove,
    type MoveDisplayNotation,
    withTurnMark,
} from "@shogi/ui/notation/moveDisplay";
import type { LinePoint } from "../positions";
import { walkLine } from "../positions";
import { hirateLine, openingOf, SAMPLE_ID, type SampleOpening } from "../sample";
import { isLine } from "../view";

/** `12万局面`。 */
export const positionsText = (positions: number) =>
    t("bookPage.open.positions", {
        count: positions,
        n: formatNumber(positions, { notation: "compact", useGrouping: true }),
    });

export const bookName = ({ id, name }: Pick<RecentBook, "id" | "name">) =>
    id === SAMPLE_ID ? t("bookPage.open.sample") : name;

/** 見本の札と、開いた見本の名前。戦型を決める前の局面は平手と呼ぶ。 */
export function openingName(opening?: SampleOpening): string {
    if (!opening) return t("bookPage.open.opening.hirate");
    const names = {
        kakugawari: t("bookPage.open.opening.kakugawari"),
        aigakari: t("bookPage.open.opening.aigakari"),
        yagura: t("bookPage.open.opening.yagura"),
        yokofudori: t("bookPage.open.opening.yokofudori"),
        shikenbisha: t("bookPage.open.opening.shikenbisha"),
        nakabisha: t("bookPage.open.opening.nakabisha"),
        gangi: t("bookPage.open.opening.gangi"),
    };
    return names[opening];
}

/** 前に開いたものの名前。見本は、見ていた戦型で呼ぶ。 */
export function recentName({ id, name, last }: Pick<RecentBook, "id" | "name" | "last">): string {
    if (id !== SAMPLE_ID) return name;
    if (!last || !isLine(last.line) || last.line.start !== hirateLine().start) {
        return bookName({ id, name });
    }
    return openingName(openingOf(last.line));
}

/** ブラウザに残した定跡を、ファイルに保存するときの名前。見本は、取得するときだけ圧縮されている。 */
export const bookFileName = ({ id, name }: Pick<RecentBook, "id" | "name">) =>
    id === SAMPLE_ID ? name.replace(/\.gz$/, "") : name;

/** 最後に見ていた局面。 */
export function lastPoint(
    last: RecentBook["last"],
    notation: MoveDisplayNotation,
): { point: LinePoint; text: string } | null {
    if (!last || !isLine(last.line)) return null;
    const points = walkLine(last.line);
    const index = Math.max(0, Math.min(last.ply - last.line.startPly, points.length - 1));
    const { ply, move } = points[index];
    if (move === null) return { point: points[index], text: "" };
    const { position } = points[index - 1];
    const text = withTurnMark(position.turn, formatBookMove(position, move, notation));
    return { point: points[index], text: t("bookPage.open.lastMove", { n: ply, move: text }) };
}
