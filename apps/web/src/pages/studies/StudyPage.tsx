import type { GetGameResponse } from "@shogi/api-contract";
import {
    applyStudyOps,
    STUDY_LIMITS,
    type StudyDocument,
    type StudyMeta,
    type StudyOp,
} from "@shogi/app-core";
import { type SimpleMessageId, t, tRich } from "@shogi/i18n";
import {
    createStudyApiClient,
    isStudyAnalysisOp,
    type StoredStudy,
    StudySyncError,
    toStudyDocument,
} from "@shogi/study-client";
import type { StudyApplyOpsOptions, StudyCommentDraft, StudyWorkspaceViewState } from "@shogi/ui";
import { downloadTextFile, NnueLibraryDialog, StudyWorkspace, useIsMobile } from "@shogi/ui";
import { gameRecordStudyEndingMeta } from "@shogi/ui/components/study-workspace/studyEntry";
import {
    studyApiErrorText,
    studyErrorText,
} from "@shogi/ui/components/study-workspace/studyErrorText";
import type { StudyKifuSource } from "@shogi/ui/components/study-workspace/studyImport";
import { getRouteApi, Link, useNavigate } from "@tanstack/react-router";
import type { ReactElement, ReactNode } from "react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { HeaderNav } from "../../components/HeaderNav";
import { NavDrawer } from "../../components/NavDrawer";
import { PageContainer } from "../../components/PageContainer";
import { PageHeader } from "../../components/PageHeader";
import { LoadingIndicator } from "../../components/PageLoading";
import { Section } from "../../components/Section";
import { useAccountNnue } from "../../hooks/useAccountNnue";
import { dispatchAuthSessionSyncEvent, useAuthSession } from "../../hooks/useAuthSession";
import { usePlayFromPosition } from "../../hooks/usePlayFromPosition";
import { resolveBuiltinEngineIdentity } from "../../lib/builtinEngine";
import { buildLoginHref } from "../../lib/loginReturn";
import {
    applyStudyCommentDraftChange,
    readStudyCommentDrafts,
    removeStudyCommentDrafts,
} from "../../lib/studyDrafts";
import { createStudyFromDocument, createStudyFromKifuSource } from "../../lib/studyEntry";
import { ensureStudySession, getStudySync } from "../../lib/studySync";
import { createWebEngineOptions } from "../../platform/wasm-engine-client";
import { StudyShareDialog } from "./StudyShareDialog";

const builtinEngine = resolveBuiltinEngineIdentity();

const studyApi = createStudyApiClient();
const routeApi = getRouteApi("/studies/$studyId");

type LoadState =
    | { status: "loading" }
    | {
          status: "ready";
          studyId: string;
          doc: StudyDocument;
          view: StudyWorkspaceViewState | null;
          /** ノートの持ち主（匿名のノートは null）。 */
          ownerId: string | null;
          /**
           * 開いている間にログインが切れて、ノートが見えなくなった（保存できない）。または、
           * サーバーが 401 を返してから、ログイン状態を確かめ直せていない（ブラウザ内には
           * 書けても、送れない）。「見つかりません」にはせず、画面を残して編集だけを止める。
           */
          locked: boolean;
          /** 前回、保存できないまま残っていたコメントの入力（手ごと）。 */
          drafts: StudyCommentDraft[];
          /**
           * 画面の文書が、サーバーの最新の内容を取り込んだものか（取り込む相手がいないノートは
           * 常に true）。false の間は、コメントの下書きを自動では保存しない。
           */
          fresh: boolean;
      }
    | { status: "public"; studyId: string; doc: StudyDocument }
    /** ブラウザ内にもクラウドにも無い。 */
    | { status: "not_found" }
    /** ブラウザ内に無く、クラウドにも問い合わせられなかった。 */
    | { status: "unavailable"; message: string }
    /** 開いている間に削除された。 */
    | { status: "removed" };

/** ログイン状態。`error` は、確認そのものができなかった（backend に届かない、など）。 */
type SessionState = "loading" | "error" | "known";

/** 上限の名前（保存層・サーバーが返す `limit`）ごとの、その場で分かる文言。 */
const LIMIT_MESSAGE: Record<string, SimpleMessageId> = {
    commentBytes: "studiesPage.detail.commentTooLongError",
    nodesPerStudy: "studiesPage.detail.nodeLimitError",
    lineLength: "studiesPage.detail.moveLimitError",
    layersPerStudy: "studiesPage.detail.analysisSettingsLimitError",
    titleLength: "studiesPage.detail.titleLimitError",
    treeBytes: "studiesPage.detail.recordTooLargeError",
    aliasesPerLayer: "studiesPage.detail.modelSettingsLimitError",
    layerResultsBytes: "studiesPage.detail.analysisResultsLimitError",
};

/** 変更を保存できなかった理由を、利用者向けの文言にする。 */
function describeOpError(error: unknown): string {
    const fields = error !== null && typeof error === "object" ? error : {};
    const limit = "limit" in fields ? fields.limit : undefined;
    if (typeof limit === "string" && Object.hasOwn(LIMIT_MESSAGE, limit)) {
        return t(LIMIT_MESSAGE[limit]);
    }
    if ("code" in fields && fields.code === "not_found") {
        return t("studiesPage.detail.savePermissionError");
    }
    return t("studiesPage.detail.saveError", { detail: studyErrorText(error) });
}

/** コメントとして保存できる長さか（長すぎる下書きは、短くするまで保存されない）。 */
const fitsCommentLimit = (text: string): boolean =>
    new TextEncoder().encode(text).length <= STUDY_LIMITS.commentBytes;

/** ログインへ進む先。ログイン後は元のノートの画面へ戻る。 */
const loginHref = (studyId: string): string => buildLoginHref(`/studies/${studyId}`);

/** 元の棋譜へのリンク。貼り付けた棋譜には無い。 */
function renderOriginLink(origin: StudyDocument["origin"]): ReactNode {
    const className =
        "text-wafuu-ai underline underline-offset-2 hover:text-wafuu-ai-light focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
    if (origin.ref === null) return undefined;
    if (origin.kind === "rshogi_csa") {
        return (
            <Link to="/rshogi-viewer/$gameId" params={{ gameId: origin.ref }} className={className}>
                {t("studiesPage.detail.originalRecordLink")}
            </Link>
        );
    }
    if (origin.kind === "game_record") {
        return (
            <Link to="/games/$gameId" params={{ gameId: origin.ref }} className={className}>
                {t("studiesPage.detail.originalGameLink")}
            </Link>
        );
    }
    return undefined;
}

function StudyStateCard({ title, children }: { title: string; children: ReactNode }): ReactElement {
    return (
        <PageContainer width="narrow">
            <Section title={title}>
                {children}
                <Link
                    to="/studies"
                    className="self-start text-sm text-wafuu-ai underline underline-offset-2 hover:text-wafuu-ai-light"
                >
                    {t("studiesPage.detail.listLink")}
                </Link>
            </Section>
        </PageContainer>
    );
}

export default function StudyPage(): ReactElement {
    const { studyId } = routeApi.useParams();
    const { node: sharedNode } = routeApi.useSearch();
    const linkedNodeId = sharedNode?.slice(2) ?? null;
    const navigate = useNavigate();
    const isMobile = useIsMobile();
    const playFromPosition = usePlayFromPosition();
    // 作り終えたときに、作り始めたノートをまだ開いていれば、新しいノートへ移る（保存を待つ間に
    // 別の画面へ移っていたら、そこから勝手に動かさない）。
    const shownStudyRef = useRef<string | null>(studyId);
    useEffect(() => {
        shownStudyRef.current = studyId;
        return () => {
            shownStudyRef.current = null;
        };
    }, [studyId]);
    const openCreated = async (
        startedFrom: string,
        created: string,
        shouldOpen: () => boolean,
    ): Promise<void> => {
        if (shownStudyRef.current !== startedFrom || !shouldOpen()) return;
        await navigate({ to: "/studies/$studyId", params: { studyId: created } });
    };
    // 閲覧のみのノート（他の人の公開ノート）からも作れる。作ったノートは自分のノートになる。
    const newNote = {
        onCreateFromNote: async (
            doc: StudyDocument,
            { shouldOpen }: { shouldOpen: () => boolean },
        ): Promise<void> => {
            const startedFrom = studyId;
            // アカウントのノートの写しは、そのアカウントのノートとしてしか作らない（別のタブでアカウントを
            // 切り替えた直後などに、元のノートを読めないアカウントへ中身を渡さない）。
            const sourceOwner = state.status === "ready" ? state.ownerId : null;
            let created: string;
            try {
                ({ studyId: created } = await createStudyFromDocument(doc, {
                    sync,
                    ...(sourceOwner !== null ? { requiredOwner: sourceOwner } : {}),
                }));
            } catch (error) {
                if (error instanceof StudySyncError && error.code === "owner_mismatch") {
                    throw new Error(t("studiesPage.detail.wrongOwnerError"));
                }
                throw error;
            }
            await openCreated(startedFrom, created, shouldOpen);
        },
        onImport: async (
            source: StudyKifuSource,
            { shouldOpen }: { shouldOpen: () => boolean },
        ): Promise<void> => {
            const startedFrom = studyId;
            const { studyId: created } = await createStudyFromKifuSource(source, {
                sync,
                shouldCreate: shouldOpen,
            });
            await openCreated(startedFrom, created, shouldOpen);
        },
    };
    const { session, isLoadingSession, sessionError, refreshSession } = useAuthSession();
    // 取り直しに失敗して前の値が残っているだけのときは、その値を同期エンジンへ伝え直さない。
    const sessionConfirmed = sessionError === null;
    const sessionState: SessionState = isLoadingSession
        ? "loading"
        : session === null
          ? "error"
          : "known";
    const userId = session?.authenticated ? session.user.id : null;
    const sync = getStudySync();
    const [engineOptions] = useState(createWebEngineOptions);
    const [state, setState] = useState<LoadState>({ status: "loading" });
    const [reloadCount, setReloadCount] = useState(0);
    const [sharing, setSharing] = useState<{
        studyId: string;
        nodeId: string;
        copyKif: () => Promise<boolean>;
    } | null>(null);
    const [isTitleDialogOpen, setIsTitleDialogOpen] = useState(false);
    const [notice, setNotice] = useState<{ id: number; text: string; type: "error" } | null>(null);
    const [isNnueLibraryOpen, setIsNnueLibraryOpen] = useState(false);
    const nnueAccount = useAccountNnue();
    const saveStatus = useSyncExternalStore(
        (listener) => sync.subscribeStatus(studyId, listener),
        () => sync.getStatus(studyId),
    );

    // ノートを開いたときに戻した書きかけの内容（ノート → 手 → 内容）。この画面が引き継いだ
    // 書きかけとして、置き換え・破棄のときに一緒に片付ける（別のタブの書きかけと区別する）。
    const restoredDraftsRef = useRef(new Map<string, Map<string, string>>());
    const savedGameEndingRef = useRef<{
        id: string;
        owner: string;
        meta: Promise<StudyMeta>;
    } | null>(null);

    // 非同期の処理から、いまの画面の状態を見るための写し。
    const stateRef = useRef(state);
    stateRef.current = state;

    // ノートごとの、こちらの編集の進み具合。
    // - `seq`: 編集のたびに増える。保存層から読み直している間に編集があったかを見分ける。
    // - `pending`: 保存層への書き込みを待っている数。
    const writesRef = useRef(new Map<string, { seq: number; pending: number }>());
    const writesOf = (id: string): { seq: number; pending: number } => {
        let entry = writesRef.current.get(id);
        if (!entry) {
            entry = { seq: 0, pending: 0 };
            writesRef.current.set(id, entry);
        }
        return entry;
    };

    /**
     * 保存層の内容を画面に出す。文書を画面に反映するのは、必ずここを通す
     * （開く・開き直す・他のタブや端末の変更の取り込み・拒否された操作の取り消し）。
     *
     * 読んでいる間にこちらで編集があったら、古い内容で上書きしないよう、読み直す。
     *
     * @param mode `open` は、まだ開いていなければ開く。`refresh` は、開いている画面の更新だけ。
     * @returns 保存層にノートが無かった（見えなかった）ら false。
     */
    const presentFromStore = async (
        targetId: string,
        mode: "open" | "refresh",
        isCancelled: () => boolean,
    ): Promise<boolean> => {
        const writes = writesOf(targetId);
        // 表示の状態（このブラウザだけの状態）は、最初に開くときにだけ使う。読めなくても開く。
        let view: StudyWorkspaceViewState | null = null;
        if (mode === "open") {
            try {
                const stored = await sync.getViewState(targetId);
                view = {
                    currentNodeId:
                        typeof stored.currentNodeId === "string" ? stored.currentNodeId : null,
                };
            } catch {
                view = null;
            }
        }
        for (;;) {
            const seq = writes.seq;
            // 最新の内容を取り込めているかは、読む前に確かめる（取り込みが済んでいれば、これから
            // 読む内容はその結果を含む。読んだあとに確かめると、古い内容を最新と取り違えうる）。
            const fresh = sync.getPullState(targetId) !== "pending";
            await sync.whenLocalWritesSettled();
            let stored: StoredStudy | null;
            try {
                stored = await sync.load(targetId);
            } catch {
                return false;
            }
            if (isCancelled()) return true;
            // 読んでいる間に編集があった。いま読んだ内容は古いので、読み直す。
            if (writes.seq !== seq) continue;
            if (!stored || stored.deleting) return false;
            if (stored.mergedInto !== null) {
                void navigate({
                    to: "/studies/$studyId",
                    params: { studyId: stored.mergedInto },
                    replace: true,
                });
                return true;
            }
            const { owner } = stored;
            let doc = stored.doc;
            if (
                owner &&
                sync.getSession()?.userId === owner &&
                !sync.isUnauthorized() &&
                doc.origin.kind === "game_record" &&
                doc.origin.ref &&
                doc.meta.termination &&
                !doc.meta.kifEndingNodeId
            ) {
                const gameId = doc.origin.ref;
                let cached = savedGameEndingRef.current;
                if (cached?.id !== gameId || cached.owner !== owner) {
                    const meta: Promise<StudyMeta> = fetch(
                        `/api/games/${encodeURIComponent(gameId)}`,
                        {
                            credentials: "same-origin",
                            signal: AbortSignal.timeout(3000),
                        },
                    )
                        .then(async (response) => {
                            if (response.status === 404) return {};
                            if (!response.ok) throw new Error("元の対局を読み込めませんでした");
                            const { game } = (await response.json()) as GetGameResponse;
                            return game.id === gameId ? gameRecordStudyEndingMeta(game) : {};
                        })
                        .catch(() => {
                            if (savedGameEndingRef.current?.meta === meta) {
                                savedGameEndingRef.current = null;
                            }
                            return {};
                        });
                    cached = { id: gameId, owner, meta };
                    savedGameEndingRef.current = cached;
                }
                const metadata = await cached.meta;
                if (isCancelled()) return true;
                if (writes.seq !== seq) continue;
                if (sync.getSession()?.userId === owner && !sync.isUnauthorized()) {
                    doc = { ...doc, meta: { ...doc.meta, ...metadata } };
                }
            }
            // サーバーが 401 を返してから、ログイン状態を確かめ直せるまで（同期エンジンに
            // 伝え直されるまで）は、アカウントのノートの編集を止めたままにする。確かめ直しに
            // 失敗すると、認証の状態には前のユーザーが残るので、ノートは読めてしまう。
            // 読んでいる間に、同期エンジンから見たユーザーが持ち主でなくなっていたとき（別のタブで
            // ログアウト・アカウントを切り替えていた）も、同じく止める。
            const locked =
                owner !== null &&
                (sync.isUnauthorized() || (sync.getSession()?.userId ?? null) !== owner);
            const linkedNode =
                linkedNodeId !== null && Object.hasOwn(doc.tree.nodes, linkedNodeId)
                    ? linkedNodeId
                    : null;
            let viewerNodeId: string | null = null;
            const entry = window.history?.state?.studyViewerEntry;
            if (mode === "open" && entry?.studyId === targetId) {
                if (Object.hasOwn(doc.tree.nodes, entry.nodeId)) viewerNodeId = entry.nodeId;
                const nextState = { ...window.history.state };
                delete nextState.studyViewerEntry;
                window.history.replaceState(nextState, "");
            }
            setState((previous) => {
                if (previous.status === "ready" && previous.studyId === targetId) {
                    // 開いている画面の更新。表示の状態と書きかけは、画面が持っているものを使う。
                    return { ...previous, doc, ownerId: owner, locked, fresh };
                }
                if (mode === "refresh") return previous;
                // 前回、保存できないまま残っていたコメントは、その手のコメント欄に戻す。
                // 保存できる長さの下書き（ログインが切れて保存できなかった入力）があれば、その手を
                // 開く（開けば自動で保存される）。長すぎる下書きは、棋譜の印で知らせる。
                const drafts: StudyCommentDraft[] = readStudyCommentDrafts(targetId, owner);
                restoredDraftsRef.current.set(
                    targetId,
                    new Map(drafts.map((draft) => [draft.nodeId, draft.text])),
                );
                const resumable = [...drafts]
                    .reverse()
                    .find((draft) => fitsCommentLimit(draft.text));
                const startingNode = linkedNode ?? viewerNodeId;
                return {
                    status: "ready",
                    studyId: targetId,
                    doc,
                    view: startingNode
                        ? { currentNodeId: startingNode, rememberOnOpen: true }
                        : resumable
                          ? {
                                currentNodeId: resumable.nodeId,
                            }
                          : view,
                    ownerId: owner,
                    locked,
                    drafts,
                    fresh,
                };
            });
            return true;
        }
    };

    // 画面を離れたノート。離れるときの送信（下の後始末の `flush`）は、子の後始末の書き込み
    // （コメント欄を閉じるときの保存など）より先に走るので、そのあとの書き込みは別に送る。
    const leftStudyIdsRef = useRef(new Set<string>());

    useEffect(() => {
        let cancelled = false;
        let openedLocal = false;
        leftStudyIdsRef.current.delete(studyId);
        const isCancelled = (): boolean => cancelled;
        // 同じノートを開き直すだけのとき（ログイン状態が変わった、など）は、画面を作り直さない
        // （作り直すと、実行中の解析が止まり、書きかけのコメントも消えてしまう）。
        setState((previous) =>
            previous.status === "ready" && previous.studyId === studyId
                ? previous
                : { status: "loading" },
        );

        const goTo = (targetId: string): void => {
            void navigate({
                to: "/studies/$studyId",
                params: { studyId: targetId },
                replace: true,
            });
        };

        /** 開いているアカウントのノートの編集を止める（画面は残す）。 */
        const lockOpenStudy = (): void => {
            setState((previous) =>
                previous.status === "ready" &&
                previous.studyId === studyId &&
                previous.ownerId !== null
                    ? { ...previous, locked: true }
                    : previous,
            );
        };

        /**
         * 開いていたアカウントのノートが、ログインが切れて見えなくなったか。
         * その場合は「見つかりません」にせず、画面を残して編集を止める。
         */
        const lockIfWasOpen = (): boolean => {
            const current = stateRef.current;
            if (
                current.status !== "ready" ||
                current.studyId !== studyId ||
                current.ownerId === null ||
                // 別のアカウントでログインした場合は、前のアカウントのノートを画面に残さない
                // （確かめ直しに失敗して前の値が残っているだけのときは、別のアカウントとは言えない）。
                (userId !== null && sessionConfirmed)
            ) {
                return false;
            }
            lockOpenStudy();
            return true;
        };

        const presentPublicStudy = async (): Promise<boolean> => {
            try {
                const result = await studyApi.getPublic(studyId);
                if (cancelled) return true;
                if (result.ok) {
                    setState({
                        status: "public",
                        studyId,
                        doc: toStudyDocument(result.data.study),
                    });
                } else if (result.status === 404) {
                    return false;
                } else {
                    setState({
                        status: "unavailable",
                        message: studyApiErrorText(result.error, `HTTP ${result.status}`),
                    });
                }
            } catch {
                if (!cancelled) {
                    setState({
                        status: "unavailable",
                        message: t("studiesPage.detail.sharedNoteError"),
                    });
                }
            }
            return true;
        };

        const presentOpenFailure = async (message?: string): Promise<void> => {
            if (cancelled || lockIfWasOpen()) return;
            if (
                sessionState !== "known" ||
                !sessionConfirmed ||
                (userId !== null && sync.isUnauthorized())
            ) {
                setState((previous) =>
                    sessionState === "error" &&
                    previous.status === "ready" &&
                    previous.studyId === studyId
                        ? previous
                        : {
                              status: "unavailable",
                              message: t("studiesPage.detail.sessionError"),
                          },
                );
            } else if (message !== undefined) {
                setState({ status: "unavailable", message });
            } else if (!(await presentPublicStudy()) && !cancelled) {
                setState({ status: "not_found" });
            }
        };

        const unsubscribe = sync.subscribeEvents((event) => {
            if (cancelled) return;
            if (event.type === "unauthorized") {
                // セッションが切れた（401 を受けた、または別のタブでのログアウト・アカウントの切り替えが
                // 分かった）。確かめ直せるまで、アカウントのノートの編集を止める: 確かめ直しに失敗すると
                // 認証の状態には前のユーザーが残り、送れない編集を続けられてしまう。
                // 解くのは、確かめ直せて、同じ持ち主としてノートを読めたとき（`presentFromStore`）。
                // ログイン状態の取り直しは `getStudySync` が頼む（取り直すと、保存の案内が
                // 「ログインすると…」に変わる）。
                lockOpenStudy();
                return;
            }
            if (event.studyId !== studyId || stateRef.current.status === "public") return;
            if (event.type === "pulled") {
                // サーバーの最新の内容を取り込めた。その内容を画面に出してから、コメントの下書きの
                // 保存を解く（`presentFromStore` が、最新かどうかも一緒に反映する）。
                void presentFromStore(studyId, "refresh", isCancelled);
                return;
            }
            if (event.type === "merged") {
                // 同じ元棋譜のノートが既にあった。成果はそのノートに統合済み。
                goTo(event.into);
            } else if (event.type === "removed") {
                // ノートが消えたら、その書きかけも残さない。
                removeStudyCommentDrafts(studyId);
                setState({ status: "removed" });
            } else if (event.origin !== "local") {
                // 他のタブ・他の端末の変更を取り込む。
                void presentFromStore(studyId, "refresh", isCancelled);
            }
        });

        void (async () => {
            if (sessionState !== "known") {
                // ログイン状態が分かる前に出してよいのは、匿名のノート（未ログイン中に作ったノート）だけ。
                // アカウントのノートは保存層が返さない（`load` が null）。その場合は「見つかりません」と
                // 決めつけず、ログイン状態が分かるまで読み込み中のままにする。
                const shown = await presentFromStore(studyId, "open", isCancelled);
                if (cancelled) return;
                if (shown) {
                    openedLocal = true;
                    return;
                }
                if (sessionState === "error") await presentOpenFailure();
                return;
            }
            // ログイン状態を伝え、未ログイン中に作ったノートをアカウントへ引き継いでから開く。
            await ensureStudySession(userId, { confirmed: sessionConfirmed });
            if (cancelled) return;
            const result = await sync.open(studyId);
            if (cancelled) return;
            if (result.status === "merged") {
                goTo(result.into);
                return;
            }
            // 開けたら、保存層の内容を画面に出す（`open` が返した文書は、待っている間の編集で
            // 古くなっていることがあるので、そのままは使わない）。
            if (result.status === "ok") {
                openedLocal = true;
                if (await presentFromStore(studyId, "open", isCancelled)) return;
                await presentOpenFailure(t("studiesPage.detail.loadError"));
                return;
            }
            await presentOpenFailure(
                result.status === "unavailable"
                    ? studyApiErrorText({ error: result.code, message: result.message }, "")
                    : undefined,
            );
        })().catch((error: unknown) => presentOpenFailure(studyErrorText(error)));

        return () => {
            cancelled = true;
            leftStudyIdsRef.current.add(studyId);
            unsubscribe();
            sync.close(studyId);
            // 画面を離れるときは、間引きを待たずに送る。
            if (openedLocal) void sync.flush(studyId).catch(() => undefined);
        };
    }, [studyId, sessionState, userId, sessionConfirmed, sync, navigate, reloadCount]);

    /**
     * 編集の操作を画面にすぐ反映し、保存層（ブラウザ内 → クラウド）へ流す。
     * 保存層が受け付けなかったら、理由を出して画面を保存済みの内容に戻し、`false` を返す。
     *
     * `targetId` は、この関数を渡した画面のノート。画面を離れたあとに届いた操作（解析の残りの
     * 結果など）が、次に開いたノートの表示を変えないよう、必ずこの ID に対して行う。
     */
    const applyOpsTo = (
        targetId: string,
        ops: StudyOp[],
        options?: StudyApplyOpsOptions,
    ): Promise<boolean> => {
        const current = stateRef.current;
        // 編集できない間（ログインが切れた）は、保存を試みない。書きかけは画面と下書きに残る。
        // 解析結果だけは、持ち主のままセッションが切れた（401）間ならブラウザ内に保存する
        // （同期エンジンは送らずに貯めておく）。捨てると、その局面を読み直すしかなくなる。
        if (
            current.status === "ready" &&
            current.studyId === targetId &&
            current.locked &&
            !(
                ops.length > 0 &&
                ops.every(isStudyAnalysisOp) &&
                sync.getSession()?.userId === current.ownerId
            )
        ) {
            return Promise.resolve(false);
        }
        const writes = writesOf(targetId);
        writes.seq += 1;
        writes.pending += 1;
        setState((previous) => {
            if (previous.status !== "ready" || previous.studyId !== targetId) return previous;
            try {
                return { ...previous, doc: applyStudyOps(previous.doc, ops) };
            } catch {
                // 形の正しくない操作。保存層も同じ理由で拒否するので、理由はそちらで出す。
                return previous;
            }
        });
        // 画面を離れたあとに届いた書き込みは、離れるときの送信に間に合わないので間引かずに送る。
        const flushDelayMs = leftStudyIdsRef.current.has(targetId) ? 0 : options?.syncDelayMs;
        return sync.applyOps(targetId, ops, { flushDelayMs }).then(
            (doc) => {
                writes.pending -= 1;
                // 待っている書き込みが無くなったら、保存層の内容に揃える。
                if (writes.pending === 0) {
                    setState((previous) =>
                        previous.status === "ready" && previous.studyId === targetId
                            ? { ...previous, doc }
                            : previous,
                    );
                }
                return true;
            },
            (error: unknown) => {
                writes.pending -= 1;
                console.error("[study] 変更を保存できませんでした", error);
                setNotice((previous) => ({
                    id: (previous?.id ?? 0) + 1,
                    text: describeOpError(error),
                    type: "error",
                }));
                // 画面に先に反映していた分を取り消す（保存されている内容に戻す）。
                writes.seq += 1;
                void presentFromStore(targetId, "refresh", () => false);
                return false;
            },
        );
    };

    const goToLogin = (): void => {
        // OAuth でページが遷移するので、ブラウザ内への書き込みが終わってから進む。
        void sync
            .whenLocalWritesSettled()
            .catch(() => undefined)
            .then(() => {
                window.location.assign(loginHref(studyId));
            });
    };

    const isLocked = state.status === "ready" && state.locked;

    const handleLogin = (): void => {
        if (!isLocked) {
            goToLogin();
            return;
        }
        // ログインが切れて編集を止めている間の「ログインし直す」。別のタブでログインし直して
        // いることがあるので、まずセッションを確かめる。ログイン済みなら、ログインの画面へは
        // 送らず、ログイン状態を取り直す（同じ持ち主なら、その場で編集できるようになる）。
        void fetch("/api/auth/session", { credentials: "same-origin" })
            .then(async (response) => {
                if (!response.ok) return false;
                const payload: unknown = await response.json();
                return (
                    payload !== null &&
                    typeof payload === "object" &&
                    "authenticated" in payload &&
                    payload.authenticated === true
                );
            })
            .catch(() => false)
            .then((authenticated) => {
                if (authenticated) dispatchAuthSessionSyncEvent();
                else goToLogin();
            });
    };

    // 編集を止めている間にこのタブへ戻ってきたら、セッションを取り直す（別のタブでログイン
    // し直していれば、その場で編集できるようになる）。
    useEffect(() => {
        if (!isLocked) return;
        const recheck = (): void => {
            if (document.visibilityState === "visible") dispatchAuthSessionSyncEvent();
        };
        document.addEventListener("visibilitychange", recheck);
        window.addEventListener("focus", recheck);
        return () => {
            document.removeEventListener("visibilitychange", recheck);
            window.removeEventListener("focus", recheck);
        };
    }, [isLocked]);

    /**
     * 読み込めなかったあとの「もう一度読み込む」。ログイン状態の確認からやり直す
     * （確認そのものが失敗していた場合、ノートだけ読み直しても開けない）。
     */
    const handleReload = (): void => {
        void refreshSession();
        setReloadCount((count) => count + 1);
    };

    const handleDiscard = (): void => {
        void sync
            .deleteStudy(studyId)
            .then(() => {
                removeStudyCommentDrafts(studyId);
                return navigate({ to: "/studies" });
            })
            .catch((error: unknown) => {
                console.error("[study] ノートを削除できませんでした", error);
            });
    };

    // パンくずは表示名をキーにするので、一覧の「研究ノート」と同じ名前にならないようにする。
    const title =
        (state.status === "ready" || state.status === "public") &&
        state.studyId === studyId &&
        state.doc.title !== "研究ノート"
            ? state.doc.title
            : t("studiesPage.detail.fallbackTitle");
    const shareUnavailable =
        userId === null || (state.status === "ready" && (state.locked || !sessionConfirmed))
            ? t("studiesPage.detail.signInToShareHint")
            : (state.status === "ready" && state.ownerId !== userId) ||
                saveStatus.reason === "deleted_remotely"
              ? t("studiesPage.detail.saveToShareHint")
              : null;
    const showsWorkspace =
        (state.status === "ready" || state.status === "public") && state.studyId === studyId;
    // 見出しを省くスマートフォンでも、ログインは見出しの「ログイン」と同じく、書き込みを済ませてから
    // このノートへ戻る形で進む。
    const studyMenu = <NavDrawer login={{ href: loginHref(studyId), onNavigate: goToLogin }} />;

    return (
        <div className="flex flex-col min-[1024px]:h-dvh [@media(min-width:768px)_and_(max-width:1023px)_and_(max-height:640px)]:h-dvh">
            <PageHeader
                items={[
                    { label: t("seo.siteName"), to: "/" },
                    { label: t("seo.feature.studies.label"), to: "/studies" },
                    {
                        label: title,
                        action:
                            state.status === "ready" && state.studyId === studyId && !state.locked
                                ? {
                                      onClick: () => setIsTitleDialogOpen(true),
                                      hint: t("studiesPage.detail.renameButton"),
                                  }
                                : undefined,
                    },
                ]}
                // 見出しの「ログイン」も、保存状態の案内と同じく、ログイン後にこのノートへ戻る。
                right={<HeaderNav login={{ href: loginHref(studyId), onNavigate: goToLogin }} />}
                // ノートを開いたスマートフォンでは、盤と候補手に高さを回すため見出しを省き、アプリの
                // メニューを表示の切り替えの行に置く（ログインはそのメニューから）。研究ノートの画面が
                // スマートフォンの配置に切り替わるのと同じ判定で省く。
                hidden={isMobile && showsWorkspace}
            />
            {state.status === "loading" && (
                <PageContainer width="narrow">
                    <LoadingIndicator message={t("studiesPage.detail.loadingMessage")} />
                </PageContainer>
            )}
            {state.status === "not_found" && (
                <StudyStateCard title={t("studiesPage.detail.missingHeading")}>
                    <p className="text-sm text-wafuu-sumi-light">
                        {t("studiesPage.detail.missingDescription")}
                    </p>
                    {userId === null && (
                        <p className="text-sm text-wafuu-sumi-light">
                            {tRich("studiesPage.detail.openAccountNote", {
                                loginLink: (chunks) => (
                                    <a
                                        key="loginLink"
                                        href={loginHref(studyId)}
                                        className="text-wafuu-ai underline underline-offset-2 hover:text-wafuu-ai-light"
                                    >
                                        {chunks}
                                    </a>
                                ),
                            })}
                        </p>
                    )}
                </StudyStateCard>
            )}
            {state.status === "unavailable" && (
                <StudyStateCard title={t("studiesPage.detail.loadErrorHeading")}>
                    <p className="text-sm text-wafuu-sumi-light">
                        {t("studiesPage.detail.loadErrorDescription")}
                    </p>
                    <p className="text-xs text-wafuu-sumi-light">{state.message}</p>
                    <button
                        type="button"
                        onClick={handleReload}
                        className="self-start rounded-md border border-input px-4 py-2 text-sm font-medium text-wafuu-sumi transition-colors hover:bg-muted/50"
                    >
                        {t("common.reloadAgainButton")}
                    </button>
                </StudyStateCard>
            )}
            {state.status === "removed" && (
                <StudyStateCard title={t("studiesPage.detail.deletedHeading")}>
                    <p className="text-sm text-wafuu-sumi-light">
                        {t("studiesPage.detail.deletedDescription")}
                    </p>
                </StudyStateCard>
            )}
            {state.status === "public" && state.studyId === studyId && (
                <div className="flex min-h-0 flex-1 flex-col">
                    <StudyWorkspace
                        key={JSON.stringify([studyId, linkedNodeId])}
                        doc={state.doc}
                        initialView={
                            linkedNodeId !== null &&
                            Object.hasOwn(state.doc.tree.nodes, linkedNodeId)
                                ? { currentNodeId: linkedNodeId }
                                : null
                        }
                        readOnly
                        mobileLeading={studyMenu}
                        fillDesktopHeight="wide-or-short-tablet"
                        newNote={newNote}
                        onApplyOps={() => Promise.resolve(false)}
                        saveStatus={saveStatus}
                        originLink={renderOriginLink(state.doc.origin)}
                        engineOptions={[]}
                        defaultNnuePresetKey={import.meta.env.VITE_DEFAULT_NNUE_PRESET}
                        manifestUrl={import.meta.env.VITE_NNUE_MANIFEST_URL as string}
                        engine={builtinEngine}
                    />
                </div>
            )}
            {state.status === "ready" && state.studyId === studyId && (
                // 画面の中央寄せは、ここ（親）で行う。
                <div className="flex min-h-0 flex-1 flex-col">
                    <StudyWorkspace
                        key={studyId}
                        doc={state.doc}
                        onConvertLayers={(selectedAi) => sync.convertLayers(studyId, selectedAi)}
                        fillDesktopHeight="wide-or-short-tablet"
                        onApplyOps={(ops, options) => applyOpsTo(studyId, ops, options)}
                        onFlush={() => void sync.flush(studyId).catch(() => undefined)}
                        saveStatus={saveStatus}
                        onRetrySave={() => void sync.retry(studyId).catch(() => undefined)}
                        onLogin={handleLogin}
                        onOpenNnueLibrary={() => setIsNnueLibraryOpen(true)}
                        onDiscard={handleDiscard}
                        shareDialog={{
                            open: sharing?.studyId === studyId,
                            onOpen: (nodeId, copyKif) => setSharing({ studyId, nodeId, copyKif }),
                        }}
                        newNote={newNote}
                        originLink={renderOriginLink(state.doc.origin)}
                        onPlayFromPosition={playFromPosition}
                        bookStore={sync.bookStore}
                        onSaveKifuFile={downloadTextFile}
                        mobileLeading={studyMenu}
                        titleDialog={{
                            open: isTitleDialogOpen,
                            onOpenChange: setIsTitleDialogOpen,
                        }}
                        locked={state.locked}
                        commentBaseConfirmed={state.fresh}
                        initialCommentDrafts={state.drafts}
                        onCommentDraftChange={(nodeId, change) =>
                            applyStudyCommentDraftChange(studyId, state.ownerId, nodeId, change, {
                                restoredText:
                                    restoredDraftsRef.current.get(studyId)?.get(nodeId) ?? null,
                            })
                        }
                        initialView={state.view}
                        linkedNodeId={linkedNodeId}
                        waitForLinkedNode={!state.fresh}
                        onViewChange={(view) => {
                            void sync.setViewState(studyId, { ...view }).catch(() => undefined);
                        }}
                        notice={notice}
                        engineOptions={engineOptions}
                        manifestUrl={import.meta.env.VITE_NNUE_MANIFEST_URL as string}
                        defaultNnuePresetKey={import.meta.env.VITE_DEFAULT_NNUE_PRESET}
                        engine={builtinEngine}
                    />
                </div>
            )}
            {state.status === "ready" &&
                state.studyId === studyId &&
                sharing?.studyId === studyId && (
                    <StudyShareDialog
                        key={JSON.stringify([studyId, userId])}
                        studyId={studyId}
                        nodeId={sharing.nodeId === state.doc.tree.rootId ? null : sharing.nodeId}
                        api={studyApi}
                        unavailableReason={shareUnavailable}
                        guestActions={
                            userId === null &&
                            state.ownerId === null &&
                            sessionState === "known" &&
                            sessionConfirmed &&
                            !state.locked
                                ? { login: goToLogin, copyKif: sharing.copyKif }
                                : undefined
                        }
                        onClose={() => setSharing(null)}
                    />
                )}
            {/* 解析中でも中断しないよう、画面を離れずに開く */}
            <NnueLibraryDialog
                open={isNnueLibraryOpen}
                onOpenChange={setIsNnueLibraryOpen}
                manifestUrl={import.meta.env.VITE_NNUE_MANIFEST_URL as string}
                fallbackIconUrl={`${import.meta.env.BASE_URL}ramu.jpeg`}
                account={nnueAccount}
            />
        </div>
    );
}
