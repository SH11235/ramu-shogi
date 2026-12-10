/** ブラウザ内の保存領域で失敗した操作。保存層が理由の詳細を持たないときに、何をしていたかを示す。 */
export type StudyStorageOperation = "open" | "read" | "beginWrite" | "write" | "list";

/**
 * 研究ノートの保存・同期の失敗のうち、利用者に示す理由。文は表示する側が表示言語で作る。
 * `detail` はブラウザや保存層が返した診断の文で、訳さずに添える。
 */
export type StudyErrorIssue =
    | { code: "storageQuotaExceeded" }
    | { code: "storageUnsupported" }
    | { code: "storageBlocked" }
    | { code: "storageNewerVersion" }
    | { code: "storageUnavailable"; operation: StudyStorageOperation; detail?: string }
    | { code: "storageFailed"; operation: StudyStorageOperation; detail?: string }
    | { code: "studyNotFound" }
    | { code: "studyMerged"; into: string };

/** 研究ノート API が、操作が多すぎて断ったときのエラーのコード。 */
export const STUDY_API_RATE_LIMITED = "RATE_LIMITED";

/** 例外に理由を持たせる。保存層の例外は別のパッケージの型なので、プロパティで受け渡す。 */
export interface StudyIssueCarrier {
    readonly studyIssue: StudyErrorIssue;
}

const MAX_CAUSE_DEPTH = 4;

const issueOf = (value: unknown): StudyErrorIssue | undefined => {
    if (value === null || typeof value !== "object" || !("studyIssue" in value)) return undefined;
    const issue = value.studyIssue;
    if (issue === null || typeof issue !== "object" || !("code" in issue)) return undefined;
    return typeof issue.code === "string" ? (issue as StudyErrorIssue) : undefined;
};

/** 例外 (と、その `cause` をたどった先) が持つ研究ノートの失敗の理由。 */
export function studyErrorIssue(error: unknown): StudyErrorIssue | undefined {
    let current = error;
    for (let depth = 0; depth <= MAX_CAUSE_DEPTH; depth += 1) {
        const issue = issueOf(current);
        if (issue) return issue;
        if (current === null || typeof current !== "object" || !("cause" in current)) {
            return undefined;
        }
        current = current.cause;
    }
    return undefined;
}

/** 理由を持つ例外を作る。`message` は開発者向けの診断の文。 */
export function createStudyIssueError(
    issue: StudyErrorIssue,
    message: string,
    options?: { cause?: unknown },
): Error & StudyIssueCarrier {
    return Object.assign(new Error(message, options), { studyIssue: issue });
}
