import { formatFileSize } from "@shogi/app-core";
import { isBookError } from "@shogi/book-client";
import { type SimpleMessageId, t } from "@shogi/i18n";

/** できたものを保存できなかった理由。 */
export type SaveFailure =
    /** 保存先の空きが足りない。 */
    | "full"
    /** 保存先に書く許可が無いか、ほかのアプリが使っている。 */
    | "denied"
    /** 保存先のフォルダかディスクが無くなった。 */
    | "missing"
    /** 保存する中身が、ブラウザから消えた。 */
    | "lost"
    | "other";

const DOM_FAILURES: Record<string, SaveFailure> = {
    QuotaExceededError: "full",
    NotAllowedError: "denied",
    SecurityError: "denied",
    NoModificationAllowedError: "denied",
    NotFoundError: "missing",
    InvalidStateError: "missing",
};

const TEXTS: Record<SaveFailure, SimpleMessageId> = {
    full: "bookPage.export.failure.full",
    denied: "bookPage.export.failure.denied",
    missing: "bookPage.export.failure.missing",
    lost: "bookPage.export.failure.lost",
    other: "bookPage.export.failure.notSaved",
};

/** `file` は、書こうとした中身。まだ無ければ null。 */
export async function saveFailureOf(error: unknown, file: File | null): Promise<SaveFailure> {
    // 中身を読めないときも、保存先が無いときと同じ名前の例外が届く。
    const readable = await file
        ?.slice(0, 1)
        .arrayBuffer()
        .then(Boolean, () => false);
    if (readable === false) return "lost";
    if (isBookError(error)) return error.code === "gone" ? "lost" : "other";
    return (error instanceof DOMException && DOM_FAILURES[error.name]) || "other";
}

/** 同じ中身を、ほかの所になら保存できる見込みがある。 */
export const savesElsewhere = (failure: SaveFailure | null) =>
    failure === "full" || failure === "denied" || failure === "missing";

export function saveFailureText(failure: SaveFailure, bytes?: number): string {
    const text = t(TEXTS[failure]);
    if (failure !== "full" || bytes === undefined) return text;
    return `${text} ${t("bookPage.export.failure.needs", { size: formatFileSize(bytes) })}`;
}
