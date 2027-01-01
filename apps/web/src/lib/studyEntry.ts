/**
 * 研究ノートへの入口（Web）。
 *
 * 中身は Web / Desktop 共通の `@shogi/ui` の `studyEntry` で、ここでは Web の同期エンジン
 * （ブラウザ内の保存 + クラウド）と API、セッション切れの通知を既定として渡す。
 */

import { generateStudyId, type KifuTree, type StudyDocument } from "@shogi/app-core";
import type { RshogiGame } from "@shogi/match-client";
import { createStudyApiClient, type StudySync } from "@shogi/study-client";
import type { StudyKifuSource } from "@shogi/ui";
import { playRecordTree } from "@shogi/ui/record/play";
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
} from "@shogi/ui/study/entry";
import type { USAGE_STUDY_SOURCES } from "../../worker/usage-events";
import { dispatchAuthSessionSyncEvent } from "../hooks/useAuthSession";
import { usageClient } from "../platform/usage";
import { type LocalGame, localGameStudyId, setLocalGameStudy } from "./localGames";
import { getStudySync } from "./studySync";

export { canOpenGameRecordAsStudy };

/** 利用状況に送る、研究ノートの作成元 */
export type StudyCreateSource = (typeof USAGE_STUDY_SOURCES)[number];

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
    return openFromRshogiGame(game, withDefaults(deps)).then((result) =>
        reportStudyCreated(result, "viewer"),
    );
}

export function openStudyFromViewerPosition(
    game: RshogiGame,
    position: Parameters<typeof openFromViewerPosition>[1],
) {
    return openFromViewerPosition(game, position, withDefaults({})).then((result) =>
        reportStudyCreated(result, "viewer"),
    );
}

export function openStudyFromGameRecord(
    game: GameRecordForStudy,
    deps: Partial<StudyEntryDeps> = {},
): Promise<OpenOrCreateStudyResult> {
    return openFromGameRecord(game, withDefaults(deps)).then((result) =>
        reportStudyCreated(result, "game"),
    );
}

export function createStudyFromKifuSource(
    source: StudyKifuSource,
    deps: Partial<StudyImportDeps> = {},
    usageSource: StudyCreateSource = "import",
): Promise<OpenOrCreateStudyResult> {
    return createFromKifuSource(source, withDefaults(deps)).then((result) =>
        reportStudyCreated(result, usageSource),
    );
}

export function createStudyFromKifuTree(
    tree: KifuTree,
    info: { players?: { sente?: string; gote?: string } } = {},
    deps: Partial<StudyImportDeps> = {},
    usageSource: StudyCreateSource = "play",
): Promise<OpenOrCreateStudyResult> {
    return createFromKifuTree(tree, info, withDefaults(deps)).then((result) =>
        reportStudyCreated(result, usageSource),
    );
}

/**
 * 端末に残した対局のノートを開く。同じ指し手から作ったノートが残っていればそれを、無ければ作る。
 * 指しかけで作った後に指し進めた対局は、前のノートを残したまま新しく作る。
 */
export async function openStudyFromLocalGame(game: LocalGame): Promise<{ studyId: string }> {
    const { record } = game;
    const studyId = localGameStudyId(game);
    if (studyId !== undefined && (await getStudySync().load(studyId))) return { studyId };
    const tree = await playRecordTree(record);
    const created = await createStudyFromKifuTree(tree, { players: record.players });
    await openStudyAtLastMove(created.studyId);
    setLocalGameStudy(record, created.studyId);
    return created;
}

export function createStudyFromDocument(
    doc: StudyDocument,
    deps: Partial<StudyEntryDeps> & {
        requiredOwner?: string;
    } = {},
): Promise<OpenOrCreateStudyResult> {
    return createFromDocument(doc, withDefaults(deps)).then((result) =>
        reportStudyCreated(result, "note"),
    );
}

export interface SavedHashImport {
    studyId: string;
    title: string;
}

export async function findSavedHashImport(
    digest: string,
    owner: string | null,
): Promise<SavedHashImport | null> {
    const stored = await getStudySync().findSavedImport({ digest, owner });
    return stored ? { studyId: stored.id, title: stored.doc.title } : null;
}

export async function saveHashImport(
    digest: string,
    owner: string | null,
    doc: StudyDocument,
    shouldCreate: () => boolean,
): Promise<SavedHashImport> {
    const { study, existing } = await getStudySync().createOrOpenImport(
        { ...doc, id: generateStudyId() },
        { digest, owner },
        shouldCreate,
    );
    reportStudyCreated({ studyId: study.id, existing }, "import", "hash");
    return { studyId: study.id, title: study.doc.title };
}

// ログイン中に作ったノートはサーバーへ同期される。ログインしていなければ端末内だけ
function reportStudyCreated<T extends OpenOrCreateStudyResult>(
    result: T,
    source?: StudyCreateSource,
    importSource?: "hash",
): T {
    if (result.existing) return result;
    usageClient.track("study_create", {
        where: usageClient.isLoggedIn() ? "server" : "local",
        ...(importSource ? { import_source: importSource } : {}),
        ...(source ? { source } : {}),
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
