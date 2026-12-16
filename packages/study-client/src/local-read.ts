import type { StoredStudy } from "./store";

type StudyLocalRead =
    | { kind: "cancelled" }
    | { kind: "retry" }
    | { kind: "missing" }
    | { kind: "ready"; stored: StoredStudy };

/** 編集と競合した読み出しは、ノートが無いと判定する前に読み直す。 */
export function decideStudyLocalRead({
    stored,
    cancelled,
    revisions,
    readRevision,
}: {
    stored: StoredStudy | null;
    cancelled: boolean;
    revisions: { readonly revision: number };
    readRevision: number;
}): StudyLocalRead {
    if (cancelled) return { kind: "cancelled" };
    if (revisions.revision !== readRevision) return { kind: "retry" };
    if (!stored || stored.deleting) return { kind: "missing" };
    return { kind: "ready", stored };
}
