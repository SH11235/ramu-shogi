import type { RecentBook, SeenPlace } from "@shogi/book-client";
import { formatNumber, t } from "@shogi/i18n";
import {
    formatBookMove,
    type MoveDisplayNotation,
    withTurnMark,
} from "@shogi/ui/notation/moveDisplay";
import { seenView } from "../link";
import type { LinePoint } from "../positions";
import { walkLine } from "../positions";
import { isSampleOpening, SAMPLE_ID, type SampleOpening } from "../sample";
import { type BookView, isLine } from "../view";
import { originName } from "../viewer/values";

/** `12万局面`。 */
export const positionsText = (positions: number) =>
    t("bookPage.open.positions", {
        count: positions,
        n: formatNumber(positions, { notation: "compact", useGrouping: true }),
    });

/** 画面に出す定跡の名前。手元の定跡は、ファイルの名前から種類を除いたもの。 */
export const bookName = ({ id, name }: Pick<RecentBook, "id" | "name">) =>
    id === SAMPLE_ID ? t("bookPage.open.sample") : name.replace(/\.(ybb|db)$/i, "") || name;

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

type NamedBook = Pick<RecentBook, "id" | "name">;

/** 見ているものの名前。渡された棋譜は対局者、見本は戦型、手元の定跡はファイルの名前で呼ぶ。 */
export function viewName({ from, opened }: BookView, book: NamedBook): string {
    if (from !== "book" && from !== "kifu") return originName(from);
    const { names, opening } = opened;
    if (opened.from === "kifu") {
        return names
            ? t("bookPage.viewer.versus", {
                  sente: names[0] || t("common.senteLabel"),
                  gote: names[1] || t("common.goteLabel"),
              })
            : t("bookPage.viewer.record");
    }
    if (book.id !== SAMPLE_ID) return bookName(book);
    return openingName(isSampleOpening(opening) ? opening : undefined);
}

/** 前に見ていた所の名前。手順の残っていない前の版の記録は、定跡の名前で呼ぶ。 */
export function placeName(place: SeenPlace | null, book: NamedBook): string {
    const view = place && seenView(place, book.id);
    return view ? viewName(view, book) : bookName(book);
}

/** 前に開いた定跡の名前。見本はどれも同じなので、見ていた所で呼ぶ。 */
export const recentName = (book: Pick<RecentBook, "id" | "name" | "last">) =>
    book.id === SAMPLE_ID ? placeName(book.last, book) : bookName(book);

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
