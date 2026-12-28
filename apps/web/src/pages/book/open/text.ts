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
import { isJustOpened, isSampleOpening, SAMPLE_ID, type SampleOpening } from "../sample";
import { type BookView, isLine, searchedFrom, startsLoose } from "../view";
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

/** 訳した文を、差し込む所で分けるための印。 */
const BREAK = "\n";

/** 見ているものの名前。対局者 2 人の名前は、別々に縮められるように分ける。 */
function viewNameParts({ from, opened }: BookView, book: NamedBook): string[] {
    if (from !== "book" && from !== "kifu") return [originName(from)];
    const { names, opening } = opened;
    if (opened.from === "kifu") {
        if (!names) return [t("bookPage.viewer.record")];
        const sente = `${names[0] || t("common.senteLabel")}${BREAK}`;
        const gote = names[1] || t("common.goteLabel");
        return t("bookPage.viewer.versus", { sente, gote }).split(BREAK);
    }
    if (isSampleOpening(opening)) return [openingName(opening)];
    return [book.id === SAMPLE_ID ? openingName() : bookName(book)];
}

/** 見ているものの名前。渡された棋譜は対局者、見本は戦型、手元の定跡はファイルの名前で呼ぶ。 */
export const viewName = (view: BookView, book: NamedBook) => viewNameParts(view, book).join("");

/**
 * 前に見ていた所の名前。似た局面は、それを探した棋譜か戦型の名前で呼ぶ。手順の残っていない前の版の記録は、
 * 定跡の名前で呼ぶ。
 */
export function placeName(place: SeenPlace | null, book: NamedBook): string[] {
    const seen = place && seenView(place, book.id);
    if (!seen) return [bookName(book)];
    const view = searchedFrom(seen);
    const { from, names, line } = view.opened;
    // 名前の無い棋譜は、同じ名前が並ぶと見分けられないので、長さで呼ぶ。
    return from === "kifu" && !names
        ? [t("bookPage.open.record", { n: line.moves.length })]
        : viewNameParts(view, book);
}

/** 手順の始まりにいた所の、手の代わりに書く言葉。局面から始めた手順の始まりは、平手の初めの形ではない。 */
export function startText(place: SeenPlace, book: NamedBook): string {
    const view = seenView(place, book.id);
    if (!view || !startsLoose(view)) return t("bookPage.viewer.start");
    if (view.from === "similar") return t("bookPage.line.similar");
    return view.ply % 2 === 0 ? t("bookPage.image.sente") : t("bookPage.image.gote");
}

/** 前に開いた定跡の名前。見本はどれも同じなので、見ていた所で呼ぶ。 */
export const recentName = (book: Pick<RecentBook, "id" | "name" | "last">) =>
    book.id === SAMPLE_ID ? placeName(book.last, book) : [bookName(book)];

/** ブラウザに残した定跡を、ファイルに保存するときの名前。見本は、取得するときだけ圧縮されている。 */
export const bookFileName = ({ id, name }: Pick<RecentBook, "id" | "name">) =>
    id === SAMPLE_ID ? name.replace(/\.gz$/, "") : name;

/** 「続きから」に並べる所なら、そこから続ける画面。 */
export function listedView(place: SeenPlace, book: Pick<RecentBook, "id">): BookView | null {
    const view = seenView(place, book.id);
    return view && !isJustOpened(view) ? view : null;
}

/** 同じ所か。同じ棋譜でも、別のタブで見直した後なら違う。 */
export const isSamePlace = (a: SeenPlace | null, b: SeenPlace | null) =>
    a?.id === b?.id && a?.seenAt === b?.seenAt;

/** 定跡の札に出した `shown` のほかに、この定跡で見ていた棋譜や局面。定跡の記録を消すと、一緒に消える。 */
export const otherPlaces = (book: RecentBook, shown: SeenPlace | null): SeenPlace[] =>
    [book.last, ...book.earlier].flatMap((place) =>
        place?.id && !isSamePlace(place, shown) && listedView(place, book) ? place : [],
    );

/** 最後に見ていた局面。`text` は、手数と手の名前に分ける。初めの局面なら空。 */
export function lastPoint(
    last: RecentBook["last"],
    notation: MoveDisplayNotation,
): { point: LinePoint; text: string[] } | null {
    if (!last || !isLine(last.line)) return null;
    const points = walkLine(last.line);
    const index = Math.max(0, Math.min(last.ply - last.line.startPly, points.length - 1));
    const { ply, move } = points[index];
    if (move === null) return { point: points[index], text: [] };
    const { position } = points[index - 1];
    const name = withTurnMark(position.turn, formatBookMove(position, move, notation));
    const text = t("bookPage.open.lastMove", { n: ply, move: `${BREAK}${name}` }).split(BREAK);
    return { point: points[index], text };
}
