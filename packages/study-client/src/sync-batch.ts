import { STUDY_LIMITS, studyChildNodeId, studyLayerId } from "@shogi/app-core";
import type { PendingStudyOp } from "./store";

/** 1 つのバッチの本文に使う上限。サーバーの上限（512 KiB）に対して余裕を持たせる。 */
const BATCH_BODY_BUDGET_BYTES = STUDY_LIMITS.opsBatchBytes - 32 * 1024;
/** 1 バッチに入れる解析結果の数の上限（サーバーの 1 リクエストの処理時間を抑えるため）。 */
const MAX_PUT_ANALYSIS_PER_BATCH = 20;

/** 送信待ちの先頭から、1 バッチに入れる操作の最後の連番を決める。 */
export const pickBatchLastSeq = (pending: readonly PendingStudyOp[]): number => {
    const encoder = new TextEncoder();
    let bytes = 0;
    let analyses = 0;
    let newLayers = 0;
    const deletedLayerIds = new Set<string>();
    let count = 0;
    for (let i = 0; i < pending.length && i < STUDY_LIMITS.opsPerBatch; i++) {
        const { op } = pending[i];
        bytes += encoder.encode(JSON.stringify(op)).length + 1;
        if (op.type === "putAnalysis") analyses += 1;
        if (op.type === "ensureLayer") newLayers += 1;
        // 消したレイヤーと同じ spec のレイヤーを作り直す操作は、次のバッチに回す。同じバッチだと
        // サーバーは元の位置に戻し、ローカル（末尾に足す）と並びがずれる。
        if (op.type === "ensureLayer" && deletedLayerIds.has(studyLayerId(op.spec))) break;
        if (op.type === "deleteLayer") deletedLayerIds.add(op.layerId);
        // 1 つ目は大きくても入れる（入れなければ永久に送れない。超過はサーバーが 413 で返す）。
        if (i > 0 && bytes > BATCH_BODY_BUDGET_BYTES) break;
        // 解析結果は 1 バッチ 20 件まで（残りは次のバッチで、間引きを待たずに続けて送る）。
        if (analyses > MAX_PUT_ANALYSIS_PER_BATCH) break;
        // レイヤーの作成は 1 バッチ 1 つまで。サーバーはレイヤーを作成時刻・ID の順に並べるので、
        // 同じバッチで 2 つ作ると（作成時刻が同じになり）ローカルの追加順と並びがずれる。
        if (newLayers > 1) break;
        count = i + 1;
    }
    // ノードを足す操作と、そのノードにしおりを付ける操作は同じバッチに入れる。ノードは
    // 「しおりなし」で作られ、しおりを付けると JSON が 1 バイト短くなるので、間で切ると
    // 上限ちょうどのツリーが 1 バイトだけ上限を超えて拒否されうる。
    if (count > 1 && count < pending.length) {
        const last = pending[count - 1].op;
        const next = pending[count].op;
        if (
            last.type === "addMoves" &&
            next.type === "setBookmark" &&
            next.value &&
            next.nodeId === last.moves.reduce(studyChildNodeId, last.parentId)
        ) {
            count -= 1;
        }
    }
    return pending[Math.max(count, 1) - 1].seq;
};
