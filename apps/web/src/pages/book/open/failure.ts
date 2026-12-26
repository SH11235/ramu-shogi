import type { BookErrorCode, BookSource } from "@shogi/book-client";
import { type SimpleMessageId, t } from "@shogi/i18n";

/** 失敗の後の次の一手。 */
export type Recovery = "chooseOther" | "chooseAgain" | "retry" | "reload";
/** `outdated` は、版が替わって、定跡を読む部品を取れなくなったとき。 */
export type OpenFailureCode = BookErrorCode | "outdated";

const FAILURES: Partial<Record<OpenFailureCode, [SimpleMessageId, Recovery]>> = {
    outdated: ["bookPage.viewer.outdated", "reload"],
    notBook: ["bookPage.open.failure.notBook", "chooseOther"],
    truncated: ["bookPage.open.failure.truncated", "chooseOther"],
    unsorted: ["bookPage.open.failure.unsorted", "chooseOther"],
    network: ["bookPage.open.failure.network", "retry"],
    tooLittleMemory: ["bookPage.open.failure.memory", "chooseOther"],
    tooLittleStorage: ["bookPage.open.failure.storage", "retry"],
};

/** 定跡を開けなかった理由の言葉と、次の一手。 */
export function openFailure(
    code: OpenFailureCode,
    source: BookSource["kind"],
): { text: string; recovery: Recovery } {
    const lost = code === "permission" || code === "gone";
    if (lost && source === "recent") {
        return { text: t("bookPage.open.failure.unreadable"), recovery: "chooseAgain" };
    }
    const [text, recovery] = FAILURES[code] ?? [
        "bookPage.open.failure.other",
        // 読めなかったファイルをそのまま開き直しても、同じ所で止まる。
        source === "sample" ? "retry" : "chooseOther",
    ];
    return { text: t(text), recovery };
}
