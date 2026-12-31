import type { StudyDocument } from "@shogi/app-core";
import type { StudyWorkspaceViewState } from "../study-workspace";
import type { StudyMobileTab } from "./StudyMobileLayout";

const MOBILE_TABS: Record<StudyMobileTab, true> = { candidates: true, moves: true, graph: true };

const isMobileTab = (value: unknown): value is StudyMobileTab =>
    typeof value === "string" && Object.hasOwn(MOBILE_TABS, value);

/** 保存済みの表示状態から、見ていた局面・盤の向き・スマートフォンのタブを引き継ぐ。型の合わない値は使わない。 */
export function normalizeStoredStudyOpenView(
    stored: Readonly<Record<string, unknown>>,
): StudyWorkspaceViewState {
    const { currentNodeId, flipBoard, mobileTab } = stored;
    return {
        currentNodeId: typeof currentNodeId === "string" ? currentNodeId : null,
        ...(typeof flipBoard === "boolean" && { flipBoard }),
        ...(isMobileTab(mobileTab) && { mobileTab }),
    };
}

/**
 * 開く局面の指定を優先し、無ければ下書き、さらに無ければ最後に見た局面に戻る。盤の向きとタブは、
 * 局面を指定して開いたときも前回のものを使う。
 */
export function resolveStudyOpenView(
    storedView: StudyWorkspaceViewState | null,
    explicitNodeId: string | null | undefined,
    draftNodeId?: string,
): StudyWorkspaceViewState | null {
    if (explicitNodeId) {
        return { ...storedView, currentNodeId: explicitNodeId, rememberOnOpen: true };
    }
    if (draftNodeId !== undefined) return { ...storedView, currentNodeId: draftNodeId };
    return storedView;
}

/** 指定された局面が、このノートの局面として実際に登録されているときだけ使う。 */
export function findStudyEntryNodeId(
    nodes: StudyDocument["tree"]["nodes"],
    requested: unknown,
): string | null {
    return typeof requested === "string" && Object.hasOwn(nodes, requested) ? requested : null;
}
