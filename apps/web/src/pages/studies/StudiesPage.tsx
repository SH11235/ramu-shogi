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
import type { StudyKifuSource } from "@shogi/ui";
import { PAGE_TITLE_CLASS } from "@shogi/ui/components/heading-styles";
import { ListFooterText, ListMoreButton, ListNotice } from "@shogi/ui/components/list-footer";
import { ListFrame } from "@shogi/ui/components/list-frame";
import { OverlayError } from "@shogi/ui/components/overlay-notice";
import { useMoveDisplayNotation } from "@shogi/ui/components/shogi-match/hooks/useMoveNotation";
import { StudyImportDialog } from "@shogi/ui/components/study-workspace/StudyImportDialog";
import {
    StudyImportForm,
    type StudyImportOperation,
    StudyStartFromHirateButton,
} from "@shogi/ui/components/study-workspace/StudyImportForm";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@shogi/ui/primitives/alert-dialog";
import { Button } from "@shogi/ui/primitives/button";
import {
    ListRow,
    ListRows,
    ListRowText,
    listRowTargetClassName,
} from "@shogi/ui/primitives/list-row";
import { studyApiErrorText, studyErrorText } from "@shogi/ui/study/errors";
import {
    studyFirstMovesLabel,
    studyListOriginLabel,
    studyOpeningLabel,
    studyPlayersLabel,
    studyTitleRepeatsPlayers,
} from "@shogi/ui/study/view";
import { Link, useLocation, useNavigate, useRouter } from "@tanstack/react-router";
import type { ReactElement } from "react";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { Section } from "../../components/Section";
import { dispatchAuthSessionSyncEvent, useAuthSession } from "../../hooks/useAuthSession";
import { useListReturn } from "../../hooks/useListReturn";
import { useOpenPositionEditor } from "../../hooks/useOpenPositionEditor";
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
    /** 初期局面・変化を含む、ノートに入っている局面数。 */
    nodeCount: number;
    /** 最も結果が多いレイヤーでの記録局面数。 */
    resultCount: number;
    /** 最後に更新した時刻（Unix ミリ秒）。 */
    updatedAt: number;
    /** ブラウザ内にあるノートの保存の状態。クラウドにだけあるノートは null。 */
    status: StudySaveStatus | null;
    /** 端末にある要約だけから読む戦型と最初の手。取得のためにノートを開かない。 */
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

/** 続きを何ページ読んだかを、履歴の場所ごとに覚える。ノートから戻ったときに同じところまで読み直す。 */
const previousDepth = new Map<number, { entryKey: string; pages: number }>();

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

// 幅 320px では 3 つが 1 行に収まらないので、文字を折り返す。
const CREATE_BUTTON_CLASS =
    "min-w-0 flex-auto px-1 leading-tight max-sm:whitespace-normal sm:flex-none sm:px-2 lg:px-4";

const RECORD_LINK_CLASS =
    "inline-flex h-10 items-center justify-center whitespace-nowrap rounded-md border border-input bg-background px-1 text-sm font-medium text-wafuu-sumi transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-3";

/** 棋譜を貼らずに、既にある棋譜から選ぶ 2 つの入口。 */
function OtherRecordLinks(): ReactElement {
    return (
        <div className="grid grid-cols-2 gap-2 sm:flex">
            <Link
                data-usage-action="studies.from_viewer"
                to="/studies/new"
                className={RECORD_LINK_CLASS}
            >
                {t("studiesPage.list.viewerRecordsLink")}
            </Link>
            <Link
                data-usage-action="studies.from_my_games"
                to="/studies/new"
                search={{ from: "games" }}
                className={RECORD_LINK_CLASS}
            >
                {t("studiesPage.list.savedGamesLink")}
            </Link>
        </div>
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
    const openPositionEditor = useOpenPositionEditor();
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
    const [loadMoreFailed, setLoadMoreFailed] = useState(false);
    const [remoteStatus, setRemoteStatus] = useState<"ok" | "failed" | "retrying">("ok");
    const [retryCount, setRetryCount] = useState(0);
    const [error, setError] = useState<string | null>(null);
    const [isImportOpen, setIsImportOpen] = useState(false);
    const importButtonRef = useRef<HTMLButtonElement>(null);
    const headingRef = useRef<HTMLHeadingElement>(null);
    const deleteReturnFocus = useRef<HTMLElement | null>(null);
    // 削除の確認中のノートと、そのノートを含む一覧を取得したときのユーザー。確認している間に
    // アカウントが変わっても、確定のときに「誰の一覧のノートか」を取り違えないよう、一緒に持つ。
    const [deleteTarget, setDeleteTarget] = useState<{
        item: StudyListItem;
        listOwnerId: string | null;
    } | null>(null);
    // ブラウザ内の一覧（`local`）を取得したときの、同期エンジンのユーザー。匿名なら null。
    const localOwnerIdRef = useRef<string | null>(null);
    // クラウドの一覧（`remote`）を取得したときのユーザー。
    const remoteOwnerIdRef = useRef<string | null>(null);
    // いま表示している一覧の持ち主。アカウントが変わったら、前のアカウントの一覧と続きの位置を捨てる。
    const ownerKey = sessionKnown ? (userId ?? "signed-out") : "unknown";
    const ownerKeyRef = useRef(ownerKey);
    // 一覧の取得が 401 だったときに、ログイン状態の取り直しを頼んだユーザー。取り直しても
    // 同じユーザーのまま 401 が続くとき（サーバー側の障害など）に、取り直しを繰り返さないため。
    const listUnauthorizedForRef = useRef<string | null>(null);
    const { __TSR_key: entryKey, __TSR_index: historyIndex } = useLocation({
        select: (location) => location.state,
    });
    const listReturn = useListReturn();
    // ブラウザ内とクラウドの両方を読み終えた一覧の持ち主。先に出したブラウザ内の行へ戻すと、後から
    // 混ざるクラウドの行に押されてずれるので、読み終えるまで戻さない。
    const [settledOwner, setSettledOwner] = useState<string | null>(null);
    const loadedPagesRef = useRef(1);
    const depthToRestore = (): number => {
        const saved = previousDepth.get(historyIndex);
        return saved && saved.entryKey === entryKey ? saved.pages : 1;
    };
    /**
     * クラウドの一覧の続きを `count` ページまで足す。読めたページから順に出し、読めなければ理由を足に出す。
     * 読めなかったときは、その応答の状態を返す。
     */
    const appendPages = async (
        from: string | null,
        count: number,
        isStale: () => boolean,
    ): Promise<number | null> => {
        setIsLoadingMore(true);
        setLoadMoreFailed(false);
        let cursor = from;
        let failedStatus: number | null = null;
        for (let n = 0; n < count && cursor !== null; n++) {
            const listed = await client.list({ limit: REMOTE_PAGE_SIZE, cursor });
            if (isStale()) return null;
            if (!listed.ok) {
                failedStatus = listed.status;
                setLoadMoreFailed(true);
                break;
            }
            cursor = listed.data.nextCursor;
            loadedPagesRef.current += 1;
            setRemote((items) => [...items, ...listed.data.studies.map(fromRemote)]);
            setNextCursor(cursor);
            if (entryKey)
                previousDepth.set(historyIndex, {
                    entryKey,
                    pages: Math.max(cursor === null ? 1 : depthToRestore(), loadedPagesRef.current),
                });
        }
        setIsLoadingMore(false);
        return failedStatus;
    };
    const restorePages = useEffectEvent((cursor: string | null, isStale: () => boolean) =>
        appendPages(cursor, depthToRestore() - 1, isStale),
    );

    useEffect(() => {
        let cancelled = false;
        if (ownerKeyRef.current !== ownerKey) {
            ownerKeyRef.current = ownerKey;
            // 匿名のノートだけの一覧は、確認が済んでも見せてよいので、読み直すまで残す。
            // 読み込み中に戻すと取り込み欄が作り直され、貼り付けた棋譜が消える。
            if (localOwnerIdRef.current !== null) setLocal(null);
            remoteOwnerIdRef.current = null;
            setRemote([]);
            setNextCursor(null);
            setRemoteStatus("ok");
            setLoadMoreFailed(false);
            setIsLoadingMore(false);
            // 匿名のままなら、出している 0 件の画面を読み込み中に戻さない（貼り付けの途中かもしれない）。
            setSettledOwner((owner) => (userId === null ? owner : null));
            // 前のアカウントの一覧のノートの削除を、いまのアカウントで確定させない。
            setDeleteTarget(null);
        }

        const loadLocal = async (): Promise<void> => {
            try {
                const summaries = await sync.listLocal();
                if (cancelled) return;
                localOwnerIdRef.current = sync.getSession()?.userId ?? null;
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
                if (!cancelled && !isLoadingSession) setSettledOwner(ownerKey);
                return;
            }
            await ensureStudySession(userId, { confirmed: sessionConfirmed });
            await loadLocal();
            if (userId === null) {
                listUnauthorizedForRef.current = null;
                if (!cancelled) {
                    setRemote([]);
                    setNextCursor(null);
                    setSettledOwner(ownerKey);
                }
                return;
            }
            const listed = await client.list({ limit: REMOTE_PAGE_SIZE });
            if (cancelled) return;
            if (listed.ok) {
                loadedPagesRef.current = 1;
                remoteOwnerIdRef.current = userId;
                setRemote(listed.data.studies.map(fromRemote));
                setNextCursor(listed.data.nextCursor);
                setRemoteStatus("ok");
                // 戻ってきたときは、前に読んだところまで足す。
                const failedStatus = await restorePages(listed.data.nextCursor, () => cancelled);
                if (cancelled) return;
                setSettledOwner(ownerKey);
                if (failedStatus === null) listUnauthorizedForRef.current = null;
                else if (failedStatus === 401 && listUnauthorizedForRef.current !== userId) {
                    // 続きの途中でセッションが切れた。最初のページの 401 と同じく、取り直しは 1 回だけにする。
                    listUnauthorizedForRef.current = userId;
                    dispatchAuthSessionSyncEvent();
                }
            } else if (listed.status === 401 && listUnauthorizedForRef.current !== userId) {
                // セッションが切れている。ログイン状態を取り直す（未ログインと分かれば、この画面は
                // ブラウザ内のノートだけを見せ、ログインを案内する）。この取得は同期エンジンを
                // 通らないので、ここで頼まないと、ヘッダーはログイン中のままクラウドのノートだけが
                // 黙って消える。
                listUnauthorizedForRef.current = userId;
                dispatchAuthSessionSyncEvent();
            } else {
                setRemoteStatus("failed");
                setIsLoadingMore(false);
                setSettledOwner(ownerKey);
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
    }, [
        sessionKnown,
        isLoadingSession,
        userId,
        sessionConfirmed,
        ownerKey,
        sync,
        client,
        retryCount,
    ]);

    const handleLoadMore = async (): Promise<void> => {
        if (isLoadingMore || nextCursor === null) return;
        const owner = ownerKeyRef.current;
        // 戻ったときの読み直しが途中で失敗していたら、押し直しで前に読んだところまで読む。
        const count = Math.max(1, depthToRestore() - loadedPagesRef.current);
        // 読み込んでいる間にアカウントが変わっていたら、前のアカウントの続きは足さない。
        const failedStatus = await appendPages(
            nextCursor,
            count,
            () => ownerKeyRef.current !== owner,
        );
        // セッション切れなら、ログイン状態を取り直す（利用者の操作 1 回につき 1 回）。
        if (failedStatus === 401) dispatchAuthSessionSyncEvent();
    };

    // 取り込みは開け閉めでフォームごと作り直されるので、貼った文と保存の途中かどうかはここで持つ
    // （閉じて開き直したフォームから、同じ棋譜をもう一度作らせない）。
    const [importText, setImportText] = useState("");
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

    const items = mergeStudyLists(local ?? [], remote);
    const isAuthenticated = userId !== null;
    // 1 件も無いと決まるのは、ログイン状態とクラウドの最初の一覧が分かってから。それまで 0 件の画面を出さない。
    const isLoading =
        local === null ||
        (items.length === 0 &&
            (isAuthenticated ? settledOwner !== ownerKey : settledOwner === null));
    const isEmpty = !isLoading && items.length === 0;
    const notation = useMoveDisplayNotation();
    const importOptions = {
        onImport: handleImport,
        text: importText,
        onTextChange: setImportText,
        busy: isImporting || isReadingFile,
        activeOperation: importOperation,
        onOperationChange: changeImportOperation,
        // 0 件の画面では、ほかの操作の理由も、場所を取ってあるフォームの中に出す。
        error: importError ?? (isEmpty ? error : null),
        onErrorChange: (next: string | null): void => {
            setImportError(next);
            setError(null);
        },
    };

    return (
        <>
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.feature.studies.label") },
                ]}
                right={<HeaderNav />}
            />
            <PageContainer
                fill
                className={cn(
                    "landscape-phone:gap-2 landscape-phone:pt-2",
                    isEmpty && "pb-4 landscape-phone:pb-2 page-fill:overflow-y-auto",
                )}
            >
                <div className="flex shrink-0 flex-col gap-3 md:flex-row md:items-center landscape-phone:flex-row landscape-phone:items-center">
                    <div className="flex min-h-10 min-w-0 flex-1 items-center justify-between gap-3">
                        <h1
                            ref={headingRef}
                            tabIndex={-1}
                            className={cn(PAGE_TITLE_CLASS, "shrink-0")}
                        >
                            {t("seo.feature.studies.label")}
                        </h1>
                        {remoteStatus !== "ok" ? (
                            <div className="flex min-w-0 items-center gap-2">
                                <p role="alert" className="min-w-0 text-xs text-destructive">
                                    {t("studiesPage.list.cloudUnavailableMessage")}
                                </p>
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={remoteStatus === "retrying"}
                                    onClick={() => {
                                        setRemoteStatus("retrying");
                                        setRetryCount((count) => count + 1);
                                    }}
                                    className="shrink-0 text-wafuu-sumi max-md:h-10"
                                >
                                    {t("common.retryButton")}
                                </Button>
                            </div>
                        ) : (
                            !isLoading &&
                            !isAuthenticated &&
                            items.length > 0 && (
                                <a
                                    href={buildLoginHref("/studies")}
                                    className="flex min-h-10 min-w-0 items-center text-xs text-wafuu-ai underline underline-offset-2 hover:text-wafuu-ai-light"
                                >
                                    {t("studiesPage.list.signInToSaveLink")}
                                </a>
                            )
                        )}
                    </div>
                    {/* 一覧が届く前から最終の位置に置く。0 件のときは取り込みの欄を画面に置くので「棋譜を取り込む」は隠すが、
                        場所は残して「平手から…」を動かさない（狭い幅では右、広い幅では左が空く）。 */}
                    <div className="flex shrink-0 gap-2">
                        <StudyStartFromHirateButton
                            onImport={startFromHirate}
                            onErrorChange={(next) => {
                                setImportError(null);
                                setError(next);
                            }}
                            busy={isImporting || isReadingFile}
                            shortOnNarrow
                            className={CREATE_BUTTON_CLASS}
                        />
                        <Button
                            type="button"
                            variant="outline"
                            data-usage-action="studies.set_up_position"
                            disabled={isImporting || isReadingFile}
                            onClick={openPositionEditor}
                            className={CREATE_BUTTON_CLASS}
                        >
                            {t("study.create.setUpPositionButton")}
                        </Button>
                        <Button
                            ref={importButtonRef}
                            type="button"
                            variant="outline"
                            data-usage-action="studies.import_toggle"
                            aria-haspopup="dialog"
                            aria-expanded={isImportOpen}
                            onClick={() => setIsImportOpen(true)}
                            className={cn(
                                CREATE_BUTTON_CLASS,
                                "md:-order-1 landscape-phone:-order-1",
                                isEmpty && "invisible",
                            )}
                        >
                            {t("studiesPage.list.importButton")}
                        </Button>
                    </div>
                </div>

                {isLoading && (
                    <ListFrame footer={null}>
                        <ListNotice>{t("common.loadingMessage")}</ListNotice>
                    </ListFrame>
                )}

                {isEmpty && (
                    <Section
                        title={t("studiesPage.list.createFromGameButton")}
                        className="max-sm:p-4 landscape-phone:gap-2 landscape-phone:p-3"
                    >
                        <StudyImportForm {...importOptions}>
                            <div className="flex flex-col gap-2 border-t border-border pt-3 landscape-phone:pt-2">
                                <p className="text-sm text-wafuu-sumi-light">
                                    {t("studiesPage.list.otherRecordButton")}
                                </p>
                                <OtherRecordLinks />
                            </div>
                        </StudyImportForm>
                    </Section>
                )}

                {!isLoading && items.length > 0 && (
                    <ListFrame
                        footer={
                            <>
                                <ListFooterText isError={loadMoreFailed}>
                                    {loadMoreFailed ? (
                                        t("common.loadMoreError")
                                    ) : (
                                        <>
                                            <span className="mr-3">
                                                {t("studiesPage.list.noteCount", {
                                                    count: items.length,
                                                })}
                                            </span>
                                            {!isAuthenticated && (
                                                <span>
                                                    {t("studiesPage.list.localOnlyMessage")}
                                                </span>
                                            )}
                                        </>
                                    )}
                                </ListFooterText>
                                {isAuthenticated && (
                                    <ListMoreButton
                                        hasMore={nextCursor !== null}
                                        isLoading={isLoadingMore}
                                        failed={loadMoreFailed}
                                        onLoadMore={() => void handleLoadMore()}
                                    />
                                )}
                            </>
                        }
                    >
                        <ListRows aria-label={t("seo.feature.studies.label")}>
                            {items.map((item) => {
                                const players = studyPlayersLabel(item.meta);
                                const originLabel = studyListOriginLabel(item.origin);
                                const playersRepeatTitle = studyTitleRepeatsPlayers(
                                    item.title,
                                    item.meta,
                                );
                                const opening = studyOpeningLabel(item.preview?.openings ?? []);
                                // 対局者名の無いノートは表題が日時だけなので、最初の手で見分けられるようにする。
                                const firstMoves =
                                    !players && item.preview
                                        ? studyFirstMovesLabel(item.preview, notation)
                                        : null;
                                const save = saveLabel(item.status);
                                const isPending = item.status?.state === "pending";
                                // 結果が最も多いレイヤーの件数。棋譜に付いた評価値や閲覧履歴は含まず、
                                // 0 件でも未解析とは限らない。全局面の解析を目標にも見せない。
                                const count =
                                    item.resultCount > 0
                                        ? t("studiesPage.list.analysisCount", {
                                              analyzed: item.resultCount,
                                          })
                                        : firstMoves
                                          ? null
                                          : t("studiesPage.list.positionCount", {
                                                count: item.nodeCount,
                                            });
                                const updated = new Date(item.updatedAt);
                                const updatedAt = formatDateTime(updated, {
                                    ...(updated.getFullYear() !== new Date().getFullYear() && {
                                        year: "numeric",
                                    }),
                                    month: "numeric",
                                    day: "numeric",
                                    hour: "numeric",
                                    minute: "numeric",
                                });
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
                                                    date: updatedAt,
                                                })}
                                                className="px-3 text-wafuu-sumi hover:bg-destructive/10 hover:text-destructive max-md:h-10"
                                            >
                                                {t("common.deleteButton")}
                                            </Button>
                                        }
                                    >
                                        <Link
                                            to="/studies/$studyId"
                                            params={{ studyId: item.id }}
                                            ref={
                                                settledOwner === ownerKey &&
                                                listReturn.selectedId === item.id
                                                    ? listReturn.restore
                                                    : undefined
                                            }
                                            onClick={(event) =>
                                                listReturn.remember(item.id, event.currentTarget)
                                            }
                                            className={cn(listRowTargetClassName, "py-1.5")}
                                        >
                                            <ListRowText
                                                title={<span title={item.title}>{item.title}</span>}
                                                meta={
                                                    <>
                                                        {/* 入りきらない項目は後ろから省かれるので、保存できていない知らせ、見分けるための手順と
                                                            日時の順に出す。 */}
                                                        {save.attention && (
                                                            <span className="text-destructive">
                                                                {save.text}
                                                            </span>
                                                        )}
                                                        {isPending && <span>{save.text}</span>}
                                                        {firstMoves && (
                                                            <span className="tabular-nums">
                                                                {firstMoves}
                                                            </span>
                                                        )}
                                                        <span>
                                                            {t("studiesPage.list.updatedAt", {
                                                                date: updatedAt,
                                                            })}
                                                        </span>
                                                        {opening && (
                                                            <span className="text-wafuu-sumi">
                                                                {opening}
                                                            </span>
                                                        )}
                                                        {count && (
                                                            <span className="tabular-nums">
                                                                {count}
                                                            </span>
                                                        )}
                                                        {players && !playersRepeatTitle && (
                                                            <span>{players}</span>
                                                        )}
                                                        {originLabel && <span>{originLabel}</span>}
                                                        {/* 未ログインでは全部がこのブラウザの中だけなので、足の 1 行で伝える。 */}
                                                        {!save.attention &&
                                                            !isPending &&
                                                            isAuthenticated && (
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
                    </ListFrame>
                )}
            </PageContainer>

            <OverlayError message={isEmpty ? null : error} onDismiss={() => setError(null)} />
            <StudyImportDialog
                {...importOptions}
                open={isImportOpen}
                onOpenChange={setIsImportOpen}
                title={t("studiesPage.list.createFromGameButton")}
                returnFocusRef={importButtonRef}
            >
                <OtherRecordLinks />
            </StudyImportDialog>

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
                        <AlertDialogCancel>{t("common.dismissButton")}</AlertDialogCancel>
                        <AlertDialogAction onClick={() => void handleDelete()}>
                            {t("studiesPage.list.confirmDeleteButton")}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
