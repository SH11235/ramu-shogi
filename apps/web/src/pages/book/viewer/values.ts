import { t } from "@shogi/i18n";
import {
    formatBookMove,
    type MoveDisplayNotation,
    withTurnMark,
} from "@shogi/ui/notation/moveDisplay";
import type { LinePoint } from "../positions";
import { type BookRoute, type LineOrigin, startsLoose } from "../view";
import type { BookViewer } from "./context";

/** 向きの分かる評価値。 */
export const signed = (value: number) => (value > 0 ? `+${value}` : `${value}`);

/** 局面 `sfen` の手 `usi` を表す、1 つの文字列。 */
export const moveKey = (sfen: string, usi: string) => `${sfen} ${usi}`;

/** 盤を差し替える欄が出ているか。画像は履歴に残らないので、戻る・進むで `view` だけが画像になることがある。 */
export const editsBoard = ({ view, image }: Pick<BookViewer, "view" | "image">) =>
    view.panel === "place" || (view.panel === "image" && image !== null);

/**
 * その局面へ進んだ手。開始局面は空。`same` なら、棋譜の行と同じく、前の手の升へ動く手を「同歩」と書く。
 */
export function moveNameAt(
    line: readonly LinePoint[],
    index: number,
    notation: MoveDisplayNotation,
    same = false,
): string {
    const { move } = line[index];
    if (move === null || index === 0) return "";
    const { position, move: previous } = line[index - 1];
    const name = formatBookMove(position, move, notation, same ? previous : null);
    return withTurnMark(position.turn, name);
}

type FoundOrigin = Exclude<LineOrigin, "book" | "kifu">;

/** 手順でなく局面から開いたものの名前。 */
export function originName(from: FoundOrigin): string {
    const names = {
        similar: t("bookPage.line.similar"),
        image: t("bookPage.viewer.pictured"),
        placed: t("bookPage.viewer.placed"),
        pasted: t("bookPage.viewer.pasted"),
    };
    return names[from];
}

/** 手順の欄の題。局面だけを渡されて開いた手順は、定跡の中の一例で、利用者の棋譜ではない。 */
export function lineTitle(route: Pick<BookRoute, "line" | "from">) {
    const given = ["image", "placed", "pasted"].includes(route.from);
    return given && !startsLoose(route)
        ? { title: t("bookPage.line.bookTitle"), short: t("bookPage.line.bookShort") }
        : { title: t("bookPage.line.title"), short: t("bookPage.line.title") };
}

/** 手順の始まりの局面。手の代わりに、どんな局面かを書く。 */
export const startName = (route: Pick<BookRoute, "line" | "from">): string =>
    startsLoose(route) ? originName(route.from as FoundOrigin) : t("bookPage.viewer.start");
