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

/**
 * 保存済みの文書だけを、いま表示しているノートに反映する。
 * Web は別のノートの保存結果を除く。画面がノートごとに分かれる Desktop は null を渡す。
 */
export function reconcileSavedStudyDocument<
    State extends { status: string; studyId?: string; doc?: StudyDocument },
>(state: State, doc: StudyDocument, targetId: string | null): State {
    if (state.status !== "ready" || (targetId !== null && state.studyId !== targetId)) return state;
    return { ...state, doc };
}

/** ノート1件分の、ローカル書き込みを待つ数と読み出しをやり直す目印。 */
export function createStudyWriteProgress() {
    let revision = 0;
    let pending = 0;
    return {
        get revision() {
            return revision;
        },
        start(): void {
            revision += 1;
            pending += 1;
        },
        /** 成否に関わらず1件を終え、待っている書き込みが無いか返す。 */
        settle(): boolean {
            pending -= 1;
            return pending === 0;
        },
        /** 拒否された編集を取り消す前に、先に始まっていた読み出しを無効にする。 */
        invalidateReads(): void {
            revision += 1;
        },
    };
}

/** 画面への先行反映から、保存の確定または失敗後の読み直しまでの順序を揃える。 */
export function submitStudyWrite(
    writes: ReturnType<typeof createStudyWriteProgress>,
    {
        showOptimistic,
        persist,
        showSaved,
        showError,
        refresh,
    }: {
        showOptimistic: () => void;
        persist: () => Promise<StudyDocument>;
        showSaved: (doc: StudyDocument) => void;
        showError: (error: unknown) => void;
        refresh: () => void;
    },
): Promise<boolean> {
    writes.start();
    showOptimistic();
    return persist().then(
        (doc) => {
            if (writes.settle()) showSaved(doc);
            return true;
        },
        (error: unknown) => {
            writes.settle();
            showError(error);
            writes.invalidateReads();
            refresh();
            return false;
        },
    );
}
