import type { BookSource, OpenBook, RecentBook } from "@shogi/book-client";
import { SAMPLE_ID } from "../sample";

/** 定跡を開いた後に知らせること。 */
export interface AfterOpen {
    /** 前に開いた定跡のファイルを選び直したのに、違う定跡だった。 */
    different: boolean;
    /** 引き継げる、前の定跡の足した手。 */
    inherit: { from: string; moves: number } | null;
    /** 書き出した定跡へ写せずに、元の定跡 `from` に残った、足した手の数。 */
    left: { from: string; moves: number } | null;
    /** 次も開けるように、ブラウザに残すかを尋ねる。初めて開いたときだけ。 */
    offersStore: boolean;
    /** 定跡を開く前に棋譜や画像を渡されていたとき。 */
    given: { message: string | null; image: File | null } | null;
}

/** `recent` は、開く前の一覧。 */
export function afterOpen(
    source: BookSource,
    recent: readonly RecentBook[],
    book: Pick<OpenBook, "id" | "reopenable">,
    given: AfterOpen["given"] = null,
    left: AfterOpen["left"] = null,
): AfterOpen {
    const asked = source.kind === "recent" ? recent.find(({ id }) => id === source.id) : undefined;
    const different = asked !== undefined && asked.id !== book.id;
    return {
        different,
        inherit:
            different && asked.addedMoves > 0 ? { from: asked.id, moves: asked.addedMoves } : null,
        left,
        offersStore:
            !book.reopenable && book.id !== SAMPLE_ID && !recent.some(({ id }) => id === book.id),
        given,
    };
}
