import type { StudyDocument } from "@shogi/app-core";
import type { StudyWorkspaceViewState } from "../study-workspace";

/** 保存済みの表示状態から、局面だけを引き継ぐ。 */
export function normalizeStoredStudyOpenView(currentNodeId: unknown): StudyWorkspaceViewState {
    return { currentNodeId: typeof currentNodeId === "string" ? currentNodeId : null };
}

/** 開く局面の指定を優先し、無ければ下書き、さらに無ければ最後に見た局面に戻る。 */
export function resolveStudyOpenView(
    storedView: StudyWorkspaceViewState | null,
    explicitNodeId: string | null | undefined,
    draftNodeId?: string,
): StudyWorkspaceViewState | null {
    if (explicitNodeId) return { currentNodeId: explicitNodeId, rememberOnOpen: true };
    if (draftNodeId !== undefined) return { currentNodeId: draftNodeId };
    return storedView;
}

/** 指定された局面が、このノートの局面として実際に登録されているときだけ使う。 */
export function findStudyEntryNodeId(
    nodes: StudyDocument["tree"]["nodes"],
    requested: unknown,
): string | null {
    return typeof requested === "string" && Object.hasOwn(nodes, requested) ? requested : null;
}
