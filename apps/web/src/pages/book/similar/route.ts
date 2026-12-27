import type { BookRoute, OpenBook } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import type { MoveDisplayNotation } from "@shogi/ui/notation/moveDisplay";
import { walkLine } from "../positions";
import { lineEnd } from "../view";
import type { BookViewer } from "../viewer/context";
import { moveNameAt } from "../viewer/values";

/** 手順の終わりの手数と、そこへ進んだ手。先後が逆に載っていれば、そのことも書く。 */
export function routeTitle({ line, mirrored }: BookRoute, notation: MoveDisplayNotation): string {
    const points = walkLine(line);
    const move = moveNameAt(points, points.length - 1, notation) || t("bookPage.viewer.start");
    const title = `${t("bookPage.viewer.ply", { n: lineEnd(line) })} ${move}`;
    return mirrored ? t("bookPage.similar.mirrored", { title }) : title;
}

/** 見つかった局面を、定跡の中の手順で開く。 */
export function openRoute(
    { open, flip }: BookViewer["actions"],
    { line, mirrored }: BookRoute,
): void {
    open(line, "book", { ply: lineEnd(line) });
    // 先後が逆に載っていた局面は、盤も回して、探した盤と同じ絵で見せる。
    if (mirrored) flip();
}

/** 定跡の局面を、定跡の中の手順で開く。 */
export async function openInBook(
    book: OpenBook,
    actions: BookViewer["actions"],
    sfen: string,
): Promise<void> {
    const route = await book.route(sfen).catch(() => null);
    if (route) openRoute(actions, route);
    else actions.notify({ message: t("bookPage.place.failed") });
}
