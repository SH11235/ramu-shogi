import type { BookSource, OpenBook, RecentBook } from "@shogi/book-client";
import { SAMPLE_ID } from "../sample";

/** 定跡を開いた後に知らせること。 */
export interface AfterOpen {
    /** 前に開いた定跡のファイルを選び直したのに、違う定跡だった。 */
    different: boolean;
    /** 引き継げる、前の定跡か、同じ名前の定跡の足した手。 */
    inherit: { from: string; moves: number } | null;
    /** 書き出した定跡へ写せずに、元の定跡 `from` に残った、足した手の数。 */
    left: { from: string; moves: number } | null;
    /** ブラウザに残せずに開いた、切り出した定跡。ファイルに保存しなければ、閉じると無くなる。 */
    unstored: File | null;
    /** 次も開けるように、ブラウザに残すかを尋ねる。初めて開いたときと、残してあった写しが無くなったときだけ。 */
    offersStore: boolean;
    /** 定跡を開く前に棋譜や画像を渡されていたとき。 */
    given: { message: string | null; image: File | null } | null;
}

interface OpenedFrom extends Partial<Pick<AfterOpen, "given" | "left">> {
    /** この画面で書き出したか切り出したファイル。 */
    made?: boolean;
}

/** `recent` は、開く前の一覧。 */
export function afterOpen(
    source: BookSource,
    recent: readonly RecentBook[],
    book: Pick<OpenBook, "id" | "name" | "reopenable">,
    { given = null, left = null, made = false }: OpenedFrom = {},
): AfterOpen {
    const asked = source.kind === "recent" ? recent.find(({ id }) => id === source.id) : undefined;
    const different = asked !== undefined && asked.id !== book.id;
    const before = recent.find(({ id }) => id === book.id);
    const isNew = source.kind === "file" && !before && !made;
    const previous = isNew
        ? recent.find(({ name, addedMoves }) => name === book.name && addedMoves > 0)
        : different && asked.addedMoves > 0
          ? asked
          : undefined;
    const unstored = source.kind === "file" && made && !book.reopenable ? source.file : null;
    return {
        different,
        inherit: previous ? { from: previous.id, moves: previous.addedMoves } : null,
        left,
        unstored,
        offersStore:
            !book.reopenable &&
            !unstored &&
            book.id !== SAMPLE_ID &&
            (before === undefined || before.stored),
        given,
    };
}
