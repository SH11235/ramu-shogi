import { applyStudyOps, type StudyDocument, type StudyOp } from "@shogi/app-core";

/** 画面に編集を先に反映する。拒否された操作の理由は、保存処理の結果で知らせる。 */
export function applyOptimisticStudyOps<State extends { doc: StudyDocument }>(
    state: State,
    ops: readonly StudyOp[],
): State {
    try {
        return { ...state, doc: applyStudyOps(state.doc, ops) };
    } catch {
        return state;
    }
}
