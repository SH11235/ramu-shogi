import type { StudySaveStatus } from "./status";
import type { StoredStudy, StoredStudySummary, StudyStorageErrorCode } from "./store";

interface ListEntryStatus {
    storageError: StudyStorageErrorCode | null;
    retrying: boolean;
    serverFailures: number;
    message: string | null;
}

/** 保存層の一覧を、現在の表示条件と保存状態で画面向けに整える。 */
export function projectLocalStudyList(
    summaries: StoredStudySummary[],
    isVisible: (study: Pick<StoredStudy, "owner">) => boolean,
    entries: ReadonlyMap<string, ListEntryStatus>,
    statusOf: (
        input: ListEntryStatus & { study: StoredStudySummary; pendingCount: number },
    ) => StudySaveStatus,
): Array<StoredStudySummary & { status: StudySaveStatus }> {
    return summaries
        .filter((summary) => summary.mergedInto === null && !summary.deleting && isVisible(summary))
        .map((summary) => {
            const entry = entries.get(summary.id);
            return {
                ...summary,
                status: statusOf({
                    study: summary,
                    pendingCount: summary.pendingCount,
                    storageError: entry?.storageError ?? null,
                    retrying: entry?.retrying ?? false,
                    serverFailures: entry?.serverFailures ?? 0,
                    message: entry?.message ?? null,
                }),
            };
        });
}
