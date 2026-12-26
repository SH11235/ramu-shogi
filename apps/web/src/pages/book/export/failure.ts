import { type BookErrorCode, type ExportEstimate, isBookError } from "@shogi/book-client";
import type { SimpleMessageId } from "@shogi/i18n";

export interface ExportFailure {
    /** `unfinished` は、前に開いたときの書き出しが終わらないまま閉じられた。 */
    code: BookErrorCode | "unfinished";
    /** `mutualCheck` のとき、循環の中の 1 局面。 */
    position?: string;
}

/** 失敗の後の次の一手。 */
export type ExportRecovery =
    /** ほかの作る場所を選んだ状態にする。 */
    "elsewhere" | "showPosition" | "showAdded" | "chooseAgain" | "again";

interface FailureView {
    text: SimpleMessageId;
    recovery: ExportRecovery;
    /** 文に添える、足りなかったものの必要な量。 */
    needs?: "memoryBytes" | "storageBytes";
}

const MEMORY: FailureView = {
    text: "bookPage.export.failure.memory",
    recovery: "elsewhere",
    needs: "memoryBytes",
};
const UNREADABLE: FailureView = {
    text: "bookPage.export.failure.unreadable",
    recovery: "chooseAgain",
};
const UNFINISHED: FailureView = {
    text: "bookPage.export.failure.unfinished",
    recovery: "again",
};

const FAILURES: Partial<Record<ExportFailure["code"], FailureView>> = {
    tooLittleMemory: MEMORY,
    tooLarge: { ...MEMORY, text: "bookPage.export.failure.tooLarge" },
    tooLittleStorage: {
        text: "bookPage.export.failure.storage",
        recovery: "elsewhere",
        needs: "storageBytes",
    },
    noOpfs: { text: "bookPage.export.failure.unsupported", recovery: "elsewhere" },
    mutualCheck: { text: "bookPage.export.failure.mutualCheck", recovery: "showPosition" },
    outOfRange: { text: "bookPage.export.failure.outOfRange", recovery: "showAdded" },
    gone: UNREADABLE,
    permission: UNREADABLE,
    notBook: UNREADABLE,
    truncated: UNREADABLE,
    unsorted: UNREADABLE,
};

export const failureView = ({ code }: ExportFailure): FailureView => FAILURES[code] ?? UNFINISHED;

export function failureOf(error: unknown): ExportFailure {
    if (!isBookError(error)) return { code: "crashed" };
    const { code, position } = error;
    return position === undefined ? { code } : { code, position };
}

/** 書き出しを始めなくても、このブラウザではできないと分かっている理由。 */
export const blockedFailure = (estimate: ExportEstimate | null): ExportFailure | null =>
    estimate?.blocked ? { code: estimate.blocked } : null;
