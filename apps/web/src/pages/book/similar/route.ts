import type { BookRoute } from "@shogi/book-client";
import { t } from "@shogi/i18n";
import type { MoveDisplayNotation } from "@shogi/ui/notation/moveDisplay";
import { walkLine } from "../positions";
import { type LineOrigin, lineEnd } from "../view";
import type { BookViewer } from "../viewer/context";
import { moveNameAt } from "../viewer/values";

/** 手順の終わりの手数と、そこへ進んだ手。先後が逆に載っていれば、そのことも書く。 */
export function routeTitle({ line, mirrored }: BookRoute, notation: MoveDisplayNotation): string {
    const points = walkLine(line);
    const move = moveNameAt(points, points.length - 1, notation) || t("bookPage.viewer.start");
    const title = `${t("bookPage.viewer.ply", { n: lineEnd(line) })} ${move}`;
    return mirrored ? t("bookPage.similar.mirrored", { title }) : title;
}

/** 見つかった局面を、定跡の中の手順で開く。渡された盤から探したので、URL に手順を書かない。 */
export function openRoute(
    { actions, view }: Pick<BookViewer, "actions" | "view">,
    { line, mirrored }: BookRoute,
    from: LineOrigin,
): void {
    actions.open(line, from, {
        ply: lineEnd(line),
        given: true,
        // 先後が逆に載っていた局面は、盤も回して、探した盤と同じ絵で見せる。
        flipped: view.flipped !== mirrored,
    });
}

/** 定跡の局面を、定跡の中の手順で開く。`isWanted` は、手順が届いたときに、まだ開いてよいか。 */
export async function openInBook(
    viewer: Pick<BookViewer, "actions" | "view" | "book">,
    sfen: string,
    from: LineOrigin,
    isWanted: () => boolean,
): Promise<void> {
    const route = await viewer.book.route(sfen).catch(() => null);
    if (!isWanted()) return;
    if (route) return openRoute(viewer, route, from);
    // 定跡を読めなくなったことは、欄の側が知らせる。
    if (viewer.book.getState().failure) return;
    viewer.actions.notify({ message: t("bookPage.place.failed") });
}
