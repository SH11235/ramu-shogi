import { t } from "@shogi/i18n";
import type { BookViewer } from "../viewer/context";

/** いまの局面から切り出せないと、始める前に分かっている理由。 */
export function cutBlock({
    current,
    failure,
}: Pick<BookViewer, "current" | "failure">): string | null {
    if (failure) return t("bookPage.export.failure.unreadable");
    return current.known === false ? t("bookPage.cut.unknown") : null;
}
