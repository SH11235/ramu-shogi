/**
 * 研究ノートへの入口（Web）。
 *
 * 中身は Web / Desktop 共通の `@shogi/ui` の `studyEntry` で、ここでは Web の同期エンジン
 * （ブラウザ内の保存 + クラウド）と API、セッション切れの通知を既定として渡す。
 */

import type { KifuTree, StudyDocument } from "@shogi/app-core";
import type { RshogiGame } from "@shogi/match-client";
import { createStudyApiClient, type StudySync, StudySyncError } from "@shogi/study-client";
import {
    canOpenGameRecordAsStudy,
    createStudyFromDocument as createFromDocument,
    createStudyFromKifuSource as createFromKifuSource,
    createStudyFromKifuTree as createFromKifuTree,
    type GameRecordForStudy,
    type OpenOrCreateStudyResult,
    openStudyFromGameRecord as openFromGameRecord,
    openStudyFromRshogiGame as openFromRshogiGame,
    openStudyFromViewerPosition as openFromViewerPosition,
    openOrCreateStudy as openOrCreate,
    type StudyEntryDeps,
    type StudyImportDeps,
} from "@shogi/ui/components/study-workspace/studyEntry";
import type { StudyKifuSource } from "@shogi/ui/components/study-workspace/studyImport";
import { dispatchAuthSessionSyncEvent } from "../hooks/useAuthSession";
import { usageClient } from "../platform/usage";
import {
    getHashImportBrowserId,
    readHashImportBrowserId,
    studyHashImportKey,
} from "./studyHashImportSession";
import { getStudySync } from "./studySync";

export { canOpenGameRecordAsStudy };

/** 渡されなかったものを、Web の既定（同期エンジン・API・セッション切れの通知）で補う。 */
const withDefaults = <T extends Partial<StudyEntryDeps>>(deps: T): T & StudyEntryDeps => ({
    ...deps,
    sync: deps.sync ?? getStudySync(),
    api: deps.api ?? createStudyApiClient(),
    onUnauthorized: deps.onUnauthorized ?? dispatchAuthSessionSyncEvent,
});

export function openOrCreateStudy(
    options: Omit<Parameters<typeof openOrCreate>[0], keyof StudyEntryDeps> &
        Partial<StudyEntryDeps>,
): Promise<OpenOrCreateStudyResult> {
    return openOrCreate(withDefaults(options)).then(reportStudyCreated);
}

export function openStudyFromRshogiGame(
    game: RshogiGame,
    deps: Partial<StudyEntryDeps> = {},
): Promise<OpenOrCreateStudyResult> {
    return openFromRshogiGame(game, withDefaults(deps)).then(reportStudyCreated);
}

export function openStudyFromViewerPosition(
    game: RshogiGame,
    position: Parameters<typeof openFromViewerPosition>[1],
) {
    return openFromViewerPosition(game, position, withDefaults({})).then(reportStudyCreated);
}

export function openStudyFromGameRecord(
    game: GameRecordForStudy,
    deps: Partial<StudyEntryDeps> = {},
): Promise<OpenOrCreateStudyResult> {
    return openFromGameRecord(game, withDefaults(deps)).then(reportStudyCreated);
}

export function createStudyFromKifuSource(
    source: StudyKifuSource,
    deps: Partial<StudyImportDeps> = {},
): Promise<OpenOrCreateStudyResult> {
    return createFromKifuSource(source, withDefaults(deps)).then(reportStudyCreated);
}

export function createStudyFromKifuTree(
    tree: KifuTree,
    info: { players?: { sente?: string; gote?: string } } = {},
    deps: Partial<StudyImportDeps> = {},
): Promise<OpenOrCreateStudyResult> {
    return createFromKifuTree(tree, info, withDefaults(deps)).then(reportStudyCreated);
}

export function createStudyFromDocument(
    doc: StudyDocument,
    deps: Partial<StudyEntryDeps> & {
        requiredOwner?: string;
    } = {},
): Promise<OpenOrCreateStudyResult> {
    return createFromDocument(doc, withDefaults(deps)).then(reportStudyCreated);
}

async function hashImportStudyId(
    key: string,
    browserId: string,
    owner: string | null,
): Promise<string> {
    // 書き込みと保存済み表示の間でページが閉じても、同じノートを探せるようにする。
    const hash = (await studyHashImportKey(JSON.stringify([key, browserId, owner]))).slice(-64);
    return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-4${hash.slice(13, 16)}-8${hash.slice(17, 20)}-${hash.slice(20, 32)}`;
}

export async function findSavedHashImport(
    key: string,
): Promise<{ studyId: string; title: string } | null> {
    const browserId = readHashImportBrowserId();
    if (browserId === null) return null;

    const sync = getStudySync();
    const owner = sync.getSession()?.userId ?? null;
    const id = await hashImportStudyId(key, browserId, owner);
    const stored =
        (await sync.load(id)) ??
        // ログイン後に引き継いだノートも、匿名で保存したときの ID を保つ。
        (owner === null ? null : await sync.load(await hashImportStudyId(key, browserId, null)));
    return stored && !stored.deleting ? { studyId: stored.doc.id, title: stored.doc.title } : null;
}

export async function saveHashImport(
    key: string,
    doc: StudyDocument,
    shouldCreate: () => boolean,
): Promise<{ studyId: string; title: string }> {
    const browserId = await getHashImportBrowserId();
    const existing = await findSavedHashImport(key);
    if (existing) return existing;

    const sync = getStudySync();
    const owner = sync.getSession()?.userId ?? null;
    const studyId = await hashImportStudyId(key, browserId, owner);
    try {
        await sync.createStudy(
            { ...doc, id: studyId },
            {
                ...(owner === null ? {} : { requiredOwner: owner }),
                shouldCreate: () => shouldCreate() && (sync.getSession()?.userId ?? null) === owner,
            },
        );
    } catch (error) {
        if (error instanceof StudySyncError && error.code === "already_exists") {
            const saved = await findSavedHashImport(key);
            if (saved) return saved;
        }
        throw error;
    }
    reportStudyCreated({ studyId, existing: false }, "hash");
    return { studyId, title: doc.title };
}

// ログイン中に作ったノートはサーバーへ同期される。ログインしていなければ端末内だけ
function reportStudyCreated<T extends OpenOrCreateStudyResult>(
    result: T,
    importSource?: "hash",
): T {
    if (result.existing) return result;
    usageClient.track("study_create", {
        where: usageClient.isLoggedIn() ? "server" : "local",
        ...(importSource ? { import_source: importSource } : {}),
    });
    return result;
}

/**
 * ノートを開いたときに、本譜の最後の手の局面から見始めるようにする（このブラウザだけの表示の状態）。
 * 指した対局を研究ノートにしたとき（振り返りは終局の局面から）に使う。失敗しても、開くこと自体は妨げない。
 */
export async function openStudyAtLastMove(
    studyId: string,
    deps: { sync?: StudySync } = {},
): Promise<void> {
    try {
        const sync = deps.sync ?? getStudySync();
        const stored = await sync.load(studyId);
        if (!stored) return;
        const { tree } = stored.doc;
        let nodeId = tree.rootId;
        for (;;) {
            const next = tree.nodes[nodeId]?.children[0];
            if (next === undefined) break;
            nodeId = next;
        }
        if (nodeId !== tree.rootId) await sync.setViewState(studyId, { currentNodeId: nodeId });
    } catch {
        // 表示の状態を置けなくても、ノートは開始局面から開ける。
    }
}
