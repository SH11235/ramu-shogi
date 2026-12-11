import type { StudyMeta, StudyOrigin, StudyPreview } from "@shogi/app-core";
import { cn } from "@shogi/design-system";
import { formatDateTime, t } from "@shogi/i18n";
import {
    createSessionVerifier,
    createStudyApiClient,
    type StudyApi,
    type StudySaveStatus,
    type StudySession,
    type StudySummary,
} from "@shogi/study-client";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@shogi/ui/components/alert-dialog";
import { BoardThumbnail } from "@shogi/ui/components/board-thumbnail";
import { Button } from "@shogi/ui/components/button";
import {
    ListRow,
    ListRows,
    ListRowText,
    listRowTargetClassName,
} from "@shogi/ui/components/list-row";
import {
    StudyImportForm,
    type StudyImportOperation,
    StudyStartFromHirateButton,
} from "@shogi/ui/components/study-workspace/StudyImportForm";
import {
    studyApiErrorText,
    studyErrorText,
} from "@shogi/ui/components/study-workspace/studyErrorText";
import type { StudyKifuSource } from "@shogi/ui/components/study-workspace/studyImport";
import {
    studyOpeningLabel,
    studyOriginLabel,
    studyPlayersLabel,
    studyPreviewBoard,
    studyTitleRepeatsPlayers,
} from "@shogi/ui/components/study-workspace/studyView";
import { Link, useNavigate, useRouter } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useEffect, useRef, useState } from "react";
import { AuthBadge } from "../../components/AuthBadge";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { PageHeading } from "../../components/PageHeading";
import { LoadingIndicator } from "../../components/PageLoading";
import { Section } from "../../components/Section";
import { StatusBanner } from "../../components/StatusBanner";
import { dispatchAuthSessionSyncEvent, useAuthSession } from "../../hooks/useAuthSession";
import { buildLoginHref } from "../../lib/loginReturn";
import { removeStudyCommentDrafts } from "../../lib/studyDrafts";
import { createStudyFromKifuSource, type StudyCreateSource } from "../../lib/studyEntry";
import { ensureStudySession, getStudySync } from "../../lib/studySync";

/** 一覧の 1 件。ブラウザ内のノートとクラウドのノートを、同じ形にして並べる。 */
interface StudyListItem {
    id: string;
    title: string;
    meta: StudyMeta;
    origin: StudyOrigin;
    /** 局面の数（開始局面を含む）。 */
    nodeCount: number;
    /** 解析が済んでいる局面の数（最も進んでいる解析の設定で）。 */
    resultCount: number;
    /** 最後に更新した時刻（Unix ミリ秒）。 */
    updatedAt: number;
    /** ブラウザ内にあるノートの保存の状態。クラウドにだけあるノートは null。 */
    status: StudySaveStatus | null;
    /** 本譜の最後の局面と戦型。クラウドの一覧は文書を持たないので null。 */
    preview: StudyPreview | null;
}

const REMOTE_PAGE_SIZE = 50;

const fromRemote = (summary: StudySummary): StudyListItem => ({
    id: summary.id,
    title: summary.title,
    meta: summary.meta,
    origin: summary.origin,
    nodeCount: summary.nodeCount,
    resultCount: summary.resultCount,
    updatedAt: Date.parse(summary.updatedAt) || 0,
    status: null,
    preview: null,
});

/** ブラウザ内とクラウドの一覧を 1 つにまとめる（同じノートはブラウザ内の内容を優先）。 */
function mergeStudyLists(
    local: readonly StudyListItem[],
    remote: readonly StudyListItem[],
): StudyListItem[] {
    const byId = new Map<string, StudyListItem>();
    for (const item of remote) byId.set(item.id, item);
    for (const item of local) byId.set(item.id, item);
    return [...byId.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

function saveLabel(status: StudySaveStatus | null): { text: string; attention: boolean } {
    if (status === null) return { text: t("studiesPage.list.cloudSavedStatus"), attention: false };
    switch (status.state) {
        case "synced":
            return { text: t("studiesPage.list.cloudSavedStatus"), attention: false };
        case "pending":
            return { text: t("studiesPage.list.cloudSavingStatus"), attention: false };
        case "limit_exceeded":
            return { text: t("studiesPage.list.cloudLimitStatus"), attention: true };
        case "error":
            return {
                text:
                    status.reason === "deleted_remotely"
                        ? t("studiesPage.list.remoteDeletedStatus")
                        : t("studiesPage.list.saveFailedStatus"),
                attention: true,
            };
        default:
            return { text: t("studiesPage.list.localSavedStatus"), attention: false };
    }
}

/** 行の縮図の一辺。罫線を含めた行の高さを 64px 以内に収める。 */
const THUMBNAIL_SIZE = 48;

function progressLabel(item: StudyListItem): string {
    if (item.resultCount <= 0) return t("studiesPage.list.notAnalyzedStatus");
    if (item.resultCount >= item.nodeCount) return t("studiesPage.list.analyzedStatus");
    return t("studiesPage.list.analysisCount", {
        analyzed: item.resultCount,
        total: item.nodeCount,
    });
}

function ImportSection({
    onImport,
    isAuthenticated,
    busy,
    activeOperation,
    onOperationChange,
    error,
    onErrorChange,
}: {
    onImport: (source: StudyKifuSource) => Promise<void>;
    isAuthenticated: boolean;
    busy: boolean;
    activeOperation: StudyImportOperation | null;
    onOperationChange: (operation: StudyImportOperation | null) => void;
    error: string | null;
    onErrorChange: (error: string | null) => void;
}): ReactElement {
    const linkClass =
        "inline-flex h-10 items-center gap-2 rounded-md border border-input px-4 text-sm font-medium text-wafuu-sumi transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
    return (
        <Section title={t("studiesPage.list.createFromGameButton")}>
            <StudyImportForm
                onImport={onImport}
                busy={busy}
                activeOperation={activeOperation}
                onOperationChange={onOperationChange}
                error={error}
                onErrorChange={onErrorChange}
            />
            <div className="flex flex-col gap-2 border-t border-border pt-3">
                <p className="text-sm text-wafuu-sumi-light">
                    {t("studiesPage.list.otherRecordButton")}
                </p>
                <div className="flex flex-col gap-2 sm:flex-row">
                    <Link
                        data-usage-action="studies.from_viewer"
                        to="/studies/new"
                        className={linkClass}
                    >
                        {t("studiesPage.list.viewerRecordsLink")}
                    </Link>
                    <Link
                        data-usage-action="studies.from_my_games"
                        to="/studies/new"
                        search={{ from: "games" }}
                        className={linkClass}
                    >
                        {t("studiesPage.list.savedGamesLink")}
                        {!isAuthenticated && <AuthBadge />}
                    </Link>
                </div>
            </div>
        </Section>
    );
}

interface StudiesPageProps {
    /** クラウドの一覧の取得（テストで差し替える）。 */
    api?: StudyApi;
    /** サーバーから見た現在のログイン状態の確認（テストで差し替える）。 */
    verifySession?: () => Promise<StudySession | null>;
}

export default function StudiesPage({ api, verifySession }: StudiesPageProps): ReactElement {
    const navigate = useNavigate();
    const { session, isLoadingSession, sessionError } = useAuthSession();
    // 取り直しに失敗して前の値が残っているだけのときは、その値を同期エンジンへ伝え直さない。
    const sessionConfirmed = sessionError === null;
    // ログイン状態が確認できていない間（確認中・確認に失敗）は、匿名のノートだけを扱う。
    const sessionKnown = !isLoadingSession && session !== null;
    const userId = session?.authenticated ? session.user.id : null;
    const sync = getStudySync();
    const [client] = useState<StudyApi>(() => api ?? createStudyApiClient());
    // 同期エンジンが使うのと同じ確認（`GET /api/auth/session`）。
    const [verify] = useState(() => verifySession ?? createSessionVerifier());

    const [local, setLocal] = useState<StudyListItem[] | null>(null);
    const [remote, setRemote] = useState<StudyListItem[]>([]);
    const [nextCursor, setNextCursor] = useState<string | null>(null);
    const [isLoadingMore, setIsLoadingMore] = useState(false);
    const [remoteError, setRemoteError] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [isImportOpen, setIsImportOpen] = useState(false);
    const headingRef = useRef<HTMLHeadingElement>(null);
    const deleteReturnFocus = useRef<HTMLElement | null>(null);
    // 削除の確認中のノートと、そのノートを含む一覧を取得したときのユーザー。確認している間に
    // アカウントが変わっても、確定のときに「誰の一覧のノートか」を取り違えないよう、一緒に持つ。
    const [deleteTarget, setDeleteTarget] = useState<{
        item: StudyListItem;
        listOwnerId: string | null;
    } | null>(null);
    // クラウドの一覧（`remote`）を取得したときのユーザー。
    const remoteOwnerIdRef = useRef<string | null>(null);
    // いま表示している一覧の持ち主。アカウントが変わったら、前のアカウントの一覧と続きの位置を捨てる。
    const ownerKey = sessionKnown ? (userId ?? "signed-out") : "unknown";
    const ownerKeyRef = useRef(ownerKey);
    // 一覧の取得が 401 だったときに、ログイン状態の取り直しを頼んだユーザー。取り直しても
    // 同じユーザーのまま 401 が続くとき（サーバー側の障害など）に、取り直しを繰り返さないため。
    const listUnauthorizedForRef = useRef<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        if (ownerKeyRef.current !== ownerKey) {
            ownerKeyRef.current = ownerKey;
            setLocal(null);
            remoteOwnerIdRef.current = null;
            setRemote([]);
            setNextCursor(null);
            setRemoteError(null);
            setIsLoadingMore(false);
            // 前のアカウントの一覧のノートの削除を、いまのアカウントで確定させない。
            setDeleteTarget(null);
        }

        const loadLocal = async (): Promise<void> => {
            try {
                const summaries = await sync.listLocal();
                if (cancelled) return;
                setLocal(
                    summaries.map((summary) => ({
                        id: summary.id,
                        title: summary.title,
                        meta: summary.meta,
                        origin: summary.origin,
                        nodeCount: summary.nodeCount,
                        resultCount: summary.resultCount,
                        updatedAt: summary.updatedAt,
                        status: summary.status,
                        preview: summary.preview,
                    })),
                );
            } catch (failure) {
                if (cancelled) return;
                setLocal([]);
                setError(t("studiesPage.list.loadLocalError", { detail: studyErrorText(failure) }));
            }
        };

        void (async () => {
            if (!sessionKnown) {
                // ログイン状態が分かる前でも、ブラウザ内のノートはすぐ出す。
                await loadLocal();
                return;
            }
            await ensureStudySession(userId, { confirmed: sessionConfirmed });
            await loadLocal();
            if (userId === null) {
                listUnauthorizedForRef.current = null;
                if (!cancelled) {
                    setRemote([]);
                    setNextCursor(null);
                }
                return;
            }
            const listed = await client.list({ limit: REMOTE_PAGE_SIZE });
            if (cancelled) return;
            if (listed.ok) {
                listUnauthorizedForRef.current = null;
                remoteOwnerIdRef.current = userId;
                setRemote(listed.data.studies.map(fromRemote));
                setNextCursor(listed.data.nextCursor);
                setRemoteError(null);
            } else if (listed.status === 401 && listUnauthorizedForRef.current !== userId) {
                // セッションが切れている。ログイン状態を取り直す（未ログインと分かれば、この画面は
                // ブラウザ内のノートだけを見せ、ログインを案内する）。この取得は同期エンジンを
                // 通らないので、ここで頼まないと、ヘッダーはログイン中のままクラウドのノートだけが
                // 黙って消える。
                listUnauthorizedForRef.current = userId;
                dispatchAuthSessionSyncEvent();
            } else {
                setRemoteError(t("studiesPage.list.loadCloudError"));
            }
        })();

        // 削除・統合・他のタブでの変更を一覧に反映する。
        const unsubscribe = sync.subscribeEvents((event) => {
            // セッション切れ・別のタブでのアカウントの切り替え（`unauthorized`）は、`getStudySync` が
            // ログイン状態を取り直させる（取り直した結果で、一覧もそのアカウントのものに変わる）。
            if (event.type === "unauthorized" || event.type === "pulled") return;
            if (event.type === "removed") {
                setRemote((items) => items.filter((item) => item.id !== event.studyId));
            }
            void loadLocal();
        });
        return () => {
            cancelled = true;
            unsubscribe();
        };
    }, [sessionKnown, userId, sessionConfirmed, ownerKey, sync, client]);

    const handleLoadMore = async (): Promise<void> => {
        if (isLoadingMore || nextCursor === null) return;
        const owner = ownerKeyRef.current;
        setIsLoadingMore(true);
        const listed = await client.list({ limit: REMOTE_PAGE_SIZE, cursor: nextCursor });
        // 読み込んでいる間にアカウントが変わっていたら、前のアカウントの続きは足さない。
        if (ownerKeyRef.current !== owner) return;
        if (listed.ok) {
            setRemote((items) => [...items, ...listed.data.studies.map(fromRemote)]);
            setNextCursor(listed.data.nextCursor);
        } else {
            // セッション切れなら、ログイン状態を取り直す（利用者の操作 1 回につき 1 回）。
            if (listed.status === 401) dispatchAuthSessionSyncEvent();
            setRemoteError(t("studiesPage.list.loadMoreError"));
        }
        setIsLoadingMore(false);
    };

    // 取り込み欄は開け閉めでフォームごと作り直されるので、保存の途中かどうかはここで持つ
    // （閉じて開き直したフォームから、同じ棋譜をもう一度作らせない）。
    const importingRef = useRef(false);
    // 保存を待つ間に別の画面へ移り始めたか。移った先の読み込み中は一覧がまだ残っているので、
    // アンマウントではなくルーターの遷移の始まりで見る。
    const router = useRouter();
    const leftRef = useRef(false);
    useEffect(() => {
        leftRef.current = false;
        const unsubscribe = router.subscribe("onBeforeNavigate", () => {
            leftRef.current = true;
        });
        return () => {
            leftRef.current = true;
            unsubscribe();
        };
    }, [router]);
    const [isImporting, setIsImporting] = useState(false);
    // ファイルを読んでいる間（保存の前）も、開き直したフォームから取り込ませない。
    const [importOperation, setImportOperation] = useState<StudyImportOperation | null>(null);
    const isReadingFile = importOperation !== null;
    const readingFileRef = useRef(false);
    const changeImportOperation = (operation: StudyImportOperation | null): void => {
        const reading = operation !== null;
        if (reading) leftRef.current = false;
        readingFileRef.current = reading;
        setImportOperation(operation);
    };
    const [importError, setImportError] = useState<string | null>(null);
    // ファイルを読んでいる間に「平手から研究ノートを作る」を押すと、読み終えた棋譜の取り込みが黙って捨てられる。
    const startFromHirate = (source: StudyKifuSource): Promise<void> =>
        readingFileRef.current
            ? Promise.reject(new Error(t("studiesPage.list.importInProgressError")))
            : handleImport(source, "manual");
    const handleImport = async (
        source: StudyKifuSource,
        usageSource: StudyCreateSource = "import",
    ): Promise<void> => {
        if (importingRef.current) return;
        importingRef.current = true;
        // 移らないのは、この作成を始めたあとに離れたときだけ（ファイルは読み始めた時点から数える）。
        if (!readingFileRef.current) leftRef.current = false;
        setIsImporting(true);
        try {
            if (sessionKnown) await ensureStudySession(userId, { confirmed: sessionConfirmed });
            const { studyId } = await createStudyFromKifuSource(
                source,
                { sync, api: client },
                usageSource,
            );
            if (!leftRef.current) await navigate({ to: "/studies/$studyId", params: { studyId } });
        } finally {
            importingRef.current = false;
            setIsImporting(false);
        }
    };

    const handleDelete = async (): Promise<void> => {
        if (!deleteTarget) return;
        // `listOwnerId` は、一覧を取得したときのユーザー（クラウドのノートは、そのユーザーのもの）。
        // 確定した時点の画面のユーザーではない（確認している間に変わっていることがある）。
        const { item: target, listOwnerId } = deleteTarget;
        const row = deleteReturnFocus.current?.closest("li");
        const neighbor = row?.nextElementSibling ?? row?.previousElementSibling;
        deleteReturnFocus.current = neighbor?.querySelector("a") ?? headingRef.current;
        setDeleteTarget(null);
        setError(null);
        try {
            if (target.status === null) {
                // クラウドにだけあるノート。
                const deleted = await client.delete(target.id);
                if (!deleted.ok && deleted.status !== 404 && deleted.status !== 410) {
                    // セッション切れなら、ログイン状態を取り直す（削除できなかったことは下で伝える）。
                    if (deleted.status === 401) dispatchAuthSessionSyncEvent();
                    throw new Error(
                        studyApiErrorText(
                            deleted.error,
                            t("studiesPage.list.deleteStatusError", { status: deleted.status }),
                        ),
                    );
                }
                if (!deleted.ok && deleted.status === 404) {
                    // 404 は「既に無い」だけでなく「いまのセッションのノートではない」でも返る。
                    // 別のタブでアカウントが切り替わっていたら、一覧の持ち主のノートはサーバーに
                    // 残っている。サーバーから見たログイン状態が、一覧を取得したときのユーザーの
                    // ままのときだけ、削除済みとして扱う（同期エンジンの削除と同じ確認）。
                    let verified: StudySession | null;
                    try {
                        verified = await verify();
                    } catch {
                        throw new Error(t("studiesPage.list.checkSessionError"));
                    }
                    if (listOwnerId === null || verified?.userId !== listOwnerId) {
                        dispatchAuthSessionSyncEvent();
                        throw new Error(t("studiesPage.list.changedSessionError"));
                    }
                }
                setRemote((items) => items.filter((item) => item.id !== target.id));
                removeStudyCommentDrafts(target.id);
            } else {
                // ブラウザ内から消す。クラウドにもあるノートは、同期エンジンがクラウドからも消す。
                await sync.deleteStudy(target.id);
                setRemote((items) => items.filter((item) => item.id !== target.id));
                removeStudyCommentDrafts(target.id);
            }
        } catch (failure) {
            setError(t("studiesPage.list.deleteError", { detail: studyErrorText(failure) }));
        }
    };

    const isLoading = local === null;
    const items = mergeStudyLists(local ?? [], remote);
    const isAuthenticated = userId !== null;

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.feature.studies.label") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer>
                <PageHeading headingRef={headingRef} title={t("seo.feature.studies.label")}>
                    {!isLoading && !isAuthenticated && items.length > 0 && (
                        <p className="text-xs text-wafuu-sumi-light">
                            {t("studiesPage.list.localOnlyMessage")}
                            <a
                                href={buildLoginHref("/studies")}
                                className="text-wafuu-ai underline underline-offset-2 hover:text-wafuu-ai-light"
                            >
                                {t("studiesPage.list.signInToSaveLink")}
                            </a>
                        </p>
                    )}
                </PageHeading>

                {error && <StatusBanner variant="error">{error}</StatusBanner>}
                {remoteError && <StatusBanner variant="error">{remoteError}</StatusBanner>}

                {isLoading && <LoadingIndicator />}

                {!isLoading && items.length === 0 && (
                    <>
                        <StudyStartFromHirateButton
                            onImport={startFromHirate}
                            busy={isImporting || isReadingFile}
                            className="sm:self-start"
                        />
                        <ImportSection
                            onImport={handleImport}
                            isAuthenticated={isAuthenticated}
                            busy={isImporting || isReadingFile}
                            activeOperation={importOperation}
                            onOperationChange={changeImportOperation}
                            error={importError}
                            onErrorChange={setImportError}
                        />
                    </>
                )}

                {!isLoading && items.length > 0 && (
                    <>
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                            <p className="shrink-0 whitespace-nowrap text-xs text-wafuu-sumi-light">
                                {t("studiesPage.list.noteCount", { count: items.length })}
                            </p>
                            <div className="flex flex-wrap items-start gap-2">
                                <StudyStartFromHirateButton
                                    onImport={startFromHirate}
                                    busy={isImporting || isReadingFile}
                                />
                                <button
                                    data-usage-action="studies.import_toggle"
                                    type="button"
                                    aria-expanded={isImportOpen}
                                    onClick={() => setIsImportOpen(!isImportOpen)}
                                    className="inline-flex h-10 items-center rounded-md border border-input bg-background px-4 text-sm font-medium text-wafuu-sumi transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                                >
                                    {t("studiesPage.list.importButton")}
                                </button>
                            </div>
                        </div>
                        {isImportOpen && (
                            <ImportSection
                                onImport={handleImport}
                                isAuthenticated={isAuthenticated}
                                busy={isImporting || isReadingFile}
                                activeOperation={importOperation}
                                onOperationChange={changeImportOperation}
                                error={importError}
                                onErrorChange={setImportError}
                            />
                        )}
                        <ListRows>
                            {items.map((item) => {
                                const players = studyPlayersLabel(item.meta);
                                const playersRepeatTitle = studyTitleRepeatsPlayers(
                                    item.title,
                                    item.meta,
                                );
                                const opening = item.preview
                                    ? studyOpeningLabel(item.preview.openings)
                                    : null;
                                const save = saveLabel(item.status);
                                return (
                                    <ListRow
                                        key={item.id}
                                        trailing={
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={(event) => {
                                                    deleteReturnFocus.current = event.currentTarget;
                                                    setDeleteTarget({
                                                        item,
                                                        listOwnerId: remoteOwnerIdRef.current,
                                                    });
                                                }}
                                                aria-label={t("studiesPage.list.deleteNoteButton", {
                                                    title: item.title,
                                                })}
                                                className="px-3 text-wafuu-sumi hover:bg-destructive/10 hover:text-destructive"
                                            >
                                                {t("common.deleteButton")}
                                            </Button>
                                        }
                                    >
                                        <Link
                                            to="/studies/$studyId"
                                            params={{ studyId: item.id }}
                                            className={cn(listRowTargetClassName, "py-1.5")}
                                        >
                                            <BoardThumbnail
                                                board={studyPreviewBoard(item.preview)}
                                                size={THUMBNAIL_SIZE}
                                            />
                                            <ListRowText
                                                title={
                                                    <span className="flex items-center gap-2">
                                                        <span className="truncate">
                                                            {item.title}
                                                        </span>
                                                        {/* 狭い幅では表題に幅を譲り、meta の先頭に移す。 */}
                                                        <span className="hidden shrink-0 whitespace-nowrap rounded-md border border-border px-1.5 text-xs font-medium text-wafuu-sumi-light sm:block">
                                                            {progressLabel(item)}
                                                        </span>
                                                    </span>
                                                }
                                                meta={
                                                    <>
                                                        {/* 行の末尾は狭い幅で切れるので、保存できていない知らせは先頭に出す。 */}
                                                        {save.attention && (
                                                            <span className="text-destructive">
                                                                {save.text}
                                                            </span>
                                                        )}
                                                        <span className="sm:hidden">
                                                            {progressLabel(item)}
                                                        </span>
                                                        {opening && (
                                                            <span className="text-wafuu-sumi">
                                                                {opening}
                                                            </span>
                                                        )}
                                                        {/* 狭い幅では表題が相手の名前の前で切れるので、meta に残す。 */}
                                                        {players && (
                                                            <span
                                                                className={
                                                                    playersRepeatTitle
                                                                        ? "sm:hidden"
                                                                        : undefined
                                                                }
                                                            >
                                                                {players}
                                                            </span>
                                                        )}
                                                        <span>{studyOriginLabel(item.origin)}</span>
                                                        <span>
                                                            {t("studiesPage.list.updatedAt", {
                                                                date: formatDateTime(
                                                                    new Date(item.updatedAt),
                                                                    {
                                                                        year: "numeric",
                                                                        month: "numeric",
                                                                        day: "numeric",
                                                                        hour: "numeric",
                                                                        minute: "numeric",
                                                                        second: "numeric",
                                                                    },
                                                                ),
                                                            })}
                                                        </span>
                                                        {!save.attention && (
                                                            <span>{save.text}</span>
                                                        )}
                                                    </>
                                                }
                                            />
                                        </Link>
                                    </ListRow>
                                );
                            })}
                        </ListRows>
                        {nextCursor !== null && (
                            <div className="flex justify-center">
                                <button
                                    type="button"
                                    onClick={() => void handleLoadMore()}
                                    disabled={isLoadingMore}
                                    className="rounded-md border border-input px-6 py-2 text-sm font-medium text-wafuu-sumi transition-colors hover:bg-muted/50 disabled:pointer-events-none disabled:opacity-50"
                                >
                                    {isLoadingMore
                                        ? t("common.loadingMessage")
                                        : t("common.loadMoreButton")}
                                </button>
                            </div>
                        )}
                    </>
                )}
            </PageContainer>

            <AlertDialog
                open={deleteTarget !== null}
                onOpenChange={(open) => {
                    if (!open) setDeleteTarget(null);
                }}
            >
                <AlertDialogContent
                    onCloseAutoFocus={(event) => {
                        event.preventDefault();
                        const target = deleteReturnFocus.current;
                        (target?.isConnected ? target : headingRef.current)?.focus();
                    }}
                >
                    <AlertDialogHeader>
                        <AlertDialogTitle>{t("studiesPage.list.deleteTitle")}</AlertDialogTitle>
                        <AlertDialogDescription>
                            {t("studiesPage.list.deleteDescription", {
                                title: deleteTarget?.item.title ?? "",
                            })}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>{t("common.cancelButton")}</AlertDialogCancel>
                        <AlertDialogAction onClick={() => void handleDelete()}>
                            {t("studiesPage.list.confirmDeleteButton")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
