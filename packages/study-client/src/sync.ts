/**
 * 研究ノートの同期エンジン（設計書 7.1 / 7.2）。
 *
 * - 編集はまずローカルの保存層に書く（文書の更新と送信待ちへの追加は同じトランザクション）。
 * - 送信は間引く（既定 5 秒。`flush` で即時）。1 つのノートにつき送信中のバッチは 1 つ。
 * - ログイン中かつノートの持ち主がセッションのユーザーと一致するときだけ送る。
 * - 応答が届かなかったバッチは同じ `batchId` で再送する（サーバーが `replayed` を返す）。
 * - 409 のときは最新のノートを取得し、未送信の操作をその上に再適用して送り直す。
 * - 複数タブでは、送信役をロック（Web Locks）で 1 つにし、変更を他のタブへ通知する。
 *
 * 状態はすべて保存層にあり、このエンジンが持つのは表示用の写しとタイマーだけ。どのタブが
 * 送信役になっても続きから送れる。
 */

import {
    applyStudyOp,
    applyStudyOps,
    applyStudyOpsStrict,
    canonicalJSON,
    diffStudyDocuments,
    isStudyUuid,
    legacyStudyMode,
    mergeStudyComments,
    STUDY_LIMITS,
    type StudyDocument,
    type StudyErrorIssue,
    type StudyLayer,
    StudyLimitError,
    type StudyLimitName,
    type StudyOp,
    studyAiKey,
    studyConversionDisplay,
    studyDocumentToOps,
    studyLayerId,
    studyOriginKey,
    toStudyLayersV2,
    validateStudyDocument,
} from "@shogi/app-core";
import type {
    CreateStudyRequest,
    StudyApi,
    StudyApiErrorBody,
    StudyApiResult,
    StudyDetail,
} from "./api-types";
import { toStudyDocument } from "./api-types";
import { deriveStudySaveStatus, isSameStudySaveStatus, type StudySaveStatus } from "./status";
import {
    type PendingStudyOp,
    STUDY_RECORD_VERSION,
    type StoredStudy,
    type StoredStudySummary,
    type StudyImportKey,
    type StudyPendingOpInput,
    type StudyRemoteState,
    StudyStorageError,
    type StudyStorageErrorCode,
    type StudyStore,
    type StudyStoreSnapshot,
    type StudyStoreWrite,
    type StudyViewState,
    splitPendingOpInput,
} from "./store";
import { pickBatchLastSeq } from "./sync-batch";

/** 送信役を 1 つにするためのロック。同じ名前の `request` は同時に 1 つしか実行されない。 */
export interface StudyLockManager {
    request<T>(name: string, task: () => Promise<T>): Promise<T>;
}

/** タブをまたいだ変更の通知。 */
export type StudyChannelMessage = { type: "changed" | "write-accepted"; studyId: string };

export interface StudyChannel {
    post(message: StudyChannelMessage): void;
    subscribe(handler: (message: StudyChannelMessage) => void): () => void;
    close(): void;
}

export interface StudyScheduler {
    setTimeout(callback: () => void, delayMs: number): unknown;
    clearTimeout(handle: unknown): void;
}

/** ログイン中のユーザー。 */
export interface StudySession {
    userId: string;
}

export type StudySyncEvent =
    /** 文書が変わった。`load` で読み直す。 */
    | { type: "document"; studyId: string; origin: "local" | "remote" | "other-tab" }
    /** 同じ元棋譜の既存ノートに統合された。画面は `into` のノートへ移る。 */
    | { type: "merged"; studyId: string; into: string }
    /** ノートがローカルから消えた。 */
    | { type: "removed"; studyId: string }
    /**
     * サーバーから見たログイン状態が、このエンジンに伝えられたものと違っていた（401 を受けた、
     * または送信の前後の確認でログアウト・別のアカウントへの切り替えが分かった）。
     * 受け取った側はログイン状態を取り直して `setSession` で伝え直し、再ログインを案内する。
     */
    | { type: "unauthorized" }
    /**
     * 開いたあとの最初の取り込みが済んだ（`getPullState` が `done` になった）。
     * 取り込んだ内容は、この通知より前に保存層へ書き終えている。
     */
    | { type: "pulled"; studyId: string };

/**
 * ノートを開いたあと、サーバーの最新の内容を取り込めたか。
 *
 * - `not_needed`: 取り込む相手がいない（匿名のノート、まだサーバーに作っていないノート、
 *   いまのアカウントから見えないノート）。ローカルの内容が最新。
 * - `pending`: まだ取り込めていない（取得の途中、オフライン、失敗、401 のあとの待機中）。
 *   ローカルの内容は、他の端末の変更を含んでいないかもしれない。
 * - `done`: 最後に `open` してから、サーバーの最新の内容を取り込んだ。
 */
export type StudyPullState = "not_needed" | "pending" | "done";

type StudySyncErrorCode =
    | "not_found"
    | "merged"
    | "already_exists"
    | "owner_mismatch"
    | "cancelled";

/**
 * 同期の操作の失敗。`studyIssue` があるものは利用者に理由を示す (文は表示する側が作る)。
 * 無いものは呼び出し元が `code` で扱いを分ける。
 */
export class StudySyncError extends Error {
    readonly code: StudySyncErrorCode;
    readonly studyIssue?: StudyErrorIssue;

    constructor(code: StudySyncErrorCode, message: string, issue?: StudyErrorIssue) {
        super(message);
        this.name = "StudySyncError";
        this.code = code;
        if (issue) this.studyIssue = issue;
    }
}

const studyNotFound = (studyId: string): StudySyncError =>
    new StudySyncError("not_found", `Study not found: ${studyId}`, { code: "studyNotFound" });

export type StudyOpenResult =
    | { status: "ok"; study: StoredStudy }
    /** 統合済み。`into` のノートを開く。 */
    | { status: "merged"; into: string }
    /** ローカルにもサーバーにも無い（未ログインでローカルに無い場合を含む）。 */
    | { status: "not_found" }
    /**
     * ローカルに無く、サーバーにも問い合わせられなかった（オフラインなど）。`code` は API が返した
     * エラーのコード。
     */
    | { status: "unavailable"; message: string; code?: string };

export interface StudyLocalSummary extends StoredStudySummary {
    status: StudySaveStatus;
}

export interface StudySyncOptions {
    store: StudyStore;
    api: StudyApi;
    /** 既定はこのエンジンの中だけで直列化するロック。ブラウザでは Web Locks を渡す。 */
    locks?: StudyLockManager;
    /** 他のタブへの通知。無ければ通知しない。 */
    channel?: StudyChannel | null;
    scheduler?: StudyScheduler;
    now?: () => number;
    /** `batchId` の生成。既定は `crypto.randomUUID()`。 */
    randomId?: () => string;
    /**
     * サーバーから見た現在のログイン状態を取り直す（`/api/auth/session`）。
     * ノートをサーバーに作成する直前に呼び、ノートの持ち主と一致するときだけ作成する
     * （別のタブでアカウントが切り替わっていた場合に、別のアカウントへ作ってしまわないため）。
     * 削除が 404 だったときにも呼び、持ち主のままのときだけ削除済みとして扱う
     * （別のアカウントとして送った削除の 404 で、ローカルのノートを消してしまわないため）。
     * ノートをローカルに作るとき・匿名のノートを引き継ぐときにも呼び、持ち主をサーバーから見た
     * ユーザーに合わせる（画面がログイン状態を取り直している間も、前のユーザーのものにしないため）。
     * 未ログインなら null を返す。取得できなければ例外を投げる（あとで試し直す）。
     * 省略すると確認しない。
     */
    verifySession?: () => Promise<StudySession | null>;
    /** 送信の間引き（ミリ秒）。既定 5000。 */
    flushDelayMs?: number;
    /** 失敗時の再送の最初の間隔（ミリ秒）。既定 2000。失敗のたびに倍にする。 */
    retryBaseMs?: number;
    /** 再送の間隔を倍にするときの上限（ミリ秒）。既定 60000。 */
    retryMaxMs?: number;
    /** 再送を間引き始めるサーバー側の連続失敗回数。既定 5。 */
    stalledAfterFailures?: number;
    /** 失敗が続いている間の再送間隔（ミリ秒）。既定 600000。 */
    stalledRetryMs?: number;
    /** 書き込みがサーバーの失敗（5xx）で通らなかった。ノートごとに、成功するまでの連続した失敗の最初だけ呼ぶ */
    onServerFailure?: () => void;
}

export interface StudySync {
    bookStore?: Pick<
        StudyStore,
        "readBookSummary" | "readBookRecords" | "appendBookReading" | "setBookMark"
    >;
    /** ログイン状態を伝える。ログインしたら、そのアカウントのノートの送信を再開する。 */
    setSession(session: StudySession | null): void;
    getSession(): StudySession | null;
    /**
     * ログイン状態が分かっているか。`setSession` が一度も呼ばれていない間は `unknown`
     * （セッションの確認中）。`unknown` と `signed_out` の間は、匿名のノートだけが見える
     * （アカウントのノートは `load` / `open` / `listLocal` / `applyOps` に出てこない）。
     */
    getSessionStatus(): "unknown" | "signed_in" | "signed_out";
    /**
     * サーバーが 401 を返してから（セッション切れ）、`setSession` で伝え直されるまでの間か。
     * この間、`getSession` は 401 を受ける前のユーザーを返し続け、そのユーザーのノートは
     * ローカルでは読み書きできるが、サーバーへは送らない。画面は、これが true の間は
     * アカウントのノートの編集を止める（送れない編集を積み上げないため）。
     */
    isUnauthorized(): boolean;

    /**
     * 新しいノートをローカルに作る。持ち主は、ログイン中ならそのユーザー、未ログインなら匿名。
     * 同じ ID のノートが既にあれば `StudySyncError("already_exists")`。
     *
     * `verifySession` があり、ログイン中と伝えられているときは、作る前にサーバーから見たユーザーを
     * 確かめ、そのユーザーを持ち主にする（違っていれば `setSession` で伝え直されたときと同じく
     * 切り替え、`unauthorized` のイベントで画面に取り直しを促す）。確かめられなければ匿名で作る
     * （次の `adoptAnonymousStudies` で、そのとき確かめられたアカウントに引き継がれる）。
     *
     * `requiredOwner` を渡すと、そのユーザーのノートとしてしか作らない（別のノートの写しを、元の
     * ノートを読めないアカウントや匿名で作らない）。持ち主がそのユーザーにならなければ何も書かず
     * `StudySyncError("owner_mismatch")`。サーバーに確かめられなかっただけで、伝えられている
     * ログインがそのユーザーなら、そのユーザーのノートとして作る（そのユーザーにしか見えない）。
     *
     * `shouldCreate` は書き込む直前（持ち主を確かめたあと）に呼び、false なら何も書かず
     * `StudySyncError("cancelled")`（確かめている間に、取り込みの画面を閉じられたとき）。
     */
    createStudy(
        doc: StudyDocument,
        options?: { requiredOwner?: string; shouldCreate?: () => boolean },
    ): Promise<StoredStudy>;
    findSavedImport(key: StudyImportKey): Promise<StoredStudy | null>;
    createOrOpenImport(
        doc: StudyDocument,
        key: StudyImportKey,
        shouldCreate: () => boolean,
    ): Promise<{ study: StoredStudy; existing: boolean }>;
    /**
     * ノートを開く。ローカルにあればそれを返し、裏でサーバーの変更を取り込む。
     * ローカルに無ければ（ログイン中なら）サーバーから取得して保存する。
     */
    open(studyId: string): Promise<StudyOpenResult>;
    /** 開いているノートの印を外す（`refreshOpen` の対象から外れる）。 */
    close(studyId: string): void;
    convertLayers(studyId: string, selectedAi: string | null): Promise<StudyDocument | null>;
    /**
     * ローカルのノートを読む（変更通知のあとの読み直し用）。無ければ null。
     * いまのアカウントのノートと匿名のノートだけを返す（それ以外は、あっても null）。
     */
    load(studyId: string): Promise<StoredStudy | null>;
    /**
     * 操作を適用する。ローカルに書き終えたら解決し、送信は間引いて裏で行う。
     * 何も変えない操作（対象が無い、既に同じ値、優先度が下の解析結果）は送信待ちに入れない。
     * 書き込みに失敗したら `StudyStorageError` で拒否する（保存の状態も「保存に失敗」になる）。
     *
     * いまのアカウントから見えないノート（別のアカウントのノート、ログアウト中・セッション確認中の
     * アカウントのノート）は、無いものとして `StudySyncError("not_found")` で拒否する。
     *
     * サーバーが受け付けない操作は、保存も送信待ちへの追加もせずに拒否する（1 つでもあれば全体）:
     * 上限超過は `StudyLimitError`（`limit` に上限の名前。例: `commentBytes`）、
     * 形として成り立たない入力は `StudyOpError`（どちらも `@shogi/app-core`）。
     */
    applyOps(
        studyId: string,
        ops: readonly StudyOp[],
        /** `flushDelayMs`: この変更をサーバーへ送るまで待つ時間。省略すると送信の間引きの既定。 */
        options?: { flushDelayMs?: number },
    ): Promise<StudyDocument>;
    /** 送信待ちをすぐ送る（解析の区切りなど）。省略時は全ノート。送信の試行が終わると解決する。 */
    flush(studyId?: string): Promise<void>;
    /** 上限超過・拒否で止まっている送信を、もう一度試す。 */
    retry(studyId: string): Promise<void>;
    /** サーバーの変更を取り込む。 */
    pull(studyId: string): Promise<void>;
    /**
     * ノートを開いたあと、サーバーの最新の内容を取り込めたか。`open` のたびに確かめ直す
     * （`open` は取り込みを待たずに返るので、ローカルの内容が最新かは、これで確かめる）。
     * `done` になったときに `pulled` のイベントを出す。
     */
    getPullState(studyId: string): StudyPullState;
    /** 開いているノートについて、サーバーの変更を取り込む（タブに戻ったとき）。 */
    refreshOpen(): Promise<void>;
    /**
     * ノートを削除する。クラウドにあるノートは、送れるようになったときにサーバーからも消す。
     * いまのアカウントから見えないノートは `StudySyncError("not_found")` で拒否する。
     */
    deleteStudy(studyId: string): Promise<void>;

    /**
     * 未ログイン中に作ったノート（匿名）の持ち主を、いまのアカウントに固定して送信を始める。
     * ログインして戻ってきたときに呼ぶ。引き継いだノートの ID を返す。
     *
     * 作成中のノートは、書き終えるのを待ってから探す（引き継ぎから漏らさないため）。
     * `verifySession` があり、引き継ぐノートがあるときは、サーバーから見たユーザーを先に確かめる。
     * いまのアカウントと違えば何も引き継がず（`createStudy` と同じく切り替えて取り直しを促す）、
     * 確かめられなければ拒否する。
     */
    adoptAnonymousStudies(): Promise<string[]>;
    /**
     * ローカルのノートの一覧（更新が新しい順。統合済み・削除待ちは除く）。
     * いまのアカウントのノートと、匿名のノートだけを返す（未ログイン時は匿名のノートだけ）。
     */
    listLocal(): Promise<StudyLocalSummary[]>;
    /** 同じ元棋譜のローカルのノートを探す。無ければ null。 */
    findLocalByOrigin(origin: StudyDocument["origin"]): Promise<string | null>;

    /**
     * ノートの表示の状態（表示中のレイヤー、見ていた局面など）を読む。無ければ空のオブジェクト。
     * 同期しない、このブラウザだけの状態。
     */
    getViewState(studyId: string): Promise<StudyViewState>;
    /**
     * ノートの表示の状態に `patch` の項目を上書きして保存し、保存後の状態を返す。
     * 無いノート・削除したノート・いまのアカウントから見えないノートは
     * `StudySyncError("not_found")` で拒否する（行を作らない）。
     */
    setViewState(studyId: string, patch: StudyViewState): Promise<StudyViewState>;

    /** 保存の状態。内容が変わるまで同じ参照を返す（`useSyncExternalStore` で使える）。 */
    getStatus(studyId: string): StudySaveStatus;
    subscribeStatus(studyId: string, listener: () => void): () => void;
    subscribeEvents(listener: (event: StudySyncEvent) => void): () => void;

    /**
     * 進行中のローカルへの書き込みが終わるのを待つ。
     * ログインへ遷移する前（OAuth でページが遷移する前）に呼ぶ。
     */
    whenLocalWritesSettled(): Promise<void>;
    /** タイマーと通知の購読を止める（保存層は閉じない）。 */
    dispose(): void;
}

/** このエンジンの中だけで直列化するロック（Web Locks が無い環境とテスト用）。 */
export function createInProcessLockManager(): StudyLockManager {
    const tails = new Map<string, Promise<unknown>>();
    return {
        request<T>(name: string, task: () => Promise<T>): Promise<T> {
            const previous = tails.get(name) ?? Promise.resolve();
            const run = previous.then(task, task);
            const tail = run.catch(() => undefined);
            tails.set(name, tail);
            void tail.then(() => {
                if (tails.get(name) === tail) tails.delete(name);
            });
            return run;
        },
    };
}

const INITIAL_STATUS: StudySaveStatus = {
    state: "local",
    reason: null,
    pendingCount: 0,
    limit: null,
    retrying: false,
    stalled: false,
    message: null,
    lastSyncedAt: null,
};

const MAX_SYNC_STEPS = 200;
/** 件数の上限などで拒否された作成を、自動で試し直すまでの間隔。 */
const CREATE_RETRY_INTERVAL_MS = 10 * 60 * 1000;
const MAX_CONFLICTS_PER_RUN = 3;
const OTHER_TAB_REFRESH_DELAY_MS = 250;

const lockName = (studyId: string): string => `ramu-study-sync:${studyId}`;

const isRetryableServerFailure = (status: number): boolean => status >= 500;

const isTransient = (status: number): boolean =>
    status === 0 || status === 408 || status === 429 || isRetryableServerFailure(status);

const describeError = (status: number, error: StudyApiErrorBody): string =>
    error.message ?? error.error ?? `HTTP ${status}`;

const toCreateLayer = ({ spec, display, aliases, results }: StudyLayer) => ({
    spec,
    display,
    aliases,
    results,
});

const toCreateRequest = (doc: StudyDocument, owner: string | null): CreateStudyRequest => ({
    ...(owner !== null ? { expectedOwnerUserId: owner } : {}),
    id: doc.id,
    title: doc.title,
    origin: doc.origin,
    startSfen: doc.startSfen,
    rules: doc.rules,
    meta: doc.meta,
    tree: doc.tree,
    layers: doc.layers.map(toCreateLayer),
});

// 変換できない旧層と、操作履歴で完了範囲を再現できない結果を作成本文に含める。
// 本文に収まらず作成後に putAnalysis で送る結果は、合成された完了範囲を失う。
function createSeedDocument(
    doc: StudyDocument,
    inlineResults: ReadonlySet<string>,
    owner: string | null,
): StudyDocument | null {
    const layers: StudyLayer[] = doc.layers
        .filter((layer) => layer.spec.version === 1 || Object.keys(layer.aliases ?? {}).length > 0)
        .map((layer) => ({ ...layer, results: {} }));
    const seed = { ...doc, layers };
    const encoder = new TextEncoder();
    const bytes = (value: unknown) => encoder.encode(JSON.stringify(value)).length;
    let size = bytes(toCreateRequest(seed, owner));
    if (size > STUDY_LIMITS.createBodyBytes) return null;
    for (const layer of doc.layers) {
        let hasResults = false;
        let inline = layers.find((item) => item.id === layer.id);
        for (const [nodeId, result] of Object.entries(layer.results)) {
            if (layer.spec.version !== 1 && !inlineResults.has(layer.id + nodeId)) continue;
            // 結果ごとに本文全体を直列化せず、外側の括弧と区切りの差分だけを数える。
            const entryBytes = bytes({ [nodeId]: result }) - 2;
            const extra = inline
                ? Number(hasResults)
                : bytes(toCreateLayer({ ...layer, results: {} })) + (layers.length ? 1 : 0);
            if (size + extra + entryBytes > STUDY_LIMITS.createBodyBytes) continue;
            size += extra + entryBytes;
            if (!inline) {
                inline = { ...layer, results: {} };
                layers.push(inline);
            }
            inline.results[nodeId] = result;
            hasResults = true;
        }
    }
    return seed;
}

function preserveAiOrder(doc: StudyDocument, previous: StudyDocument): StudyDocument {
    const keys = [...new Set(previous.layers.map(studyAiKey))];
    const order = new Map(keys.map((key, index) => [key, index]));
    return {
        ...doc,
        layers: [...doc.layers].sort(
            (a, b) =>
                (order.get(studyAiKey(a)) ?? Infinity) - (order.get(studyAiKey(b)) ?? Infinity),
        ),
    };
}

function convertCreateDocument(doc: StudyDocument, keepLegacy: readonly StudyLayer[] = []) {
    let converted = doc;
    for (const layer of doc.layers) {
        if (layer.spec.version !== 1 || keepLegacy.some((source) => source.id === layer.id))
            continue;
        try {
            converted = applyStudyOpsStrict(converted, [
                {
                    type: "convertLayer",
                    from: layer.id,
                    mode: legacyStudyMode(layer),
                    display: studyConversionDisplay(layer),
                },
            ]);
        } catch (error) {
            if (!(error instanceof StudyLimitError)) throw error;
        }
    }
    return preserveAiOrder(converted, doc);
}

/** 文書が、ローカルの検証（作成 API と同じ規則）を通るか。 */
const isLocallyValid = (doc: StudyDocument): boolean => {
    try {
        validateStudyDocument(doc);
        return true;
    } catch {
        return false;
    }
};

/**
 * 操作を順に適用し、文書を実際に変えた操作だけを、送信待ちに積む形で残す。
 * `setComment` には、適用する直前のコメントを `commentBase` として添える。
 *
 * 並べ替えは、利用者が作ったときの並び（意図）のまま残す。当て直したあとの完全な並びに
 * 書き直すと、次に当て直すとき、その間に他の端末が並べ替えた兄弟の順まで上書きしてしまう。
 * 作ったときより子が増減していても、サーバーは同じ規則（`applyStudyOp` の reorderChildren）で
 * 並べるので、結果は手元と一致する。
 *
 * `rebase` は、送信待ちをサーバーの文書の上へ当て直すとき。ノードの最初の `setComment` の
 * `commentBase` がサーバーのコメントと違えば（書いている間に別の端末が書いた）、そのノードの
 * `setComment` はサーバーのコメントに `mergeStudyComments` でつないだ値にする（どちらの文も残す）。
 * 表題としおりは、つなぐ意味が無い（表題を 2 つ並べても使えない、しおりは真偽値）ので後勝ちのまま。
 */
const applyEffectiveOps = (
    doc: StudyDocument,
    items: readonly StudyPendingOpInput[],
    options: { rebase?: boolean } = {},
): { doc: StudyDocument; effective: StudyPendingOpInput[] } => {
    let next = doc;
    const effective: StudyPendingOpInput[] = [];
    const checked = new Set<string>();
    /** 別の端末が書いていたノードの、当て直す前のサーバーのコメント。 */
    const diverged = new Map<string, string>();
    for (const item of items) {
        const {
            op: original,
            commentBase,
            commentLocal,
            commentAppend,
        } = splitPendingOpInput(item);
        let op = original;
        let before: string | undefined;
        let local = commentLocal;
        if (op.type === "setComment" && Object.hasOwn(next.tree.nodes, op.nodeId)) {
            before = next.tree.nodes[op.nodeId].comment;
            if (options.rebase && commentAppend !== undefined) {
                op = { ...op, value: mergeStudyComments(before, commentAppend) };
            } else if (options.rebase) {
                if (!checked.has(op.nodeId)) {
                    checked.add(op.nodeId);
                    if (commentBase !== undefined && commentBase !== before) {
                        diverged.set(op.nodeId, before);
                    }
                }
                const server = diverged.get(op.nodeId);
                if (server !== undefined) {
                    local = commentLocal ?? op.value;
                    op = { ...op, value: mergeConflictingComment(server, local) };
                }
            }
        }
        const applied = applyStudyOp(next, op);
        if (applied === next) continue;
        next = applied;
        if (op.type === "deleteSubtree") {
            // 消した枝を同じ手順で作り直したノードは、別のノードとして確かめ直す。
            for (const nodeId of checked) {
                if (!Object.hasOwn(next.tree.nodes, nodeId)) {
                    checked.delete(nodeId);
                    diverged.delete(nodeId);
                }
            }
        }
        if (before === undefined) {
            effective.push(op);
            continue;
        }
        effective.push({
            op,
            commentBase: before,
            ...(commentAppend === undefined ? {} : { commentAppend }),
            ...(local === undefined || (op.type === "setComment" && op.value === local)
                ? {}
                : { commentLocal: local }),
        });
    }
    return { doc: next, effective };
};

/**
 * 当て直しで、別の端末が書いたコメントに手元の文をつなぐ。つなぐと上限を超えるときは手元の文を
 * 残す（つながずにサーバーの文だけにすると、手元で保存できていた文が送信待ちから黙って消える）。
 */
const mergeConflictingComment = (server: string, local: string): string => {
    const merged = mergeStudyComments(server, local);
    if (merged !== server) return merged;
    const block = local.trim();
    return block === "" || `\n${server}\n`.includes(`\n${block}\n`) ? server : local;
};

/**
 * `setComment` に、つなぐ前の手元の文（`commentLocal`）を添える。値がその文のままなら添えない。
 */
const attachCommentLocals = (
    items: readonly StudyPendingOpInput[],
    localOf: (nodeId: string) => string | undefined,
): StudyPendingOpInput[] =>
    items.map((item) => {
        const split = splitPendingOpInput(item);
        if (split.op.type !== "setComment" || split.commentBase === undefined) return item;
        const local = localOf(split.op.nodeId);
        if (local === undefined || local === split.op.value) return item;
        return { ...split, commentLocal: local };
    });

/** `doc` に無い（または違う）解析結果を足す操作か。 */
const isNewAnalysis = (doc: StudyDocument, op: StudyOp): boolean => {
    if (op.type !== "putAnalysis") return false;
    if (
        !doc.layers.some(
            (layer) => layer.id === op.layerId || Object.hasOwn(layer.aliases ?? {}, op.layerId),
        ) ||
        !Object.hasOwn(doc.tree.nodes, op.nodeId)
    )
        return true;
    return applyStudyOp(doc, op) !== doc;
};

/**
 * `doc` から増えた・変わった解析結果と、`doc` に無いレイヤー・新しい結果を入れるレイヤーの
 * 作成だけを残す（統合先で消されたレイヤーも、新しい結果が届いたなら作り直す）。
 */
const newAnalysisOps = (doc: StudyDocument, ops: readonly StudyOp[]): StudyOp[] => {
    const results = ops.filter((op) => isNewAnalysis(doc, op));
    const layerIds = new Set(
        results.flatMap((op) => (op.type === "putAnalysis" ? [op.layerId] : [])),
    );
    return ops.filter(
        (op) =>
            (op.type === "ensureLayer" &&
                (layerIds.has(studyLayerId(op.spec)) ||
                    !doc.layers.some((layer) => layer.id === studyLayerId(op.spec)))) ||
            results.includes(op),
    );
};

function documentMergeOps(
    source: StudyDocument,
    target: StudyDocument,
    pending: readonly PendingStudyOp[],
): StudyOp[] {
    const converted = { ...source, layers: toStudyLayersV2(source.layers) };
    return diffWithAnalysisHistory(
        { ...source, layers: [] },
        converted,
        pending.map((item) => item.op),
        studyDocumentToOps(source, { mergeInto: target }),
    );
}

function diffWithAnalysisHistory(
    from: StudyDocument,
    to: StudyDocument,
    history: readonly StudyOp[],
    operations = diffStudyDocuments(from, to),
    unreproduced?: Set<string>,
): StudyOp[] {
    const owners = new Map<string, StudyDocument["layers"][number]>();
    for (const layer of to.layers) {
        owners.set(layer.id, layer);
        for (const alias of Object.keys(layer.aliases ?? {})) owners.set(alias, layer);
    }
    const writes = new Map<string, Map<string, StudyOp[]>>();
    for (const op of history) {
        if (op.type === "deleteLayer") writes.delete(owners.get(op.layerId)?.id ?? op.layerId);
        if (op.type === "deleteSubtree") {
            const removed = [op.nodeId];
            while (removed.length) {
                const id = removed.pop() as string;
                for (const nodes of writes.values()) nodes.delete(id);
                // 削除後に同じ手順を作り直すとノード ID も同じになる。
                const children = new Set(from.tree.nodes[id]?.children);
                for (const child of to.tree.nodes[id]?.children ?? []) children.add(child);
                removed.push(...children);
            }
        }
        if (op.type !== "putAnalysis") continue;
        const layer = owners.get(op.layerId);
        if (layer?.spec.version !== 2) continue;
        const nodes = writes.get(layer.id) ?? new Map<string, StudyOp[]>();
        const inputs = nodes.get(op.nodeId) ?? [];
        inputs.push(
            op.layerId === layer.id
                ? op
                : {
                      ...op,
                      layerId: layer.id,
                      result: { ...op.result, request: layer.aliases?.[op.layerId] },
                  },
        );
        nodes.set(op.nodeId, inputs);
        writes.set(layer.id, nodes);
    }
    // 完了範囲は各読みの送信時に決まるため、まとめた結果から逆算できない。
    return operations.flatMap((op): StudyOp[] => {
        if (op.type !== "putAnalysis") return [op];
        const inputs = writes.get(op.layerId)?.get(op.nodeId);
        const layer = owners.get(op.layerId);
        if (!layer || (!inputs && !unreproduced)) return [op];
        const before = from.layers.find((item) => item.id === layer.id)?.results[op.nodeId];
        const start = {
            ...to,
            layers: [{ ...layer, results: before ? { [op.nodeId]: before } : {} }],
        };
        const expected = canonicalJSON(layer.results[op.nodeId]);
        if (
            canonicalJSON(applyStudyOp(start, op).layers[0].results[op.nodeId] ?? null) === expected
        )
            return [op];
        if (inputs) {
            const replay = applyStudyOps(start, inputs);
            if (canonicalJSON(replay.layers[0].results[op.nodeId] ?? null) === expected)
                return inputs;
            const combined = [op, ...inputs];
            if (
                canonicalJSON(
                    applyStudyOps(start, combined).layers[0].results[op.nodeId] ?? null,
                ) === expected
            )
                return combined;
        }
        unreproduced?.add(layer.id + op.nodeId);
        return [op];
    });
}

/** ロック中・統合済みでも受け付ける、解析結果の操作か（何度当てても同じ結果になる）。 */
export const isStudyAnalysisOp = (op: StudyOp): boolean =>
    op.type === "ensureLayer" || op.type === "putAnalysis";

const mergedError = (into: string): StudySyncError =>
    new StudySyncError("merged", `Study was merged into ${into}`, { code: "studyMerged", into });

const lastSeqOf = (pending: readonly PendingStudyOp[]): number =>
    pending.length > 0 ? pending[pending.length - 1].seq : 0;

interface Entry {
    study: Pick<
        StoredStudy,
        "owner" | "serverRevision" | "remote" | "lastSyncedAt" | "deleting"
    > | null;
    /** 保存層から一度でも読んだか（読む前の `getStatus` は裏で読みに行く）。 */
    hydrated: boolean;
    pendingCount: number;
    status: StudySaveStatus;
    storageError: StudyStorageErrorCode | null;
    retrying: boolean;
    message: string | null;
    attempt: number;
    serverFailures: number;
    timer: unknown;
    timerAt: number;
    running: Promise<void> | null;
    rerun: boolean;
    force: boolean;
    writeChain: Promise<unknown>;
    viewChain: Promise<unknown>;
    listeners: Set<() => void>;
    open: boolean;
    /** 最後に `open` してから、サーバーの最新の内容を取り込んだか。 */
    pulled: boolean;
    /**
     * `pulled` を確かめ直すたびに進む番号。確かめ直す前に始めた取得が、あとから届いて
     * 「取り込み済み」にしてしまわないようにする。
     */
    pullEpoch: number;
    refreshTimer: unknown;
}

/** `hold`: 同じユーザーで 401 が続いているので、間隔が空くまで待っている（予約済み）。 */
type StepOutcome = "continue" | "done" | "retry" | "hold";

export function createStudySync(options: StudySyncOptions): StudySync {
    const { store } = options;
    const locks = options.locks ?? createInProcessLockManager();
    const channel = options.channel ?? null;
    const scheduler: StudyScheduler = options.scheduler ?? {
        setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
        clearTimeout: (handle) =>
            globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
    };
    const now = options.now ?? (() => Date.now());
    const randomId = options.randomId ?? (() => crypto.randomUUID());
    const flushDelayMs = options.flushDelayMs ?? 5000;
    const retryBaseMs = options.retryBaseMs ?? 2000;
    const retryMaxMs = options.retryMaxMs ?? 60_000;
    const stalledAfterFailures = options.stalledAfterFailures ?? 5;
    const stalledRetryMs = options.stalledRetryMs ?? 10 * 60_000;
    const isStalled = (serverFailures: number): boolean => serverFailures >= stalledAfterFailures;

    let session: StudySession | null = null;
    /** `setSession` が呼ばれたか（呼ばれるまではセッションの確認中）。 */
    let sessionKnown = false;
    let unauthorized = false;
    /**
     * 同じユーザーのまま 401 が続いている回数。応答が成功したとき・別のユーザーになったときに
     * 0 に戻る。
     */
    let authFailures = 0;
    /**
     * この時刻までは、サーバーへ送らない。
     *
     * 401 を受けてセッションを取り直した結果が同じユーザーだった（セッションは有効と言われるのに
     * API は 401 を返す。サーバー側の障害など）ときは、すぐに送り直さず、他の失敗と同じ間隔の
     * 空け方（最初の間隔から倍々、上限あり）で送り直す。待ち時間なしで再送を回し続けて、
     * 障害時の負荷を増やさないため。
     */
    let authHoldUntil = 0;
    /** 待機が明けたときに、開いているノートの取り込みをやり直すためのタイマー。 */
    let authResumeTimer: unknown = null;
    let disposed = false;
    /** 持ち主を決めて書き終えるまでの `createStudy`。引き継ぎはこれを待ってから匿名のノートを探す。 */
    const pendingCreates = new Set<Promise<unknown>>();

    /** 応答が成功したら、401 の続いた回数を忘れる（通常の送り方に戻る）。 */
    const noteResponse = <T extends { ok: boolean }>(response: T): T => {
        if (response.ok) {
            authFailures = 0;
            authHoldUntil = 0;
        }
        return response;
    };
    const api: StudyApi = {
        list: (...args) => options.api.list(...args).then(noteResponse),
        create: (...args) => options.api.create(...args).then(noteResponse),
        get: (...args) => options.api.get(...args).then(noteResponse),
        postOps: (...args) => options.api.postOps(...args).then(noteResponse),
        delete: (...args) => options.api.delete(...args).then(noteResponse),
        limits: (...args) => options.api.limits(...args).then(noteResponse),
    };
    const entries = new Map<string, Entry>();
    const eventListeners = new Set<(event: StudySyncEvent) => void>();
    const localWrites = new Set<Promise<unknown>>();

    const entryOf = (studyId: string): Entry => {
        let entry = entries.get(studyId);
        if (!entry) {
            entry = {
                study: null,
                hydrated: false,
                pendingCount: 0,
                status: INITIAL_STATUS,
                storageError: null,
                retrying: false,
                message: null,
                attempt: 0,
                serverFailures: 0,
                timer: null,
                timerAt: 0,
                running: null,
                rerun: false,
                force: false,
                writeChain: Promise.resolve(),
                viewChain: Promise.resolve(),
                listeners: new Set(),
                open: false,
                pulled: false,
                pullEpoch: 0,
                refreshTimer: null,
            };
            entries.set(studyId, entry);
        }
        return entry;
    };

    const emit = (event: StudySyncEvent): void => {
        for (const listener of [...eventListeners]) listener(event);
    };

    const statusOf = (
        entry: Pick<
            Entry,
            "study" | "pendingCount" | "storageError" | "retrying" | "message" | "serverFailures"
        >,
    ): StudySaveStatus =>
        deriveStudySaveStatus({
            study: entry.study,
            pendingCount: entry.pendingCount,
            sessionUserId: session?.userId ?? null,
            unauthorized,
            storageError: entry.storageError,
            retrying: entry.retrying,
            stalled: isStalled(entry.serverFailures),
            message: entry.message,
        });

    const refreshStatus = (studyId: string): void => {
        const entry = entryOf(studyId);
        const next = statusOf(entry);
        if (isSameStudySaveStatus(entry.status, next)) return;
        entry.status = next;
        for (const listener of [...entry.listeners]) listener();
    };

    const resetRetry = (entry: Entry): void => {
        entry.serverFailures = 0;
        entry.attempt = 0;
        entry.retrying = false;
        entry.message = null;
        clearTimer(entry);
    };

    const noteWriteResponse = (studyId: string, response: StudyApiResult<unknown>): void => {
        const entry = entryOf(studyId);
        if (response.ok) {
            resetRetry(entry);
            channel?.post({ type: "write-accepted", studyId });
        } else if (isRetryableServerFailure(response.status)) {
            entry.serverFailures += 1;
            if (entry.serverFailures === 1) options.onServerFailure?.();
        }
    };

    /** 保存層から読んだ状態を、表示用の写しに反映する。 */
    const observe = (studyId: string, study: StoredStudy | null, pendingCount: number): void => {
        const entry = entryOf(studyId);
        entry.study = study
            ? {
                  owner: study.owner,
                  serverRevision: study.serverRevision,
                  remote: study.remote,
                  lastSyncedAt: study.lastSyncedAt,
                  deleting: study.deleting,
              }
            : null;
        entry.hydrated = true;
        entry.pendingCount = study ? pendingCount : 0;
        refreshStatus(studyId);
    };

    /** 保存層に書き、書いたあとの状態を写しに反映し、他のタブへ知らせる。 */
    const mutate = async <T>(
        studyId: string,
        fn: (
            snapshot: StudyStoreSnapshot,
            existingImport: StoredStudy | null,
        ) => StudyStoreWrite<T>,
        importKey?: StudyImportKey,
    ): Promise<T> => {
        const { result, study, pendingCount, changed } = await store.transact(
            studyId,
            fn,
            importKey,
        );
        observe(studyId, study, pendingCount);
        if (changed) channel?.post({ type: "changed", studyId });
        return result;
    };

    const canSend = (study: Pick<StoredStudy, "owner">): boolean =>
        session !== null && !unauthorized && study.owner === session.userId;

    /** いまのセッションから見えるノートか（自分のノートか、匿名のノート）。 */
    const isVisible = (study: Pick<StoredStudy, "owner">): boolean =>
        study.owner === null || study.owner === (session?.userId ?? null);

    /** メモリ上の表示の状態（保存層が対応していないときの受け皿）。 */
    const fallbackViewStates = new Map<string, StudyViewState>();

    const markUnauthorized = (): void => {
        if (unauthorized) return;
        unauthorized = true;
        authFailures += 1;
        for (const studyId of entries.keys()) refreshStatus(studyId);
        emit({ type: "unauthorized" });
    };

    /**
     * サーバーから見たログイン状態（`verifySession` の結果）が、ノートの持ち主か。
     *
     * 違っていたら（別のタブでログアウトした・別のアカウントに切り替えた）、以後はサーバーから
     * 見たログイン状態に合わせ（保存の状態は `other_account` / `signed_out` になる）、画面にも
     * ログイン状態の取り直しを促す。知らせないと、画面は前の利用者のまま編集できる表示を続け、
     * 編集は「見えないノート」として拒否され続ける。
     */
    const isVerifiedOwner = (verified: StudySession | null, owner: string | null): boolean => {
        if ((verified?.userId ?? null) === owner) return true;
        if ((verified?.userId ?? null) !== (session?.userId ?? null)) {
            // `setSession` で別のユーザーに変わったときと同じ扱い。
            authFailures = 0;
            authHoldUntil = 0;
            for (const entry of entries.values()) {
                entry.pulled = false;
                entry.pullEpoch += 1;
            }
        }
        session = verified ? { userId: verified.userId } : null;
        unauthorized = false;
        for (const id of entries.keys()) refreshStatus(id);
        emit({ type: "unauthorized" });
        return false;
    };

    /**
     * `createStudy` で作るノートの持ち主と、それを決めたときのログイン状態（`basis`）。
     * 伝えられているログイン状態は、画面が取り直している間（別のタブでのアカウントの切り替えの
     * あとなど）は古いことがあるので、ログイン中と伝えられていればサーバーに確かめる。
     * 確かめられなければ、どのアカウントのものとも決めずに匿名にする。
     */
    const decideCreatedOwner = async (): Promise<{
        owner: string | null;
        basis: string | null;
    }> => {
        const current = session;
        if (current === null || !options.verifySession) {
            const userId = current?.userId ?? null;
            return { owner: userId, basis: userId };
        }
        let verified: StudySession | null;
        try {
            verified = await options.verifySession();
        } catch {
            return { owner: null, basis: current.userId };
        }
        // 確かめている間に `setSession` で変わっていたら、どちらのものとも言えない。
        if (session?.userId !== current.userId) return { owner: null, basis: null };
        isVerifiedOwner(verified, current.userId);
        const userId = verified?.userId ?? null;
        return { owner: userId, basis: userId };
    };

    const setRemote = (
        studyId: string,
        remote: (lastSeq: number, study: StoredStudy) => StudyRemoteState,
    ) =>
        mutate(studyId, (snapshot) => {
            if (!snapshot.study) return { result: undefined };
            return {
                study: {
                    ...snapshot.study,
                    remote: remote(lastSeqOf(snapshot.pending), snapshot.study),
                    inflight: null,
                },
                result: undefined,
            };
        });

    /**
     * 取得・作成・送信に共通の失敗の扱い。
     * `bodyLimit` は、本文が大きすぎた（413）ときに超えた上限の名前。
     */
    const handleFailure = async (
        studyId: string,
        failure: { status: number; error: StudyApiErrorBody },
        bodyLimit: StudyLimitName = "opsBatchBytes",
        sentSeq?: number,
    ): Promise<StepOutcome> => {
        const { status, error } = failure;
        const entry = entryOf(studyId);
        if (status === 401) {
            markUnauthorized();
            return "done";
        }
        if (status === 410) {
            await setRemote(studyId, () => ({ state: "deleted" }));
            return "done";
        }
        if (status === 413) {
            await setRemote(studyId, (atSeq, study) => ({
                state: "limit_exceeded",
                limit: bodyLimit,
                atSeq: sentSeq ?? atSeq,
                locallyValid: isLocallyValid(study.doc),
                rejectedAt: now(),
            }));
            return "done";
        }
        if (status === 422) {
            await setRemote(studyId, (atSeq, study) => ({
                state: "limit_exceeded",
                limit: error.limit ?? "unknown",
                atSeq,
                locallyValid: isLocallyValid(study.doc),
                rejectedAt: now(),
            }));
            return "done";
        }
        if (isTransient(status)) {
            entry.message = describeError(status, error);
            return "retry";
        }
        // 400（入力不正）、403（`ORIGIN_FORBIDDEN`）、409 `ID_CONFLICT` など、同じ内容を
        // 送り直しても通らない失敗。再送を止めて「保存に失敗」にする。送信待ちの操作は残す。
        await setRemote(studyId, (atSeq, study) => ({
            state: "rejected",
            code: error.error ?? `HTTP_${status}`,
            message: describeError(status, error),
            atSeq,
            locallyValid: isLocallyValid(study.doc),
        }));
        return "done";
    };

    const newStoredStudy = (
        doc: StudyDocument,
        owner: string | null,
        serverRevision: number | null,
    ): StoredStudy => {
        const timestamp = now();
        return {
            recordVersion: STUDY_RECORD_VERSION,
            id: doc.id,
            owner,
            doc,
            serverRevision,
            inflight: null,
            remote: { state: "ok" },
            mergedInto: null,
            deleting: false,
            originKey: studyOriginKey(doc.origin.kind, doc.origin.ref),
            createdAt: timestamp,
            updatedAt: timestamp,
            lastSyncedAt: serverRevision === null ? null : timestamp,
        };
    };

    /**
     * サーバーの文書の上に、未送信の操作を再適用する。
     * サーバーの文書を変えない操作（既に反映済みなど）は送信待ちから落とす。
     */
    const rebaseOnto = async (
        studyId: string,
        detail: StudyDetail,
        /**
         * 送信待ちに無いローカルの成果（作成時に送らなかったレイヤーと結果など）も、
         * サーバーの文書に足す操作として送信待ちに積む（消す操作は作らない）。
         */
        keepLocalDocument = false,
    ): Promise<boolean | "stale"> => {
        const changed = await mutate(studyId, (snapshot): StudyStoreWrite<boolean | "stale"> => {
            if (!snapshot.study) return { result: false };
            // 手元より古い内容（遅れて届いた応答など）の上に当て直すと、受理済みの変更が巻き戻る。
            const known = snapshot.study.serverRevision;
            if (known !== null && detail.revision < known) return { result: "stale" };
            const pending = keepLocalDocument
                ? snapshot.pending.filter((item) => !isStudyAnalysisOp(item.op))
                : snapshot.pending;
            const rebased = applyEffectiveOps(toStudyDocument(detail), pending, {
                rebase: true,
            });
            const extra = keepLocalDocument
                ? applyEffectiveOps(
                      rebased.doc,
                      documentMergeOps(snapshot.study.doc, rebased.doc, snapshot.pending),
                  )
                : { doc: rebased.doc, effective: [] };
            const doc = preserveAiOrder(extra.doc, snapshot.study.doc);
            const effective = [...rebased.effective, ...extra.effective];
            return {
                study: {
                    ...snapshot.study,
                    doc,
                    serverRevision: detail.revision,
                    createBoundary: undefined,
                    inflight: null,
                    updatedAt: now(),
                    lastSyncedAt: effective.length === 0 ? now() : snapshot.study.lastSyncedAt,
                },
                removeOpsUpTo: lastSeqOf(snapshot.pending),
                appendOps: effective,
                result: true,
            };
        });
        if (changed === true) emit({ type: "document", studyId, origin: "remote" });
        return changed;
    };

    const convertLayers = async (
        studyId: string,
        selectedAi: string | null,
        requireOpen: boolean,
    ): Promise<boolean> => {
        const skipped = new Set<string>();
        const conflicts = new Set<string>();
        let retry = false;
        try {
            const initial = await store.read(studyId);
            if (
                initial.study &&
                canSend(initial.study) &&
                !entryOf(studyId).retrying &&
                (initial.pending.length || initial.study.serverRevision === null)
            )
                await runSync(studyId, false);
            await locks.request(lockName(studyId), async () => {
                for (;;) {
                    const { study, pending } = await store.read(studyId);
                    if (
                        (requireOpen && !entryOf(studyId).open) ||
                        !study ||
                        study.deleting ||
                        study.mergedInto ||
                        !isVisible(study)
                    )
                        return;
                    const sources = study.doc.layers.filter(
                        (layer) => layer.spec.version === 1 && !skipped.has(layer.id),
                    );
                    const source =
                        sources.find((layer) => studyAiKey(layer) === selectedAi) ?? sources[0];
                    if (!source) return;
                    const op: StudyOp = {
                        type: "convertLayer",
                        from: source.id,
                        mode: legacyStudyMode(source),
                        display: studyConversionDisplay(source),
                    };
                    if (study.owner === null && study.serverRevision === null) {
                        const changed = await mutate(studyId, (snapshot) => {
                            const local = snapshot.study;
                            if (
                                !local ||
                                local.owner !== null ||
                                local.deleting ||
                                local.mergedInto
                            )
                                return { result: false };
                            const doc = preserveAiOrder(
                                applyStudyOpsStrict(local.doc, [op]),
                                local.doc,
                            );
                            return {
                                study: {
                                    ...local,
                                    doc,
                                    updatedAt: Math.max(local.updatedAt + 1, now()),
                                },
                                result: true,
                            };
                        });
                        if (!changed) return;
                        emit({ type: "document", studyId, origin: "local" });
                        continue;
                    }
                    if (
                        !canSend(study) ||
                        study.serverRevision === null ||
                        study.inflight ||
                        pending.length ||
                        study.remote.state !== "ok"
                    ) {
                        retry = canSend(study) && study.remote.state === "ok";
                        return;
                    }
                    const response = await api.postOps(studyId, {
                        batchId: randomId(),
                        expectedRevision: study.serverRevision,
                        ops: [op],
                    });
                    if (!response.ok && response.status === 409 && !conflicts.has(source.id)) {
                        conflicts.add(source.id);
                    } else if (!response.ok) {
                        if (
                            response.status >= 400 &&
                            response.status < 500 &&
                            response.status !== 409
                        ) {
                            skipped.add(source.id);
                            continue;
                        }
                        retry = true;
                        return;
                    }
                    const fetched = await api.get(studyId);
                    if (!fetched.ok) {
                        retry = fetched.status === 409 || isTransient(fetched.status);
                        return;
                    }
                    if (!canSend(study)) return;
                    if (
                        (response.ok &&
                            fetched.data.study.layers.some((layer) => layer.id === source.id)) ||
                        (await rebaseOnto(studyId, fetched.data.study)) !== true
                    ) {
                        retry = true;
                        return;
                    }
                }
            });
        } catch {
            retry = true;
        }
        return retry;
    };

    /** 同じ元棋譜の既存ノートに、手元の成果を操作として統合する（設計書 7.2 の 4）。 */
    const mergeInto = async (study: StoredStudy, existingStudyId: string): Promise<StepOutcome> => {
        const fetched = await api.get(existingStudyId);
        if (!fetched.ok) {
            if (fetched.status === 401) {
                markUnauthorized();
                return "done";
            }
            if (isTransient(fetched.status)) {
                entryOf(study.id).message = describeError(fetched.status, fetched.error);
                return "retry";
            }
            await setRemote(study.id, (atSeq) => ({
                state: "rejected",
                code: "ORIGIN_EXISTS",
                message: "同じ棋譜の既存の研究ノートを取得できませんでした",
                atSeq,
            }));
            return "done";
        }
        const target = fetched.data.study;
        if (target.startSfen !== study.doc.startSfen) {
            await setRemote(study.id, (atSeq) => ({
                state: "rejected",
                code: "ORIGIN_MISMATCH",
                message: "同じ棋譜の既存の研究ノートと開始局面が一致しません",
                atSeq,
            }));
            return "done";
        }
        // まず元のノートを「統合済み（取り込み待ち）」にする。この 1 トランザクション以降、
        // 元のノートへの編集は拒否されるので、取り込みから漏れる編集は生まれない。
        // それより前に保存された編集は、元のノートの文書に入っている（下で読み直す）。
        await mutate(study.id, (snapshot) => {
            if (!snapshot.study) return { result: undefined };
            return {
                study: {
                    ...snapshot.study,
                    mergedInto: existingStudyId,
                    mergePending: true,
                    inflight: null,
                    updatedAt: now(),
                },
                result: undefined,
            };
        });
        emit({ type: "merged", studyId: study.id, into: existingStudyId });
        return finishMerge(study.id, existingStudyId, target);
    };

    /**
     * 統合済みにした元のノートの成果を、統合先に操作として積む。
     * 元のノートの最新の文書から作るので、途中で閉じられてもやり直せる（操作は冪等）。
     */
    const finishMerge = async (
        studyId: string,
        targetId: string,
        fetchedTarget: StudyDetail | null,
        /**
         * 一度取り込んだときの元のノートの文書（そのあとに元のノートへ解析結果が届いたとき）。
         * 渡すと、そこから増えた・変わった解析結果だけを取り込む。全体を取り込み直すと、
         * その間に統合先で消したコメント・枝・結果が戻ってしまう。
         */
        imported: StudyDocument | null = null,
    ): Promise<StepOutcome> => {
        const { study: source, pending: sourceHistory } = await store.read(studyId);
        if (!source) return "done";
        let target = fetchedTarget;
        const cached = (await store.read(targetId)).study;
        const localLegacy = cached?.doc.layers.some((layer) => layer.spec.version === 1);
        if (target === null && (!cached || localLegacy)) {
            const fetched = await api.get(targetId);
            if (!fetched.ok) {
                if (fetched.status === 401) {
                    markUnauthorized();
                    return "done";
                }
                if (fetched.status === 409) return "retry";
                return handleFailure(studyId, fetched);
            }
            target = fetched.data.study;
        }
        let retryConversion = false;
        if (localLegacy || target?.layers.some((layer) => layer.spec.version === 1)) {
            if (target) {
                const detail = target;
                await locks.request(lockName(targetId), async () => {
                    const seeded = await mutate(targetId, (snapshot) =>
                        snapshot.study
                            ? { result: false }
                            : {
                                  study: newStoredStudy(
                                      toStudyDocument(detail),
                                      source.owner,
                                      detail.revision,
                                  ),
                                  result: true,
                              },
                    );
                    if (!seeded) await rebaseOnto(targetId, detail);
                });
            }
            retryConversion = await convertLayers(targetId, null, false);
        }
        const seed = target;
        const applied = await mutate<boolean | "limit">(targetId, (snapshot) => {
            const base =
                snapshot.study ??
                (seed ? newStoredStudy(toStudyDocument(seed), source.owner, seed.revision) : null);
            if (!base) return { result: false };
            // 同じノードの両方にコメントがあれば、統合先のコメントを消さずにつなぐ。
            const all = documentMergeOps(source.doc, base.doc, sourceHistory);
            const ops = imported
                ? newAnalysisOps({ ...imported, layers: toStudyLayersV2(imported.layers) }, all)
                : all;
            const ids = new Set(base.doc.layers.map((layer) => layer.id));
            const blocked = new Set<string>();
            const fitting = ops.filter((op) => {
                if (op.type === "ensureLayer") {
                    const id = studyLayerId(op.spec);
                    if (!ids.has(id) && ids.size >= STUDY_LIMITS.layersPerStudy) {
                        blocked.add(id);
                        return false;
                    }
                    ids.add(id);
                }
                return op.type !== "putAnalysis" || !blocked.has(op.layerId);
            });
            const { doc, effective } = applyEffectiveOps(base.doc, fitting);
            const sourceNodes = source.doc.tree.nodes;
            return {
                study: { ...base, doc, updatedAt: now() },
                appendOps: effective.map((item) => {
                    const split = splitPendingOpInput(item);
                    if (split.op.type !== "setComment") return item;
                    const { nodeId } = split.op;
                    return Object.hasOwn(sourceNodes, nodeId)
                        ? { ...split, commentAppend: sourceNodes[nodeId].comment }
                        : item;
                }),
                result: blocked.size ? "limit" : true,
            };
        });
        if (!applied) return "retry";
        emit({ type: "document", studyId: targetId, origin: "local" });
        if (!entryOf(targetId).retrying) schedule(targetId, 0);
        if (retryConversion) return "retry";
        // 読んだあとに元のノートへ解析結果が届いていたら（`applyOps` を参照）、取り込み直す。
        const settled = await mutate(studyId, (snapshot) => {
            if (!snapshot.study) return { result: true };
            if (snapshot.study.updatedAt !== source.updatedAt) return { result: false };
            return {
                study: {
                    ...snapshot.study,
                    mergePending: false,
                    ...(applied === "limit"
                        ? {
                              mergedInto: null,
                              remote: {
                                  state: "limit_exceeded" as const,
                                  limit: "layersPerStudy",
                                  atSeq: lastSeqOf(snapshot.pending),
                              },
                          }
                        : {}),
                },
                removeOpsUpTo: applied === "limit" ? undefined : lastSeqOf(snapshot.pending),
                result: true,
            };
        });
        if (!settled)
            return finishMerge(studyId, targetId, null, applied === "limit" ? null : source.doc);
        return "done";
    };

    const createRemote = async (
        study: StoredStudy,
        pending: readonly PendingStudyOp[],
        run: { conflicts: number; recreated: boolean },
    ): Promise<StepOutcome> => {
        if (options.verifySession) {
            // 別のタブでアカウントが切り替わっていないか、作成の直前に確かめる。
            let verified: StudySession | null;
            try {
                verified = await options.verifySession();
            } catch (error) {
                entryOf(study.id).message = error instanceof Error ? error.message : String(error);
                return "retry";
            }
            // 持ち主でなければ送らない。
            if (!isVerifiedOwner(verified, study.owner)) return "done";
        }
        const boundary = study.createBoundary ?? { doc: study.doc, lastSeq: lastSeqOf(pending) };
        const initial = convertCreateDocument(boundary.doc);
        const empty = { ...initial, layers: [] };
        const unreproduced = new Set<string>();
        const initialHistory = pending
            .filter((item) => item.seq <= boundary.lastSeq)
            .map((item) => item.op);
        // 統合する旧層は作成中に個別に削除できるよう、作成後に残った層から結果を送る。
        const nativeLayers = boundary.doc.layers.filter((layer) => layer.spec.version === 2);
        const native = { ...initial, layers: nativeLayers };
        diffWithAnalysisHistory(
            empty,
            native,
            initialHistory,
            diffStudyDocuments(empty, native),
            unreproduced,
        );
        const sentDoc = createSeedDocument(
            {
                ...initial,
                layers: initial.layers.map((layer) => ({
                    ...layer,
                    results:
                        layer.spec.version === 1
                            ? layer.results
                            : (nativeLayers.find((item) => item.id === layer.id)?.results ?? {}),
                })),
            },
            unreproduced,
            study.owner,
        );
        if (!sentDoc)
            return handleFailure(
                study.id,
                { status: 413, error: { error: "PAYLOAD_TOO_LARGE" } },
                "createBodyBytes",
                boundary.lastSeq,
            );
        // 確かめてから作成が届くまでの間の切り替えは、サーバーが持ち主を照合して断る（OWNER_MISMATCH）。
        if (!study.createBoundary) {
            await mutate(study.id, (snapshot) => ({
                ...(snapshot.study && { study: { ...snapshot.study, createBoundary: boundary } }),
                result: undefined,
            }));
        }
        const response = await api.create(toCreateRequest(sentDoc, study.owner));
        noteWriteResponse(study.id, response);
        let existing: StudyDetail | undefined;
        if (response.ok && response.data.existing) {
            // 同じ ID のノートが既にある（作成の応答が届かなかった再送など）。サーバーの中身は
            // 分からない（他の端末が変えているかもしれない）ので、最新の文書を取得し、
            // 未送信の操作をその上に再適用してから続ける（409 のときと同じ）。
            const fetched = await api.get(study.id);
            if (!fetched.ok) return handleGetFailure(study.id, fetched, run);
            if (!study.createBoundary) {
                await rebaseOnto(study.id, fetched.data.study, true);
                return "continue";
            }
            existing = fetched.data.study;
        }
        if (response.ok) {
            const { revision } = response.data;
            await mutate(study.id, (snapshot) => {
                if (!snapshot.study) return { result: undefined };
                // 作成中に届いた読みも完了範囲を失わないよう、元の操作から当て直す。
                const changes = snapshot.pending.filter((item) => item.seq > boundary.lastSeq);
                const final = snapshot.study.doc;
                const desired = convertCreateDocument(final, sentDoc.layers);
                const structural = changes.flatMap((item): StudyPendingOpInput[] => {
                    const { op } = item;
                    if (op.type === "deleteLayer") {
                        const layer = sentDoc.layers.find(
                            (item) =>
                                item.id === op.layerId ||
                                Object.hasOwn(item.aliases ?? {}, op.layerId),
                        );
                        if (
                            !layer ||
                            (layer.id !== op.layerId &&
                                desired.layers.some((other) => other.id === layer.id))
                        )
                            return [];
                        return [{ ...op, layerId: layer.id }];
                    }
                    return isStudyAnalysisOp(op) ? [] : [item];
                });
                const base = applyEffectiveOps(sentDoc, structural);
                const history = [
                    ...studyDocumentToOps(boundary.doc).filter(isStudyAnalysisOp),
                    ...studyDocumentToOps(final).filter(isStudyAnalysisOp),
                    ...snapshot.pending.map((item) => item.op),
                ];
                const remaining = diffWithAnalysisHistory(base.doc, desired, history);
                const rebased = applyEffectiveOps(base.doc, remaining);
                const writes = [...base.effective, ...rebased.effective];
                const { doc, effective } = existing
                    ? applyEffectiveOps(toStudyDocument(existing), writes, { rebase: true })
                    : { doc: rebased.doc, effective: writes };
                return {
                    study: {
                        ...snapshot.study,
                        createBoundary: undefined,
                        doc,
                        serverRevision: existing?.revision ?? revision,
                        inflight: null,
                        remote: { state: "ok" },
                        lastSyncedAt: effective.length === 0 ? now() : snapshot.study.lastSyncedAt,
                    },
                    removeOpsUpTo: lastSeqOf(snapshot.pending),
                    appendOps: effective,
                    result: undefined,
                };
            });
            return "continue";
        }
        if (response.status >= 400 && response.status < 500) {
            await mutate(study.id, (snapshot) => ({
                ...(snapshot.study && { study: { ...snapshot.study, createBoundary: undefined } }),
                result: undefined,
            }));
        }
        if (response.status === 409 && response.error.error === "OWNER_MISMATCH") {
            // 直前の確認のあとでアカウントが切り替わっていた。確かめ直して画面に取り直しを促し、
            // 持ち主でログインし直すまで送らない。
            if (!options.verifySession) {
                emit({ type: "unauthorized" });
                return "done";
            }
            try {
                // 確かめ直すと持ち主に戻っていた（もう一度切り替えた）なら、作り直す。
                return isVerifiedOwner(await options.verifySession(), study.owner)
                    ? "retry"
                    : "done";
            } catch (error) {
                entryOf(study.id).message = error instanceof Error ? error.message : String(error);
                return "retry";
            }
        }
        if (response.status === 409 && response.error.error === "ORIGIN_EXISTS") {
            const existingStudyId = response.error.existingStudyId;
            if (isStudyUuid(existingStudyId) && existingStudyId !== study.id) {
                return mergeInto(study, existingStudyId);
            }
        }
        // 作成 API が無い（backend 未接続）場合は、あとで試し直す。
        if (response.status === 404) {
            entryOf(study.id).message = describeError(response.status, response.error);
            return "retry";
        }
        return handleFailure(study.id, response, "createBodyBytes", boundary.lastSeq);
    };

    const sendBatch = async (
        study: StoredStudy,
        pending: readonly PendingStudyOp[],
        run: { conflicts: number; recreated: boolean },
    ): Promise<StepOutcome> => {
        const studyId = study.id;
        const revision = study.serverRevision as number;
        let inflight = study.inflight;
        if (inflight && !pending.some((item) => item.seq <= (inflight?.lastSeq ?? 0))) {
            inflight = null;
        }
        if (!inflight) {
            const batch = {
                batchId: randomId(),
                expectedRevision: revision,
                lastSeq: pickBatchLastSeq(pending),
            };
            // 送る前に記録する。応答が届かなくても、同じ batchId・同じ操作で送り直せる。
            await mutate(studyId, (snapshot) =>
                snapshot.study
                    ? { study: { ...snapshot.study, inflight: batch }, result: undefined }
                    : { result: undefined },
            );
            inflight = batch;
        }
        const batchLastSeq = inflight.lastSeq;
        const ops = pending.filter((item) => item.seq <= batchLastSeq).map((item) => item.op);
        const response = await api.postOps(studyId, {
            batchId: inflight.batchId,
            expectedRevision: inflight.expectedRevision,
            ops,
        });
        noteWriteResponse(studyId, response);
        if (response.ok) {
            // `replayed: true`（応答が届かなかった再送）も受理済みとして扱う。
            const accepted = response.data.revision;
            await mutate(studyId, (snapshot) => {
                if (!snapshot.study) return { result: undefined };
                return {
                    study: {
                        ...snapshot.study,
                        serverRevision: Math.max(snapshot.study.serverRevision ?? 0, accepted),
                        inflight: null,
                        remote: { state: "ok" },
                        lastSyncedAt: now(),
                    },
                    removeOpsUpTo: batchLastSeq,
                    result: undefined,
                };
            });
            return "continue";
        }
        if (response.status === 409) {
            run.conflicts += 1;
            if (run.conflicts > MAX_CONFLICTS_PER_RUN) {
                entryOf(studyId).message = "他の端末の変更との競合が続いています";
                return "retry";
            }
            const fetched = await api.get(studyId);
            if (fetched.ok) {
                await rebaseOnto(studyId, fetched.data.study);
                return "continue";
            }
            return handleGetFailure(studyId, fetched, run);
        }
        if (response.status === 404) {
            return handleMissing(studyId, run);
        }
        return handleFailure(studyId, response);
    };

    /** サーバーに無い（404）。ローカルの成果から作り直す。繰り返すなら拒否として止める。 */
    const handleMissing = async (
        studyId: string,
        run: { recreated: boolean },
    ): Promise<StepOutcome> => {
        if (run.recreated) {
            await setRemote(studyId, (atSeq) => ({
                state: "rejected",
                code: "NOT_FOUND",
                message: "サーバーに研究ノートが見つかりません",
                atSeq,
            }));
            return "done";
        }
        run.recreated = true;
        await mutate(studyId, (snapshot) =>
            snapshot.study
                ? {
                      study: { ...snapshot.study, serverRevision: null, inflight: null },
                      result: undefined,
                  }
                : { result: undefined },
        );
        return "continue";
    };

    const handleGetFailure = (
        studyId: string,
        failure: Extract<StudyApiResult<unknown>, { ok: false }>,
        run: { recreated: boolean },
    ): Promise<StepOutcome> =>
        failure.status === 404 ? handleMissing(studyId, run) : handleFailure(studyId, failure);

    /**
     * サーバーに操作を拒否された（上限超過・入力不正）あとの復帰。
     * サーバーの最新の文書を取得し、その上に送信待ちを再適用した文書を新しいローカルの文書とし、
     * 送信待ちを「サーバーの文書 → その文書」の差分で置き換える。利用者がローカルで超過を
     * 解消していれば（短く直す、枝を消すなどの操作が送信待ちにあれば）、次の送信で通る。
     */
    const rebuildPending = async (
        studyId: string,
        run: { recreated: boolean },
    ): Promise<StepOutcome> => {
        const fetched = await api.get(studyId);
        if (!fetched.ok) return handleGetFailure(studyId, fetched, run);
        const detail = fetched.data.study;
        const changed = await mutate(studyId, (snapshot) => {
            if (!snapshot.study) return { result: false };
            const serverDoc = toStudyDocument(detail);
            // まず送信待ちをサーバーの最新の文書に再適用する（他の端末の変更は残る。サーバー側が
            // 優先度で勝つ解析結果はサーバーのものになる）。その結果とサーバーの文書の差分に
            // 畳むことで、拒否された途中の操作（長すぎたコメントなど）を引きずらずに、最終的な
            // 状態だけを送る。ローカルに無いことを理由にした削除は作らない: 削除になるのは、
            // 送信待ちに明示的な削除の操作があるものだけ。
            const pendingOps = snapshot.pending.map((item) => item.op);
            const rebased = applyEffectiveOps(serverDoc, snapshot.pending, { rebase: true });
            // 送信待ちの中の明示的な削除（サーバーの文書に対象があるもの）は、差分に畳まずに
            // 先頭でそのまま送る。「消して同じものを作り直す」操作（大きくなりすぎたレイヤーの
            // 結果を消して作り直す、枝を消して同じ手順で作り直す）は、再適用後の文書に同じ ID が
            // 残るので、差分だけでは削除が消えて旧い結果や表示名が戻ってしまうため。
            const explicitDeletes = applyEffectiveOps(
                serverDoc,
                pendingOps.filter(
                    (op) =>
                        (op.type === "deleteLayer" &&
                            serverDoc.layers.some((layer) => layer.id === op.layerId)) ||
                        (op.type === "deleteSubtree" &&
                            op.nodeId !== serverDoc.tree.rootId &&
                            Object.hasOwn(serverDoc.tree.nodes, op.nodeId)),
                ),
            );
            // 残りは「サーバーの文書にその削除を適用した文書 → 再適用後の文書」の差分。
            const { doc, effective: folded } = applyEffectiveOps(serverDoc, [
                ...explicitDeletes.effective,
                ...diffWithAnalysisHistory(explicitDeletes.doc, rebased.doc, pendingOps),
            ]);
            // 差分に畳むと、当て直しでつないだコメントの手元の原文が落ちるので、付け直す。
            const locals = new Map<string, string>();
            for (const item of rebased.effective) {
                const { op, commentLocal } = splitPendingOpInput(item);
                if (op.type !== "setComment") continue;
                if (commentLocal === undefined) locals.delete(op.nodeId);
                else locals.set(op.nodeId, commentLocal);
            }
            const effective = attachCommentLocals(folded, (nodeId) => locals.get(nodeId));
            return {
                study: {
                    ...snapshot.study,
                    doc,
                    serverRevision: detail.revision,
                    createBoundary: undefined,
                    inflight: null,
                    remote: { state: "ok" },
                    updatedAt: now(),
                },
                removeOpsUpTo: lastSeqOf(snapshot.pending),
                appendOps: effective,
                result: true,
            };
        });
        if (changed) emit({ type: "document", studyId, origin: "remote" });
        return "continue";
    };

    const deleteRemote = async (study: StoredStudy): Promise<StepOutcome> => {
        const studyId = study.id;
        const response = await api.delete(studyId);
        noteWriteResponse(studyId, response);
        if (!response.ok && response.status === 404 && options.verifySession) {
            // 404 は「既に無い」だけでなく「いまのセッションのノートではない」でも返る。別のタブで
            // アカウントが切り替わっていたら、持ち主のノートはサーバーに残っている。その場合は
            // ローカルのレコードを消さず、削除待ちのまま残す（持ち主でログインし直したときに送り直す）。
            let verified: StudySession | null;
            try {
                verified = await options.verifySession();
            } catch (error) {
                entryOf(studyId).message = error instanceof Error ? error.message : String(error);
                return "retry";
            }
            if (!isVerifiedOwner(verified, study.owner)) return "done";
        }
        if (response.ok || response.status === 404 || response.status === 410) {
            await mutate(studyId, () => ({ study: null, result: undefined }));
            emit({ type: "removed", studyId });
            return "done";
        }
        if (response.status === 401) {
            markUnauthorized();
            return "done";
        }
        entryOf(studyId).message = describeError(response.status, response.error);
        return "retry";
    };

    /**
     * 作成が拒否された（上限超過・入力不正）ノートの作成を、明示の再試行なしで送り直してよいか。
     * - 拒否の時点でローカルの検証が通っていなかった（内容に問題がある）場合:
     *   検証が通るようになったとき（内容の問題が直ったとき）だけ。
     * - ローカルでは判定できない上限（ノートの件数など）の場合: 一定の間隔を空けてから。
     * - それ以外（ローカルの検証は通るのに入力不正で拒否された）: 明示の再試行だけ。
     */
    const shouldRetryCreate = (study: StoredStudy, lastSeq: number): boolean => {
        const { remote } = study;
        if (remote.state !== "limit_exceeded" && remote.state !== "rejected") return true;
        if (remote.state === "limit_exceeded" && remote.limit === "createBodyBytes")
            return lastSeq > remote.atSeq;
        if (remote.locallyValid === false) return isLocallyValid(study.doc);
        if (remote.state === "limit_exceeded" && remote.rejectedAt !== undefined) {
            return now() - remote.rejectedAt >= CREATE_RETRY_INTERVAL_MS;
        }
        return false;
    };

    /** ロックの中で、送れるものが無くなるまで送る。 */
    const syncLocked = async (studyId: string, force: boolean): Promise<StepOutcome> => {
        const run = { conflicts: 0, recreated: false };
        let forced = force;
        for (let step = 0; step < MAX_SYNC_STEPS; step++) {
            const { study, pending } = await store.read(studyId);
            observe(studyId, study, pending.length);
            if (!study) return "done";
            if (study.mergedInto !== null) {
                // 統合先への取り込みが途中なら、続きを行う。
                if (study.mergePending && canSend(study)) {
                    return finishMerge(studyId, study.mergedInto, null);
                }
                return "done";
            }
            if (!canSend(study)) return "done";
            // 同じユーザーで 401 が続いている間は、間隔が空くまで送らない。
            const authHoldMs = authHoldUntil - now();
            if (authHoldMs > 0) {
                schedule(studyId, authHoldMs);
                // 送るものがあるのに待っているときだけ、待っていることを状態に出す。
                return pending.length > 0 || study.serverRevision === null ? "hold" : "done";
            }
            if (study.deleting) return deleteRemote(study);
            if (study.remote.state === "deleted") return "done";
            if (study.remote.state === "limit_exceeded" || study.remote.state === "rejected") {
                // 同じ内容を送り直しても通らない。新しい操作が積まれるか、明示の再試行まで待つ。
                if (study.serverRevision === null) {
                    // 作成が拒否されたノートは、編集のたびに作成（ツリーの全体）を送り直さない。
                    if (!forced && !shouldRetryCreate(study, lastSeqOf(pending))) return "done";
                } else {
                    if (!forced && lastSeqOf(pending) <= study.remote.atSeq) return "done";
                    // 拒否された操作の列は引きずらない。サーバーの最新の文書といまのローカルの
                    // 文書の差分から、送信待ちを作り直してから送る。
                    forced = false;
                    const rebuilt = await rebuildPending(studyId, run);
                    if (rebuilt !== "continue") return rebuilt;
                    continue;
                }
            }
            forced = false;

            let outcome: StepOutcome;
            if (study.serverRevision === null) {
                outcome = await createRemote(study, pending, run);
            } else if (pending.length === 0) {
                return "done";
            } else {
                outcome = await sendBatch(study, pending, run);
            }
            if (outcome !== "continue") return outcome;
        }
        return "retry";
    };

    const clearTimer = (entry: Entry): void => {
        if (entry.timer !== null) {
            scheduler.clearTimeout(entry.timer);
            entry.timer = null;
        }
    };

    function schedule(studyId: string, delayMs: number): void {
        if (disposed) return;
        const entry = entryOf(studyId);
        const at = now() + delayMs;
        // 既に同じか早い時刻に予定があれば、そのまま（間引き）。
        if (entry.timer !== null && entry.timerAt <= at) return;
        clearTimer(entry);
        entry.timerAt = at;
        entry.timer = scheduler.setTimeout(() => {
            entry.timer = null;
            void runSync(studyId, false);
        }, delayMs);
    }

    function runSync(studyId: string, force: boolean): Promise<void> {
        const entry = entryOf(studyId);
        if (force) entry.force = true;
        if (entry.running) {
            // 1 つのノートにつき送信は 1 つ。終わったらもう一度回す。
            entry.rerun = true;
            return entry.running;
        }
        const running = (async () => {
            try {
                do {
                    entry.rerun = false;
                    const forced = entry.force;
                    entry.force = false;
                    let outcome: StepOutcome;
                    try {
                        outcome = await locks.request(lockName(studyId), () =>
                            syncLocked(studyId, forced),
                        );
                    } catch (error) {
                        outcome = "retry";
                        entry.message = error instanceof Error ? error.message : String(error);
                        if (error instanceof StudyStorageError) entry.storageError = error.code;
                    }
                    if (outcome === "hold") {
                        // 待機が明けたら送る（予約済み）。保存の状態は「再送待ち」にする。
                        entry.retrying = true;
                        refreshStatus(studyId);
                        return;
                    }
                    if (outcome === "retry") {
                        entry.attempt += 1;
                        const stalled = isStalled(entry.serverFailures);
                        const delay = stalled
                            ? stalledRetryMs
                            : Math.min(retryMaxMs, retryBaseMs * 2 ** (entry.attempt - 1));
                        if (stalled) clearTimer(entry);
                        entry.retrying = true;
                        refreshStatus(studyId);
                        if (entry.force) continue;
                        schedule(studyId, delay);
                        return;
                    }
                    entry.attempt = 0;
                    entry.retrying = false;
                    entry.message = null;
                    entry.storageError = null;
                    refreshStatus(studyId);
                } while (entry.rerun && !disposed);
            } finally {
                entry.running = null;
            }
        })();
        entry.running = running;
        return running;
    }

    /**
     * サーバーの最新の内容を取り込む（ロックの中で）。
     * @returns `fetched`: 取り込めた（内容が同じだった場合を含む）。`inflight`: 応答待ちの
     *   バッチがあるので、送信側に任せた。`skipped`: 取り込めなかった・取り込む相手がいない。
     */
    const pullLocked = async (studyId: string): Promise<"fetched" | "inflight" | "skipped"> => {
        const { study, pending } = await store.read(studyId);
        observe(studyId, study, pending.length);
        if (!study || study.mergedInto !== null || study.deleting) return "skipped";
        if (!canSend(study) || study.serverRevision === null) return "skipped";
        // 同じユーザーで 401 が続いている間は、取得も間隔が空くまで待つ（待機が明けたときに、
        // 開いているノートを取り込み直す。`setSession` を参照）。
        if (now() < authHoldUntil) return "skipped";
        if (study.remote.state === "deleted") return "skipped";
        // 応答待ちのバッチがあるときは、送信側の再送（replayed / 409）に任せる。
        if (study.inflight !== null) return "inflight";
        const fetched = await api.get(studyId);
        if (fetched.ok) {
            // 手元より古い内容は取り込まない（取り込み済みとも扱わない）。取得の間に別のタブが
            // 先へ進めていることもある（ロックがタブをまたがない環境）ので、読み直して比べる。
            const latest = (await store.read(studyId)).study?.serverRevision ?? null;
            const known = Math.max(study.serverRevision, latest ?? 0);
            if (fetched.data.study.revision < known) return "skipped";
            if (fetched.data.study.revision !== study.serverRevision) {
                if ((await rebaseOnto(studyId, fetched.data.study)) === "stale") return "skipped";
            }
            return "fetched";
        }
        if (isTransient(fetched.status)) return "skipped";
        await handleGetFailure(studyId, fetched, { recreated: false });
        return "skipped";
    };

    /**
     * 開いたあとの最初の取り込みが済んだことを覚え、知らせる。
     * 取得を始めたあとに確かめ直し（開き直し・ユーザーの切り替え）があった場合は、その取得の
     * 結果では「済んだ」にしない（確かめ直したあとに始めた取得だけが済ませられる）。
     */
    const markPulled = (studyId: string, epoch: number): void => {
        const entry = entryOf(studyId);
        if (entry.pullEpoch !== epoch) return;
        if (entry.pulled) return;
        entry.pulled = true;
        emit({ type: "pulled", studyId });
    };

    const trackWrite = <T>(promise: Promise<T>): Promise<T> => {
        const settled = promise.then(
            () => undefined,
            () => undefined,
        );
        localWrites.add(settled);
        void settled.then(() => localWrites.delete(settled));
        return promise;
    };

    const noteStorageResult = (studyId: string, error: unknown): void => {
        const entry = entryOf(studyId);
        const next = error instanceof StudyStorageError ? error.code : null;
        if (error !== null && next === null) return;
        if (entry.storageError === next) return;
        entry.storageError = next;
        if (next !== null) entry.message = (error as Error).message;
        refreshStatus(studyId);
    };

    /** ノートごとに書き込みを直列にする（呼んだ順に適用する）。 */
    const enqueueWrite = <T>(studyId: string, task: () => Promise<T>): Promise<T> => {
        const entry = entryOf(studyId);
        const result = entry.writeChain.then(task, task);
        entry.writeChain = result.catch(() => undefined);
        void result.then(
            () => noteStorageResult(studyId, null),
            (error: unknown) => noteStorageResult(studyId, error),
        );
        return trackWrite(result);
    };

    const unsubscribeChannel = channel?.subscribe((message) => {
        if (disposed) return;
        const { studyId } = message;
        const entry = entryOf(studyId);
        const recovered =
            message.type === "write-accepted" && (entry.attempt > 0 || entry.serverFailures > 0);
        if (message.type === "write-accepted") {
            if (!recovered) return;
            resetRetry(entry);
            if (entry.refreshTimer !== null) scheduler.clearTimeout(entry.refreshTimer);
        } else if (entry.refreshTimer !== null) return;
        // 連続した通知（一括解析など）はまとめて 1 回だけ読み直す。
        entry.refreshTimer = scheduler.setTimeout(() => {
            entry.refreshTimer = null;
            void store.read(studyId).then(
                ({ study, pending }) => {
                    observe(studyId, study, pending.length);
                    if (recovered && !entry.retrying && study && pending.length && canSend(study)) {
                        schedule(studyId, flushDelayMs);
                    }
                    if (!study) emit({ type: "removed", studyId });
                    else if (study.mergedInto !== null) {
                        emit({ type: "merged", studyId, into: study.mergedInto });
                    } else emit({ type: "document", studyId, origin: "other-tab" });
                },
                () => undefined,
            );
        }, OTHER_TAB_REFRESH_DELAY_MS);
    });

    const pull = async (studyId: string): Promise<void> => {
        const entry = entryOf(studyId);
        let epoch = entry.pullEpoch;
        let outcome = await locks.request(lockName(studyId), () => pullLocked(studyId));
        // 取り込んだ内容は、ここまでに保存層へ書き終えている。
        if (outcome === "fetched") markPulled(studyId, epoch);
        if (entry.pendingCount > 0 || entry.study?.serverRevision === null) {
            await runSync(studyId, false);
        }
        if (outcome === "inflight") {
            // 応答待ちだったバッチの再送が済んだあとで、取り込み直す。
            epoch = entry.pullEpoch;
            outcome = await locks.request(lockName(studyId), () => pullLocked(studyId));
            if (outcome === "fetched") markPulled(studyId, epoch);
        }
    };

    /**
     * まだ保存層から読んでいないノートの状態を、裏で読みに行く。
     * `open` / `load` の前に `getStatus` / `subscribeStatus` を呼んでも、同期済みのノートが
     * 「ブラウザ内」と出たままにならないようにする（読めたら購読側に通知される）。
     */
    const hydrate = (studyId: string): void => {
        const entry = entryOf(studyId);
        if (entry.hydrated || disposed) return;
        entry.hydrated = true;
        void store.read(studyId).then(
            ({ study, pending }) => observe(studyId, study, pending.length),
            () => undefined,
        );
    };

    /** いまのアカウントから使えるノートか（ある・削除していない・見える）。 */
    const isUsable = async (studyId: string): Promise<boolean> => {
        let known = entries.get(studyId)?.study ?? null;
        if (!known) {
            const { study, pending } = await store.read(studyId);
            observe(studyId, study, pending.length);
            known = study;
        }
        return known !== null && !known.deleting && isVisible(known);
    };

    const resumeOwned = async (): Promise<void> => {
        const current = session;
        if (!current) return;
        const summaries = await store.list();
        for (const summary of summaries) {
            if (summary.owner !== current.userId) continue;
            if (summary.mergedInto !== null) {
                if (summary.mergePending) schedule(summary.id, 0);
                continue;
            }
            if (summary.pendingCount > 0 || summary.serverRevision === null || summary.deleting) {
                schedule(summary.id, 0);
            }
        }
    };

    const applyOps: StudySync["applyOps"] = (studyId, ops, applyOptions) =>
        enqueueWrite(studyId, async () => {
            if (ops.some((op) => op.type === "convertLayer"))
                throw new Error("層の変換は個別に送信します");
            const outcome = await mutate(
                studyId,
                (
                    snapshot,
                ): StudyStoreWrite<
                    | { doc: StudyDocument; changed: boolean; redirect: null }
                    | { doc: StudyDocument; changed: false; redirect: string }
                > => {
                    if (!snapshot.study || snapshot.study.deleting || !isVisible(snapshot.study)) {
                        throw studyNotFound(studyId);
                    }
                    if (snapshot.study.mergedInto !== null) {
                        // 統合に気づく前の画面から届いた解析結果は、捨てずに統合先へ渡す。
                        if (ops.length > 0 && ops.every(isStudyAnalysisOp)) {
                            if (snapshot.study.mergePending) {
                                // 取り込みの途中は、統合先にまだ無い枝の結果が読み飛ばされるので、
                                // 元のノートに書いて取り込みに含めさせる。`updatedAt` は必ず進め、
                                // 取り込みが「読んだあとに書かれた」ことに気づけるようにする。
                                applyStudyOpsStrict(snapshot.study.doc, ops);
                                const applied = applyEffectiveOps(snapshot.study.doc, ops);
                                return {
                                    study: {
                                        ...snapshot.study,
                                        doc: applied.doc,
                                        updatedAt: Math.max(now(), snapshot.study.updatedAt + 1),
                                    },
                                    appendOps: applied.effective,
                                    result: { doc: applied.doc, changed: false, redirect: null },
                                };
                            }
                            // 取り込み済みなら、統合先に直接書く（レイヤーの作成と結果の書き込みは
                            // 何度当てても同じ結果になる）。
                            return {
                                result: {
                                    doc: snapshot.study.doc,
                                    changed: false,
                                    redirect: snapshot.study.mergedInto,
                                },
                            };
                        }
                        throw mergedError(snapshot.study.mergedInto);
                    }
                    // サーバーが受け付けない操作（上限超過・形の不正）は、保存する前に弾く。
                    applyStudyOpsStrict(snapshot.study.doc, ops);
                    const applied = applyEffectiveOps(snapshot.study.doc, ops);
                    if (applied.effective.length === 0) {
                        return {
                            result: { doc: snapshot.study.doc, changed: false, redirect: null },
                        };
                    }
                    return {
                        study: { ...snapshot.study, doc: applied.doc, updatedAt: now() },
                        appendOps: applied.effective,
                        result: { doc: applied.doc, changed: true, redirect: null },
                    };
                },
            );
            if (outcome.redirect !== null) {
                try {
                    await applyOps(outcome.redirect, ops, applyOptions);
                } catch (error) {
                    // 統合先がまだ手元に無い（取り込みの途中）なら、従来どおり統合済みとして拒否する。
                    if (error instanceof StudySyncError && error.code === "not_found") {
                        throw mergedError(outcome.redirect);
                    }
                    throw error;
                }
                return outcome.doc;
            }
            if (outcome.changed) {
                emit({ type: "document", studyId, origin: "local" });
                const entry = entryOf(studyId);
                if (isStalled(entry.serverFailures)) {
                    if (entry.timer === null) schedule(studyId, stalledRetryMs);
                } else {
                    schedule(studyId, applyOptions?.flushDelayMs ?? flushDelayMs);
                }
            }
            return outcome.doc;
        });

    const createStudy = (
        doc: StudyDocument,
        {
            requiredOwner,
            shouldCreate,
            importKey,
        }: {
            requiredOwner?: string | null;
            shouldCreate?: () => boolean;
            importKey?: StudyImportKey;
        },
    ) => {
        // 持ち主を確かめる間も、同じノートへの後続の書き込みや flush を先に進めない。
        const created = enqueueWrite(doc.id, async () => {
            const { owner, basis } = await decideCreatedOwner();
            const result = await mutate(
                doc.id,
                (snapshot, existingImport) => {
                    if (shouldCreate && !shouldCreate()) {
                        throw new StudySyncError("cancelled", "ノートを作るのをやめました");
                    }
                    if (snapshot.study) {
                        throw new StudySyncError(
                            "already_exists",
                            `研究ノートは既にあります: ${doc.id}`,
                        );
                    }
                    // 持ち主を決めたあとでセッションが変わった通常作成は、匿名で引き継ぎを待つ。
                    const claimed = session?.userId ?? null;
                    const settled = claimed === basis ? owner : null;
                    if (requiredOwner !== undefined) {
                        const unverifiedButClaimed =
                            owner === null && basis === requiredOwner && claimed === requiredOwner;
                        if (
                            (importKey && claimed !== requiredOwner) ||
                            (settled !== requiredOwner && !unverifiedButClaimed)
                        ) {
                            throw new StudySyncError(
                                "owner_mismatch",
                                "ログインしているアカウントが、元のノートの持ち主と違います",
                            );
                        }
                    }
                    if (existingImport)
                        return { result: { study: existingImport, existing: true } };
                    const study = newStoredStudy(
                        doc,
                        requiredOwner === undefined ? settled : requiredOwner,
                        null,
                    );
                    if (importKey) study.importDigest = importKey.digest;
                    return { study, result: { study, existing: false } };
                },
                importKey,
            );
            if (!result.existing) {
                emit({ type: "document", studyId: doc.id, origin: "local" });
                schedule(doc.id, 0);
            }
            return result;
        });
        pendingCreates.add(created);
        const forget = (): void => {
            pendingCreates.delete(created);
        };
        created.then(forget, forget);
        return created;
    };

    return {
        setSession(next) {
            const previousUserId = session?.userId ?? null;
            const nextUserId = next?.userId ?? null;
            if (nextUserId !== previousUserId) {
                // 別のユーザー（またはログアウト）。401 の続いた回数は引き継がない。
                authFailures = 0;
                authHoldUntil = 0;
            } else if (unauthorized && nextUserId !== null) {
                // 401 を受けて取り直したセッションが、同じユーザーだった。間隔を空けて送り直す
                // （続くほど間隔を延ばす）。
                const holdMs = Math.min(
                    retryMaxMs,
                    retryBaseMs * 2 ** Math.max(0, authFailures - 1),
                );
                authHoldUntil = now() + holdMs;
                // 待機中に頼まれた取り込みは行っていない。待機が明けたら、開いているノートを
                // 取り込み直す（送信待ちの無いノートは、送信の再開では取り込まれないため）。
                if (authResumeTimer !== null) scheduler.clearTimeout(authResumeTimer);
                authResumeTimer = scheduler.setTimeout(() => {
                    authResumeTimer = null;
                    if (disposed) return;
                    for (const [studyId, entry] of entries) {
                        if (entry.open) void pull(studyId).catch(() => undefined);
                    }
                }, holdMs);
            }
            if (nextUserId !== previousUserId) {
                // 別のアカウントから見た内容は、取り込み直すまで最新とは言えない。
                for (const entry of entries.values()) {
                    entry.pulled = false;
                    entry.pullEpoch += 1;
                }
            }
            session = next ? { userId: next.userId } : null;
            sessionKnown = true;
            unauthorized = false;
            for (const studyId of entries.keys()) refreshStatus(studyId);
            if (session) void resumeOwned().catch(() => undefined);
        },
        getSession() {
            return session;
        },
        getSessionStatus() {
            if (!sessionKnown) return "unknown";
            return session ? "signed_in" : "signed_out";
        },
        isUnauthorized() {
            return unauthorized;
        },

        async createStudy(doc, createOptions = {}) {
            return (await createStudy(doc, createOptions)).study;
        },

        async findSavedImport(key) {
            if ((session?.userId ?? null) !== key.owner) return null;
            const saved = await store.findImport(key);
            return (session?.userId ?? null) === key.owner ? saved : null;
        },

        createOrOpenImport(doc, key, shouldCreate) {
            return createStudy(doc, { requiredOwner: key.owner, shouldCreate, importKey: key });
        },

        async open(studyId) {
            const local = await store.read(studyId);
            if (local.study) {
                observe(studyId, local.study, local.pending.length);
                if (local.study.mergedInto !== null) {
                    return { status: "merged", into: local.study.mergedInto };
                }
                if (local.study.deleting) return { status: "not_found" };
                // 別のアカウントのノートは、このアカウントからは存在しないものとして扱う。
                if (!isVisible(local.study)) return { status: "not_found" };
                const entry = entryOf(studyId);
                entry.open = true;
                // 開くたびに、最新の内容を取り込めたかを確かめ直す。
                entry.pulled = false;
                entry.pullEpoch += 1;
                // 他の端末の変更を裏で取り込み、送信待ちがあれば送る。
                void pull(studyId).catch(() => undefined);
                return { status: "ok", study: local.study };
            }
            const current = session;
            if (!current || unauthorized) return { status: "not_found" };
            return locks.request(lockName(studyId), async (): Promise<StudyOpenResult> => {
                const fetched = await api.get(studyId);
                if (!fetched.ok) {
                    if (fetched.status === 401) markUnauthorized();
                    if (isTransient(fetched.status)) {
                        return {
                            status: "unavailable",
                            message: describeError(fetched.status, fetched.error),
                            ...(fetched.error.error !== undefined && { code: fetched.error.error }),
                        };
                    }
                    return { status: "not_found" };
                }
                const detail = fetched.data.study;
                const study = await mutate(studyId, (snapshot) => {
                    if (snapshot.study) return { result: snapshot.study };
                    const created = newStoredStudy(
                        toStudyDocument(detail),
                        current.userId,
                        detail.revision,
                    );
                    return { study: created, result: created };
                });
                const entry = entryOf(studyId);
                entry.open = true;
                // いまサーバーから取得した内容そのもの。
                entry.pulled = true;
                return { status: "ok", study };
            });
        },

        async convertLayers(studyId, selectedAi) {
            await convertLayers(studyId, selectedAi, true);
            return store
                .read(studyId)
                .then(({ study }) => (study && isVisible(study) ? study.doc : null))
                .catch(() => null);
        },
        close(studyId) {
            const entry = entries.get(studyId);
            if (entry) entry.open = false;
        },

        getPullState(studyId) {
            const entry = entries.get(studyId);
            const study = entry?.study ?? null;
            // 取り込む相手がいないノート（匿名・サーバーに未作成・いまのアカウントから見えない）。
            if (!entry || !study || study.owner === null || study.serverRevision === null) {
                return "not_needed";
            }
            if (study.owner !== (session?.userId ?? null)) return "not_needed";
            return entry.pulled ? "done" : "pending";
        },

        async load(studyId) {
            const { study, pending } = await store.read(studyId);
            observe(studyId, study, pending.length);
            // セッションの確認中・ログアウト中は、アカウントのノートを返さない。
            return study && isVisible(study) ? study : null;
        },

        applyOps,

        async flush(studyId) {
            if (studyId !== undefined) {
                const entry = entryOf(studyId);
                clearTimer(entry);
                await entry.writeChain;
                // 待っている間の書き込みが予約した送信も、ここで送るので取り消す（残すと、あとで延ばして
                // 予約した変更まで、その早い時刻に送ってしまう）。
                clearTimer(entry);
                await runSync(studyId, false);
                return;
            }
            await Promise.allSettled([...localWrites]);
            const summaries = await store.list();
            await Promise.all(
                summaries
                    .filter(
                        (summary) =>
                            summary.pendingCount > 0 ||
                            summary.serverRevision === null ||
                            summary.deleting,
                    )
                    .map((summary) => {
                        clearTimer(entryOf(summary.id));
                        return runSync(summary.id, false);
                    }),
            );
        },

        async retry(studyId) {
            const entry = entryOf(studyId);
            clearTimer(entry);
            entry.attempt = 0;
            await entry.writeChain;
            await runSync(studyId, true);
        },

        pull,

        async refreshOpen() {
            const openIds = [...entries].filter(([, entry]) => entry.open).map(([id]) => id);
            await Promise.all(openIds.map((studyId) => pull(studyId).catch(() => undefined)));
        },

        async deleteStudy(studyId) {
            const removed = await enqueueWrite(studyId, () =>
                mutate(studyId, (snapshot) => {
                    if (!snapshot.study) return { result: true };
                    // 別のアカウントのノート（セッションの確認中・ログアウト中のアカウントの
                    // ノートを含む）は、無いものとして扱う。消せてしまうと、持ち主が戻ったときに
                    // サーバーからも削除される。
                    if (!isVisible(snapshot.study)) {
                        throw studyNotFound(studyId);
                    }
                    // サーバーに渡っていない匿名のノートは、ローカルから消すだけでよい。
                    if (snapshot.study.owner === null) return { study: null, result: true };
                    return {
                        study: {
                            ...snapshot.study,
                            deleting: true,
                            inflight: null,
                            updatedAt: now(),
                        },
                        removeOpsUpTo: lastSeqOf(snapshot.pending),
                        result: false,
                    };
                }),
            );
            const entry = entryOf(studyId);
            entry.open = false;
            emit({ type: "removed", studyId });
            if (!removed) {
                clearTimer(entry);
                await runSync(studyId, false);
            }
        },

        async adoptAnonymousStudies() {
            const current = session;
            if (!current) return [];
            await Promise.allSettled([...pendingCreates]);
            if (session?.userId !== current.userId) return [];
            const candidates = (await store.list()).filter(
                (summary) => summary.owner === null && summary.mergedInto === null,
            );
            if (candidates.length === 0) return [];
            if (options.verifySession) {
                const verified = await options.verifySession();
                // 確かめている間に `setSession` で変わっていたら、新しい方の呼び出しに任せる。
                if (session?.userId !== current.userId) return [];
                if (!isVerifiedOwner(verified, current.userId)) return [];
            }
            const adopted: string[] = [];
            for (const summary of candidates) {
                const done = await enqueueWrite(summary.id, () =>
                    mutate(summary.id, (snapshot) => {
                        // 他のタブが先に持ち主を決めていたら、それを変えない。
                        if (!snapshot.study || snapshot.study.owner !== null) {
                            return { result: false };
                        }
                        // 一覧の読み込みや先行する書き込みを待つ間に、ログアウトや別のアカウントへの
                        // 切り替えが起きていたら、古いアカウントのものにしない。
                        if (session?.userId !== current.userId) {
                            return { result: false };
                        }
                        return {
                            study: { ...snapshot.study, owner: current.userId, updatedAt: now() },
                            result: true,
                        };
                    }),
                );
                if (done) {
                    adopted.push(summary.id);
                    schedule(summary.id, 0);
                }
            }
            return adopted;
        },

        async listLocal() {
            const summaries = await store.list();
            return summaries
                .filter(
                    (summary) =>
                        summary.mergedInto === null && !summary.deleting && isVisible(summary),
                )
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
        },

        async findLocalByOrigin(origin) {
            const originKey = studyOriginKey(origin.kind, origin.ref);
            if (originKey === null) return null;
            const ids = await store.findByOriginKey(originKey);
            const currentUserId = session?.userId ?? null;
            for (const studyId of ids) {
                const { study } = await store.read(studyId);
                if (!study || study.deleting) continue;
                // 別のアカウントのノートは「同じ棋譜のノート」として開かない。
                if (study.owner !== null && study.owner !== currentUserId) continue;
                return study.mergedInto ?? study.id;
            }
            return null;
        },

        bookStore: store,
        async getViewState(studyId) {
            if (!(await isUsable(studyId))) return {};
            if (!store.readViewState) return { ...fallbackViewStates.get(studyId) };
            return (await store.readViewState(studyId)) ?? {};
        },
        async setViewState(studyId, patch) {
            const entry = entryOf(studyId);
            // 同じノートへの書き込みは呼んだ順に行う（読んでから書くので、順序が前後しないように）。
            const result = entry.viewChain.then(async () => {
                if (!(await isUsable(studyId))) {
                    throw studyNotFound(studyId);
                }
                if (!store.readViewState || !store.writeViewState) {
                    const next = { ...fallbackViewStates.get(studyId), ...patch };
                    fallbackViewStates.set(studyId, next);
                    return next;
                }
                const next = { ...((await store.readViewState(studyId)) ?? {}), ...patch };
                await store.writeViewState(studyId, next);
                return next;
            });
            entry.viewChain = result.catch(() => undefined);
            return result;
        },

        getStatus(studyId) {
            hydrate(studyId);
            return entries.get(studyId)?.status ?? INITIAL_STATUS;
        },
        subscribeStatus(studyId, listener) {
            hydrate(studyId);
            const entry = entryOf(studyId);
            entry.listeners.add(listener);
            return () => {
                entry.listeners.delete(listener);
            };
        },
        subscribeEvents(listener) {
            eventListeners.add(listener);
            return () => {
                eventListeners.delete(listener);
            };
        },

        async whenLocalWritesSettled() {
            while (localWrites.size > 0) {
                await Promise.allSettled([...localWrites]);
            }
        },

        dispose() {
            disposed = true;
            for (const entry of entries.values()) {
                clearTimer(entry);
                if (entry.refreshTimer !== null) {
                    scheduler.clearTimeout(entry.refreshTimer);
                    entry.refreshTimer = null;
                }
            }
            if (authResumeTimer !== null) {
                scheduler.clearTimeout(authResumeTimer);
                authResumeTimer = null;
            }
            unsubscribeChannel?.();
            eventListeners.clear();
        },
    };
}
