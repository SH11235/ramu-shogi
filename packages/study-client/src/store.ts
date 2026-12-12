/**
 * 研究ノートのローカル保存層のインターフェースと、メモリ上の実装。
 *
 * 画面はまずここに書き、ここから読む（ローカル優先）。保存する単位は、ノートの文書、
 * 最後にサーバーが受理したリビジョン、送信待ちの操作の列、持ち主（未ログインなら匿名）。
 *
 * 「文書の更新」と「送信待ちへの追加」を必ず同じトランザクションで行うため、書き込みは
 * `transact` の 1 本だけにしている。呼び出し側は現在の状態を受け取り、同期的に「どう書くか」を
 * 返す（IndexedDB のトランザクションは、途中で他の非同期処理を待つと閉じてしまうため）。
 */

import {
    createStudyIssueError,
    createStudyPreviewCache,
    type StudyBookReading,
    type StudyBookRecords,
    type StudyDocument,
    type StudyErrorIssue,
    type StudyIssueCarrier,
    type StudyMeta,
    type StudyOp,
    type StudyOrigin,
    type StudyPreview,
} from "@shogi/app-core";

/** 保存層のレコードの形式の版。形を変えたら上げ、読み込み時に移行する。 */
export const STUDY_RECORD_VERSION = 1;

/** サーバーが送信を受け付けなかった状態。ローカルの成果は残したまま、理由を覚えておく。 */
export type StudyRemoteState =
    | { state: "ok" }
    /** 上限超過（413 / 422）。`atSeq` より新しい操作が積まれるまで再送しない。 */
    | {
          state: "limit_exceeded";
          limit: string;
          atSeq: number;
          /** 拒否された時点で、ローカルの検証（`validateStudyDocument`）は通っていたか。 */
          locallyValid?: boolean;
          /** 拒否された時刻（Unix ミリ秒）。作成の再試行の間隔を空けるのに使う。 */
          rejectedAt?: number;
      }
    /** 入力不正など（400 / 409 `ID_CONFLICT`）。`atSeq` より新しい操作が積まれるまで再送しない。 */
    | {
          state: "rejected";
          code: string;
          message: string;
          atSeq: number;
          /**
           * 拒否された時点で、ローカルの検証（`validateStudyDocument`）は通っていたか。
           * 作成が拒否されたノートを、編集のたびに送り直さないために使う。
           */
          locallyValid?: boolean;
      }
    /** サーバー側で削除済み（410）。以後は送らない。 */
    | { state: "deleted" };

/** 送信中の操作バッチ。応答が届くまで、同じ `batchId`・同じ操作で再送する。 */
export interface StudyInflightBatch {
    batchId: string;
    expectedRevision: number;
    /** このバッチに含めた送信待ちの操作の最後の連番。 */
    lastSeq: number;
}

/** ブラウザ内に保存する研究ノート 1 件。 */
export interface StoredStudy {
    recordVersion: number;
    id: string;
    /** 持ち主のユーザー ID。未ログイン中に作ったノートは null（匿名）。 */
    owner: string | null;
    doc: StudyDocument;
    /** 最後にサーバーが受理したリビジョン。サーバーにまだ無ければ null。 */
    serverRevision: number | null;
    inflight: StudyInflightBatch | null;
    createBoundary?: { doc: StudyDocument; lastSeq: number };
    remote: StudyRemoteState;
    /** 同じ元棋譜の既存ノートに統合した場合の統合先。以後このノートは使わない。 */
    mergedInto: string | null;
    /**
     * 統合先への成果の取り込みがまだ終わっていない（`mergedInto` を付けた直後）。
     * 取り込みは文書（`doc`）から何度でもやり直せるので、途中で閉じられても失われない。
     */
    mergePending?: boolean;
    /** 削除を指示済みで、サーバーへの削除がまだ終わっていない。 */
    deleting: boolean;
    /** 元棋譜のキー（`originKey`）。同じ棋譜のノートを探すのに使う。`paste` は null。 */
    originKey: string | null;
    importDigest?: string;
    /** ローカルで作った時刻（Unix ミリ秒）。 */
    createdAt: number;
    /** ローカルで最後に書いた時刻（Unix ミリ秒）。 */
    updatedAt: number;
    /** サーバーが最後に受理した時刻（Unix ミリ秒）。まだなら null。 */
    lastSyncedAt: number | null;
}

/** 送信待ちの操作。`seq` は保存層の中で単調に増える連番。 */
export interface PendingStudyOp extends StudyPendingOpMeta {
    seq: number;
    op: StudyOp;
}

/**
 * `setComment` の当て直しに使う、送信待ちだけに持つ情報（サーバーへは送らない）。
 * 409 などでサーバーの文書の上へ当て直すとき、サーバーのコメントが `commentBase` と違えば、
 * 別の端末が書いた文を消さずにつなぐ。
 */
interface StudyPendingOpMeta {
    /** この操作が上書きした、その時点のコメント。 */
    commentBase?: string;
    /**
     * 当て直しでつないだ値を送るときの、手元が書いた文。もう一度当て直すときは、前につないだ
     * サーバーの文ではなく、これを新しいサーバーのコメントにつなぐ（同じ文を二重にしない）。
     */
    commentLocal?: string;
    /**
     * 統合で、統合先のコメントに足す元のノートの文。当て直すときは、そのときの統合先のコメントに
     * つなぎ直す（統合先の未送信のコメントも、別の端末の変更も残し、消された文は戻さない）。
     */
    commentAppend?: string;
}

/** 送信待ちに積む操作。 */
export type StudyPendingOpInput = StudyOp | ({ op: StudyOp } & StudyPendingOpMeta);

/** 送信待ちに積む形を、操作と付随する情報（無い項目は省く）に分ける。 */
export const splitPendingOpInput = (
    input: StudyPendingOpInput,
): { op: StudyOp } & StudyPendingOpMeta => {
    if (!("op" in input)) return { op: input };
    const { op, commentBase, commentLocal, commentAppend } = input;
    return {
        op,
        ...(commentBase === undefined ? {} : { commentBase }),
        ...(commentLocal === undefined ? {} : { commentLocal }),
        ...(commentAppend === undefined ? {} : { commentAppend }),
    };
};

/** 一覧用の要約（文書の本体を読まずに得られる）。 */
export interface StoredStudySummary {
    id: string;
    owner: string | null;
    title: string;
    origin: StudyOrigin;
    meta: StudyMeta;
    originKey: string | null;
    nodeCount: number;
    layerCount: number;
    /** 最も結果の多いレイヤーの件数。 */
    resultCount: number;
    /** 本譜の最後の局面と戦型。開始局面を読めなければ null。 */
    preview: StudyPreview | null;
    serverRevision: number | null;
    remote: StudyRemoteState;
    mergedInto: string | null;
    mergePending?: boolean;
    deleting: boolean;
    pendingCount: number;
    createdAt: number;
    updatedAt: number;
    lastSyncedAt: number | null;
}

/** トランザクションの中で見える現在の状態。 */
export interface StudyStoreSnapshot {
    study: StoredStudy | null;
    /** 送信待ちの操作（連番の昇順）。 */
    pending: PendingStudyOp[];
}

export interface StudyImportKey {
    digest: string;
    owner: string | null;
}

export function matchesStudyImport(
    study: Pick<StoredStudy, "importDigest" | "owner" | "deleting" | "mergedInto" | "remote">,
    key: StudyImportKey,
): boolean {
    return (
        study.importDigest === key.digest &&
        study.owner === key.owner &&
        !study.deleting &&
        study.mergedInto === null &&
        study.remote.state !== "deleted"
    );
}

/** トランザクションで行う書き込み。指定しなかった項目は変えない。 */
export interface StudyStoreWrite<T> {
    /** レコードを置き換える。null なら削除する（送信待ちの操作も消える）。 */
    study?: StoredStudy | null;
    /** 送信待ちの末尾に足す操作。 */
    appendOps?: readonly StudyPendingOpInput[];
    /** この連番以下の送信待ちの操作を消す。 */
    removeOpsUpTo?: number;
    /** 呼び出し元に返す値。 */
    result: T;
}

interface StudyStoreCommit<T> {
    result: T;
    study: StoredStudy | null;
    pendingCount: number;
    /** ノートの置換・削除、送信待ちの削除指定、または操作の追加があったか。 */
    changed: boolean;
}

/**
 * ノートごとの表示の状態（同期しない、このブラウザだけのもの）。
 * リロードしても表示中のレイヤーと見ていた局面が戻るようにするために保存する。
 * 項目は自由に足せる。
 */
export interface StudyViewState {
    /** 表示中の解析レイヤー。 */
    selectedLayerId?: string | null;
    /** 見ていた局面（保存用の `nodeId`）。 */
    currentNodeId?: string | null;
    [key: string]: unknown;
}

export type StudyStorageErrorCode = "unavailable" | "quota_exceeded" | "failed";

/** ブラウザ内の保存領域の失敗の理由。 */
export type StudyStorageIssue = Extract<StudyErrorIssue, { code: `storage${string}` }>;

const storageErrorCode = (issue: StudyStorageIssue): StudyStorageErrorCode => {
    switch (issue.code) {
        case "storageQuotaExceeded":
            return "quota_exceeded";
        case "storageFailed":
            return "failed";
        default:
            return "unavailable";
    }
};

/** 保存層にノートが無いときの例外。 */
export const studyNotFoundError = (studyId: string): Error & StudyIssueCarrier =>
    createStudyIssueError({ code: "studyNotFound" }, `Study not found: ${studyId}`);

/**
 * 保存層の失敗。黙って失わないよう、呼び出し元まで伝える。`message` は開発者向けの診断の文で、
 * 利用者に示す文は `studyIssue` から表示する側が作る。
 */
export class StudyStorageError extends Error implements StudyIssueCarrier {
    readonly code: StudyStorageErrorCode;
    readonly studyIssue: StudyStorageIssue;

    constructor(issue: StudyStorageIssue, message: string, options?: { cause?: unknown }) {
        super(message, options);
        this.name = "StudyStorageError";
        this.code = storageErrorCode(issue);
        this.studyIssue = issue;
    }
}

export interface StudyStore {
    readBookSummary?(
        studyId: string,
    ): Promise<Omit<StudyBookRecords, "readings"> & { count: number }>;
    readBookRecords?(
        studyId: string,
        includeRunIds?: boolean,
    ): Promise<StudyBookRecords & { runIds?: (string | undefined)[] }>;
    appendBookReading?(studyId: string, reading: StudyBookReading, runId?: string): Promise<void>;
    setBookMark?(
        studyId: string,
        node: string,
        mark: "human_ok" | "tree_requests",
        enabled: boolean,
    ): Promise<void>;
    /** ノート 1 件と送信待ちの操作を読む。 */
    read(studyId: string): Promise<StudyStoreSnapshot>;
    /**
     * 1 つのトランザクションで読み、`mutate` が返した内容を書く。
     * スナップショットは読み取り専用として扱い、変更は返り値で指定する。
     * `mutate` は同期関数で、例外を投げると何も書かずに失敗する。
     * コミット後の状態と `mutate` が指定した結果を返す。
     */
    transact<T>(
        studyId: string,
        mutate: (
            snapshot: StudyStoreSnapshot,
            existingImport: StoredStudy | null,
        ) => StudyStoreWrite<T>,
        importKey?: StudyImportKey,
    ): Promise<StudyStoreCommit<T>>;
    findImport(key: StudyImportKey): Promise<StoredStudy | null>;
    /** 一覧（更新が新しい順）。 */
    list(): Promise<StoredStudySummary[]>;
    /** 元棋譜のキーが一致するノートの ID（更新が新しい順）。 */
    findByOriginKey(originKey: string): Promise<string[]>;
    /** ノートの表示の状態を読む。無ければ null。（ノートを消すと一緒に消える。） */
    readViewState?(studyId: string): Promise<StudyViewState | null>;
    /** ノートの表示の状態を置き換える。 */
    writeViewState?(studyId: string, state: StudyViewState): Promise<void>;
    /** 保存層を閉じる。 */
    close(): void;
}

const studyPreview = createStudyPreviewCache();

/** 文書から一覧用の要約を作る。 */
export function summarizeStoredStudy(study: StoredStudy, pendingCount: number): StoredStudySummary {
    return {
        id: study.id,
        owner: study.owner,
        title: study.doc.title,
        origin: study.doc.origin,
        meta: study.doc.meta,
        originKey: study.originKey,
        nodeCount: Object.keys(study.doc.tree.nodes).length,
        layerCount: study.doc.layers.length,
        resultCount: study.doc.layers.reduce(
            (max, layer) => Math.max(max, Object.keys(layer.results).length),
            0,
        ),
        preview: studyPreview(study.id, study.doc),
        serverRevision: study.serverRevision,
        remote: study.remote,
        mergedInto: study.mergedInto,
        ...(study.mergePending ? { mergePending: true } : {}),
        deleting: study.deleting,
        pendingCount,
        createdAt: study.createdAt,
        updatedAt: study.updatedAt,
        lastSyncedAt: study.lastSyncedAt,
    };
}

/** 保存できる値（構造化複製できる値）か確かめつつ複製する。 */
const clone = <T>(value: T): T => structuredClone(value);

/**
 * メモリ上の保存層。
 *
 * テストと、IndexedDB が使えない環境での一時的な受け皿に使う（リロードで消えるので、
 * 画面には「保存できていない」ことを必ず表示すること）。
 */
export function createMemoryStudyStore(): StudyStore {
    const studies = new Map<string, StoredStudy>();
    const pending = new Map<string, PendingStudyOp[]>();
    const viewStates = new Map<string, StudyViewState>();
    type LocalBook = Omit<StudyBookRecords, "readings"> & {
        readings: Map<string, StudyBookReading>;
    };
    const books = new Map<string, LocalBook>();
    const bookOf = (id: string): LocalBook =>
        books.get(id) ?? { readings: new Map(), human_ok: [], tree_requests: [] };
    let nextSeq = 1;

    const snapshotOf = (studyId: string): StudyStoreSnapshot => ({
        study: clone(studies.get(studyId) ?? null),
        pending: clone(pending.get(studyId) ?? []),
    });

    const findImport = (key: StudyImportKey): StoredStudy | null => {
        for (const study of studies.values()) {
            if (matchesStudyImport(study, key)) return clone(study);
        }
        return null;
    };

    return {
        async read(studyId) {
            return snapshotOf(studyId);
        },
        async transact(studyId, mutate, importKey) {
            const write = mutate(snapshotOf(studyId), importKey ? findImport(importKey) : null);
            // 書き込む値を先に複製する（複製できない値なら、何も書かずに失敗させる）。
            const study = write.study === undefined ? undefined : clone(write.study);
            const appended = clone(write.appendOps ?? []);
            if (study === null) {
                studies.delete(studyId);
                pending.delete(studyId);
                viewStates.delete(studyId);
                books.delete(studyId);
                return { result: write.result, study, pendingCount: 0, changed: true };
            }
            const committedStudy = clone(study ?? studies.get(studyId) ?? null);
            if (study !== undefined) studies.set(studyId, study);
            let queue = pending.get(studyId) ?? [];
            if (write.removeOpsUpTo !== undefined) {
                const upTo = write.removeOpsUpTo;
                queue = queue.filter((item) => item.seq > upTo);
            }
            if (appended.length > 0) {
                queue = [
                    ...queue,
                    ...appended.map((input) => ({ seq: nextSeq++, ...splitPendingOpInput(input) })),
                ];
            }
            if (queue.length > 0) pending.set(studyId, queue);
            else pending.delete(studyId);
            return {
                result: write.result,
                study: committedStudy,
                pendingCount: queue.length,
                changed:
                    study !== undefined || write.removeOpsUpTo !== undefined || appended.length > 0,
            };
        },
        async list() {
            return [...studies.values()]
                .map((study) => summarizeStoredStudy(study, pending.get(study.id)?.length ?? 0))
                .sort((a, b) => b.updatedAt - a.updatedAt || (a.id < b.id ? 1 : -1));
        },
        async findByOriginKey(originKey) {
            return [...studies.values()]
                .filter((study) => study.originKey === originKey)
                .sort((a, b) => b.updatedAt - a.updatedAt)
                .map((study) => study.id);
        },
        async findImport(key) {
            return findImport(key);
        },
        async readBookSummary(studyId) {
            const { readings, human_ok, tree_requests } = bookOf(studyId);
            return clone({ count: readings.size, human_ok, tree_requests });
        },
        async readBookRecords(studyId, includeRunIds) {
            const records = bookOf(studyId);
            return clone({
                ...records,
                readings: [...records.readings.values()],
                ...(includeRunIds && { runIds: [...records.readings.keys()] }),
            });
        },
        async appendBookReading(studyId, reading, runId) {
            if (!studies.has(studyId)) throw studyNotFoundError(studyId);
            const records = bookOf(studyId);
            records.readings.set(runId ?? crypto.randomUUID(), clone(reading));
            books.set(studyId, records);
        },
        async setBookMark(studyId, node, mark, enabled) {
            if (!studies.has(studyId)) throw studyNotFoundError(studyId);
            const records = bookOf(studyId);
            const ids = new Set(records[mark]);
            if (enabled) ids.add(node);
            else ids.delete(node);
            records[mark] = [...ids];
            books.set(studyId, records);
        },
        async readViewState(studyId) {
            return clone(viewStates.get(studyId) ?? null);
        },
        async writeViewState(studyId, state) {
            viewStates.set(studyId, clone(state));
        },
        close() {
            // 何もしない。
        },
    };
}
