import {
    STUDY_API_RATE_LIMITED,
    STUDY_LIMITS,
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

/** 保存先によって異なる、上限の案内。 */
const WEB_LIMIT_MESSAGE: Record<string, SimpleMessageId> = {
    commentBytes: "studiesPage.detail.commentTooLongError",
    nodesPerStudy: "studiesPage.detail.nodeLimitError",
    lineLength: "studiesPage.detail.moveLimitError",
    layersPerStudy: "studiesPage.detail.analysisSettingsLimitError",
    titleLength: "studiesPage.detail.titleLimitError",
    treeBytes: "studiesPage.detail.recordTooLargeError",
    aliasesPerLayer: "studiesPage.detail.modelSettingsLimitError",
    layerResultsBytes: "studiesPage.detail.analysisResultsLimitError",
};

const DESKTOP_LIMIT_MESSAGE: Record<string, SimpleMessageId> = {
    commentBytes: "desktop.study.limit.commentBytes",
    nodesPerStudy: "desktop.study.limit.nodesPerStudy",
    lineLength: "desktop.study.limit.lineLength",
    titleLength: "desktop.study.limit.titleLength",
    treeBytes: "desktop.study.limit.treeBytes",
    layerResultsBytes: "desktop.study.limit.layerResultsBytes",
};

/** 変更を保存できなかった理由を、画面ごとの既存の案内で伝える。 */
export function describeStudyOpError(error: unknown, surface: "web" | "desktop"): string {
    const fields = error !== null && typeof error === "object" ? error : {};
    const limit = "limit" in fields ? fields.limit : undefined;
    if (surface === "desktop" && limit === "layersPerStudy") {
        return t("desktop.study.limit.layersPerStudy", { count: STUDY_LIMITS.layersPerStudy });
    }
    const limitMessage = surface === "web" ? WEB_LIMIT_MESSAGE : DESKTOP_LIMIT_MESSAGE;
    if (typeof limit === "string" && Object.hasOwn(limitMessage, limit)) {
        return t(limitMessage[limit]);
    }
    if (surface === "web" && "code" in fields && fields.code === "not_found") {
        return t("studiesPage.detail.savePermissionError");
    }
    const detail = studyErrorText(error);
    return surface === "web"
        ? t("studiesPage.detail.saveError", { detail })
        : t("desktop.study.saveError", { detail });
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
