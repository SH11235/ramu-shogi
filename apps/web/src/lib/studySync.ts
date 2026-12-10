/**
 * 研究ノートの同期エンジン（アプリで 1 つ）。
 *
 * ブラウザ内の保存（IndexedDB）、サーバーへの送信（`/api/studies`）、複数タブの調停を受け持つ。
 * 最初に使うときに作る（IndexedDB を開くのは、最初の読み書きのとき）。
 */

import { type BrowserStudySync, createBrowserStudySync, type StudySync } from "@shogi/study-client";
import { dispatchAuthSessionSyncEvent } from "../hooks/useAuthSession";
import { addBeforeLocaleReload } from "../platform/locale";
import { usageClient } from "../platform/usage";
import { adoptStudyCommentDrafts, listAnonymousStudyCommentDraftIds } from "./studyDrafts";

let instance: BrowserStudySync | null = null;
let unsubscribeUnauthorized: (() => void) | null = null;
let removeBeforeLocaleReload: (() => void) | null = null;

/** 研究ノートの同期エンジンを返す。 */
export const getStudySync = (): StudySync => {
    if (instance === null) {
        instance = createBrowserStudySync({
            onServerFailure: () => usageClient.track("failure", { kind: "study_save" }),
        });
        // 同期エンジンがセッション切れや別のアカウントへの切り替えに気づいたら、どのページに
        // いても画面のログイン状態を取り直す（研究ノートのページの外でノートを作ったときも、
        // 画面に古いアカウントが残ったまま、そのアカウントを同期エンジンに伝え直さないため）。
        unsubscribeUnauthorized = instance.sync.subscribeEvents((event) => {
            if (event.type === "unauthorized") dispatchAuthSessionSyncEvent();
        });
        // 言語の切り替えはページを開き直すので、画面に先に出した編集をブラウザ内に書き終えてから進む
        const sync = instance.sync;
        removeBeforeLocaleReload = addBeforeLocaleReload(() => sync.whenLocalWritesSettled());
    }
    return instance.sync;
};

/**
 * ログイン状態を同期エンジンに伝える。セッションが分かったとき・変わったときに呼ぶ。
 * ログイン中かつノートの持ち主がそのユーザーのときだけ、サーバーへ送る。
 */
export const syncStudySession = (userId: string | null): void => {
    // 同じユーザーでも毎回伝える（セッション切れ（401）のあとの再ログインで送信を再開するため）。
    getStudySync().setSession(userId === null ? null : { userId });
};

let adoption: { userId: string; done: Promise<void> } | null = null;

interface EnsureStudySessionOptions {
    /**
     * `userId` が、直近のログイン状態の確認で得た値か（既定は true）。
     *
     * 確認に失敗して前の値が残っているだけのとき（`useAuthSession` の `sessionError` が
     * null でないとき）は false を渡す。その値は、同期エンジンが既に知っていることより
     * 新しくないので、伝え直さない: 伝え直すと、サーバーの 401 で止めた送信（セッション切れ）を、
     * 期限切れかもしれない古いユーザーで解いてしまう。同期エンジンがまだログイン状態を
     * 知らないときだけ、残っている値を伝える。
     */
    confirmed?: boolean;
}

/**
 * 引き継ぎで持ち主が `userId` になったノートの、コメントの書きかけ（localStorage）の持ち主も
 * 同じアカウントへ移す。移さないと、引き継いだあとのノートを開いても書きかけが戻らない。
 *
 * 引き継いだノートの一覧ではなく、匿名のまま残っている書きかけの側から確かめる
 * （他のタブが先に引き継いでいた場合や、前回の引き継ぎの途中でページを離れた場合も移せる）。
 * 匿名の書きかけは、そのノートが匿名だったときにこのブラウザで書いたものなので、ノートの
 * 持ち主がいまのアカウントになっていれば、そのアカウントのもの。ノートを読めずに確かめられ
 * なかった書きかけは匿名のまま残し、次の呼び出しで確かめ直す。
 */
const adoptCommentDrafts = async (userId: string): Promise<void> => {
    const sync = getStudySync();
    const adopted: string[] = [];
    for (const studyId of listAnonymousStudyCommentDraftIds()) {
        try {
            // いまのアカウントから見えないノート（別のアカウントのノート）は null が返る。
            const stored = await sync.load(studyId);
            if (stored?.owner === userId) adopted.push(studyId);
        } catch (error) {
            console.error("[study] コメントの書きかけの持ち主を確かめられませんでした", error);
        }
    }
    // 確かめられた分は移す。
    adoptStudyCommentDrafts(adopted, userId);
};

/**
 * セッションが確定したときに呼ぶ。ログイン状態を同期エンジンに伝え、ログイン中なら、
 * 未ログインのあいだにこのブラウザで作ったノートをそのアカウントに引き継ぐ（設計書 7.2）。
 *
 * 同じアカウントの引き継ぎが走っている間は、同じ Promise を返す（アプリの起動時と、研究ノートの
 * 各ページの両方から呼ばれるため）。終わったあとの呼び出しでは探し直す: ログイン中でも、
 * ログイン状態を確かめられずに匿名で作ったノート（`StudySync.createStudy`）や、失敗して
 * 残った分があるため。匿名のノートが無ければ、探し直しはブラウザ内の一覧を読むだけで済む。
 */
export const ensureStudySession = (
    userId: string | null,
    { confirmed = true }: EnsureStudySessionOptions = {},
): Promise<void> => {
    if (!confirmed && getStudySync().getSessionStatus() !== "unknown") {
        return adoption?.done ?? Promise.resolve();
    }
    syncStudySession(userId);
    if (userId === null) {
        adoption = null;
        return Promise.resolve();
    }
    if (adoption?.userId === userId) return adoption.done;
    const done = getStudySync()
        .adoptAnonymousStudies()
        .then(
            () => undefined,
            (error: unknown) => {
                // 引き継げなくてもノートはブラウザ内に残る。次の呼び出しでやり直す。
                console.error("[study] 未ログイン中のノートの引き継ぎに失敗しました", error);
            },
        )
        // 一部だけ引き継げた場合も、引き継げた分の書きかけは移す。
        .then(() => adoptCommentDrafts(userId))
        .finally(() => {
            if (adoption?.done === done) adoption = null;
        });
    adoption = { userId, done };
    return done;
};

/** 同期エンジンを破棄する（テスト用）。 */
export const resetStudySyncForTest = (): void => {
    unsubscribeUnauthorized?.();
    unsubscribeUnauthorized = null;
    removeBeforeLocaleReload?.();
    removeBeforeLocaleReload = null;
    instance?.dispose();
    instance = null;
    adoption = null;
};
