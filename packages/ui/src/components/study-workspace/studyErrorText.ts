import {
    STUDY_API_RATE_LIMITED,
    type StudyErrorIssue,
    type StudyStorageOperation,
    studyErrorIssue,
} from "@shogi/app-core";
import { type SimpleMessageId, t } from "@shogi/i18n";

const OPERATIONS = {
    open: "study.storageError.openOperation",
    read: "study.storageError.readOperation",
    beginWrite: "study.storageError.beginWriteOperation",
    write: "study.storageError.writeOperation",
    list: "study.storageError.listOperation",
} satisfies Record<StudyStorageOperation, SimpleMessageId>;

function describeIssue(issue: StudyErrorIssue): string | undefined {
    switch (issue.code) {
        case "storageQuotaExceeded":
            return t("study.storageError.quotaExceeded");
        case "storageUnsupported":
            return t("study.storageError.unsupported");
        case "storageBlocked":
            return t("study.storageError.blocked");
        case "storageNewerVersion":
            return t("study.storageError.newerVersion");
        case "storageUnavailable":
            return t("study.storageError.unavailable", {
                detail: issue.detail ?? t(OPERATIONS[issue.operation]),
            });
        case "storageFailed":
            return t("study.storageError.failed", {
                detail: issue.detail ?? t(OPERATIONS[issue.operation]),
            });
        case "studyNotFound":
            return t("study.syncError.notFound");
        case "studyMerged":
            return t("study.syncError.merged", { into: issue.into });
        default:
            // 新しい版の study-client が付けた、この画面の知らない理由。
            return undefined;
    }
}

/**
 * 研究ノートの保存・同期の失敗を、表示言語の文にする。理由を持たない例外は `message` のまま返す
 * (ブラウザの例外など、訳せない診断の文)。`Error` でない値は `fallback` (無ければ文字列にした値)。
 */
export function studyErrorText(error: unknown, fallback?: string): string {
    const issue = studyErrorIssue(error);
    const described = issue && describeIssue(issue);
    if (described !== undefined) return described;
    if (error instanceof Error) return error.message;
    return fallback ?? String(error);
}

/**
 * 研究ノート API が返したエラーを、表示言語の文にする。サーバーの `message` が無いときは
 * `fallback` を返す。
 */
export function studyApiErrorText(
    error: { error?: string; message?: string },
    fallback: string,
): string {
    if (error.error === STUDY_API_RATE_LIMITED) return t("study.apiError.rateLimited");
    return error.message || fallback;
}
