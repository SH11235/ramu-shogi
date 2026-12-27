import {
    type BookErrorCode,
    type ExportEstimate,
    type ExportNeeds,
    isBookError,
} from "@shogi/book-client";
import type { SimpleMessageId } from "@shogi/i18n";
import { isOutdated } from "../outdated";

export interface ExportFailure {
    /**
     * `unfinished` は、前に開いたときの書き出しが終わらないまま閉じられた。
     * `outdated` は、版が替わり、書き出しに使うものを取れない。
     */
    code: BookErrorCode | "unfinished" | "outdated";
    /** `mutualCheck` のとき、循環の中の 1 局面。 */
    position?: string;
    /** 足りなかったとき、その時点の範囲で要った量。途中で解く範囲が広がると、始める前の見込みより多い。 */
    needed?: ExportNeeds;
}

/** 失敗の後の次の一手。 */
export type ExportRecovery =
    /** このブラウザでは作れないので、ほかの所で作る。 */
    | "elsewhere"
    /** 原因の局面か、分からなければ足した手を見てもらう。 */
    | "showPosition"
    | "chooseAgain"
    | "again"
    | "reload";

interface FailureView {
    text: SimpleMessageId;
    recovery: ExportRecovery;
}

const MEMORY: FailureView = {
    text: "bookPage.export.failure.memory",
    recovery: "elsewhere",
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
    tooLittleStorage: { text: "bookPage.export.failure.storage", recovery: "elsewhere" },
    noOpfs: { text: "bookPage.export.failure.unsupported", recovery: "elsewhere" },
    mutualCheck: { text: "bookPage.export.failure.mutualCheck", recovery: "showPosition" },
    outOfRange: { text: "bookPage.export.failure.outOfRange", recovery: "showPosition" },
    gone: UNREADABLE,
    permission: UNREADABLE,
    notBook: UNREADABLE,
    truncated: UNREADABLE,
    unsorted: UNREADABLE,
    outdated: { text: "bookPage.viewer.outdated", recovery: "reload" },
};

export const failureView = ({ code }: ExportFailure): FailureView => FAILURES[code] ?? UNFINISHED;

export async function failureOf(error: unknown): Promise<ExportFailure> {
    const code = isBookError(error) ? error.code : "crashed";
    if (code === "crashed") return { code: (await isOutdated()) ? "outdated" : code };
    const { position, needed } = isBookError(error) ? error : {};
    return { code, position, needed };
}

/** 書き出しを始めなくても、このブラウザではできないと分かっている理由。 */
export const blockedFailure = (estimate: ExportEstimate | null): ExportFailure | null =>
    estimate?.blocked ? { code: estimate.blocked, needed: estimate } : null;
