import {
    applyStudyOps,
    type StudyLayerSpec,
    type StudyOp,
    studyChildNodeId,
    studyLayerId,
} from "@shogi/app-core";
import {
    createMemoryStudyStore,
    createStudySync,
    type StoredStudy,
    type StudyApi,
    type StudySync,
    type StudySyncEvent,
} from "@shogi/study-client";
import type { StudyWorkspaceProps } from "@shogi/ui";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactElement, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    AUTH_LOADING,
    AUTH_SIGNED_OUT,
    authSignedIn,
    createOfflineApi,
    createTestDoc,
    createTestSync,
    type TestAuthState,
} from "./studies-test-support";

const STUDY_ID = "11111111-1111-4111-8111-111111111111";
const DRAFTS_KEY = "ramu-study-comment-drafts";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";
const getPublic = vi.fn();
const navigate = vi.fn(async (_to: { to: string; replace?: boolean }) => {});
const flushHistory = vi.fn();
const historyLocation = { state: {} as Record<string, unknown> };
let currentSync: StudySync;
let currentStudyId = STUDY_ID;
let linkedNode: string | undefined;
let auth: TestAuthState = AUTH_SIGNED_OUT;
let workspaceProps: StudyWorkspaceProps | null = null;

vi.mock("@tanstack/react-router", () => ({
    getRouteApi: () => ({
        useParams: () => ({ studyId: currentStudyId }),
        useSearch: () => ({ node: linkedNode }),
    }),
    Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
    useNavigate: () => navigate,
    useRouter: () => ({ history: { flush: flushHistory, location: historyLocation } }),
}));
const refreshSession = vi.fn(async () => {});
let headerLogin: { href: string; onNavigate: () => void } | undefined;
let headerHidden: boolean | undefined;
let mobile = false;

const dispatchAuthSessionSyncEvent = vi.fn();
vi.mock("../../hooks/useAuthSession", () => ({
    useAuthSession: () => ({ sessionError: null, ...auth, refreshSession }),
    dispatchAuthSessionSyncEvent: () => dispatchAuthSessionSyncEvent(),
}));
vi.mock("../../components/HeaderNav", () => ({
    HeaderNav: (props: { login?: { href: string; onNavigate: () => void } }) => {
        headerLogin = props.login;
        return null;
    },
}));
vi.mock("../../components/PageHeader", () => ({
    PageHeader: ({ right, hidden }: { right?: ReactNode; hidden?: boolean }) => {
        headerHidden = hidden;
        return <>{right}</>;
    },
}));
vi.mock("../../platform/wasm-engine-client", () => ({
    createWebEngineOptions: () => [
        {
            id: "wasm",
            label: "内蔵",
            createClient: vi.fn(),
            kind: "internal",
            supportsMate: true,
            maxThreads: 4,
            deepReadHashMb: 256,
        },
    ],
}));
// `lib/studySync`（セッションの伝達・引き継ぎ）は本物を使い、その下の同期エンジンだけを差し替える。
vi.mock("@shogi/study-client", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@shogi/study-client")>()),
    createStudyApiClient: () => ({ getPublic }),
    createBrowserStudySync: () => ({ sync: currentSync, store: null, dispose: () => {} }),
}));
// 画面そのものは `@shogi/ui` 側でテストしている。ここではページが渡すものを確かめる。
vi.mock("@shogi/ui", async (importOriginal) => ({
    ...(await (async () => {
        const {
            applyOptimisticStudyOps,
            createStudyWriteProgress,
            findStudyEntryNodeId,
            normalizeStoredStudyOpenView,
            reconcileSavedStudyDocument,
            resolveStudyOpenView,
            submitStudyWrite,
        } = await importOriginal<typeof import("@shogi/ui")>();
        return {
            applyOptimisticStudyOps,
            createStudyWriteProgress,
            findStudyEntryNodeId,
            normalizeStoredStudyOpenView,
            reconcileSavedStudyDocument,
            resolveStudyOpenView,
            submitStudyWrite,
        };
    })()),
    StudyWorkspace: (props: StudyWorkspaceProps) => {
        workspaceProps = props;
        return (
            <div data-testid="workspace">
                {props.doc.title}/{props.saveStatus.state}/{props.saveStatus.reason}
            </div>
        );
    },
    NnueLibraryDialog: () => null,
    downloadTextFile: () => {},
    downloadBlobFile: () => {},
    useIsMobile: () => mobile,
}));
vi.mock("../../hooks/useAccountNnue", () => ({ useAccountNnue: () => undefined }));

const analysisSpec: StudyLayerSpec = {
    version: 1,
    engine: { kind: "wasm", name: "rshogi", version: "0.8.1" },
    evaluation: { nnueSha256: null, fvScale: null, progressSha256: null, layerStacks: null },
    limits: { timeMs: 1000, depth: 15, nodes: null },
    multiPv: 1,
    rules: { variant: "standard" },
};
const analysisOps = (nodeId: string): StudyOp[] => [
    { type: "ensureLayer", spec: analysisSpec, display: { label: "RAMU・1 秒" } },
    {
        type: "putAnalysis",
        layerId: studyLayerId(analysisSpec),
        nodeId,
        result: {
            runId: "9d6783f2-d773-4572-ae4e-bd463bf8f816",
            completion: "completed",
            depth: 15,
            nodes: 1000,
            timeMs: 1000,
            execution: { threads: 1, hashMb: null, parallelWorkers: 1 },
            candidates: [
                { rank: 1, score: { kind: "cp", value: 30 }, depth: 15, seldepth: null, pv: [] },
            ],
        },
    },
];

/** コメント欄が知らせる「下書きを置く」（コメントが空のときに書き始めた入力）。 */
const setDraft = (text: string) => ({ type: "set" as const, text, base: "" });
/** コメント欄が知らせる「保存できたので消す」。 */
const clearDraft = (savedText: string | null) => ({ type: "clear" as const, savedText });

const { resetStudySyncForTest } = await import("../../lib/studySync");
const { default: StudyPage } = await import("./StudyPage");

const workspaceText = (): string => screen.getByTestId("workspace").textContent ?? "";

const mockSharedStudy = (doc = createTestDoc(STUDY_ID, "公開したノート")) => {
    getPublic.mockResolvedValue({
        ok: true,
        status: 200,
        data: {
            study: {
                ...doc,
                visibility: "unlisted",
                revision: 1,
                createdAt: "",
                updatedAt: "",
            },
        },
    });
    return doc;
};

/** アカウント（user-1）のノートが保存層にあり、ログイン状態はまだ伝わっていない同期エンジンを用意する。 */
const prepareOwnedStudy = async (title: string): Promise<void> => {
    const store = createMemoryStudyStore();
    const seed = createTestSync(createOfflineApi(), store);
    seed.setSession({ userId: "user-1" });
    await seed.createStudy(createTestDoc(STUDY_ID, title));
    seed.dispose();
    currentSync = createTestSync(createOfflineApi(), store);
};

describe("StudyPage", () => {
    it("旧ノートは元の対局から終局を照合し、保存済みの文書は保つ", async () => {
        const gameId = "33333333-3333-4333-8333-333333333333";
        auth = authSignedIn("user-1");
        currentSync = createTestSync(createOfflineApi());
        currentSync.setSession({ userId: "user-1" });
        await currentSync.createStudy({
            ...createTestDoc(STUDY_ID, "履歴の対局"),
            origin: { kind: "game_record", ref: gameId },
            meta: { termination: "投了" },
        });
        const fetchGame = vi.fn(async () =>
            Response.json({
                game: {
                    id: gameId,
                    source: "online_room",
                    initialSfen: "startpos",
                    moves: [],
                    result: { winner: "w", reason: "resign" },
                },
            }),
        );
        vi.stubGlobal("fetch", fetchGame);
        render(<StudyPage />);
        await screen.findByTestId("workspace");
        expect(workspaceProps?.doc.meta.kifEndingNodeId).toBe(workspaceProps?.doc.tree.rootId);
        expect(workspaceProps?.doc.meta.kifEndingText).toContain("投了");
        expect(fetchGame).toHaveBeenCalledTimes(1);
        expect((await currentSync.load(STUDY_ID))?.doc.meta.kifEndingNodeId).toBeUndefined();
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    beforeEach(() => {
        navigate.mockClear();
        historyLocation.state = {};
        getPublic.mockReset().mockResolvedValue({ ok: false, status: 404, error: {} });
        refreshSession.mockClear();
        dispatchAuthSessionSyncEvent.mockClear();
        headerLogin = undefined;
        headerHidden = undefined;
        mobile = false;
        workspaceProps = null;
        currentStudyId = STUDY_ID;
        linkedNode = undefined;
        auth = AUTH_SIGNED_OUT;
        localStorage.clear();
        resetStudySyncForTest();
        currentSync = createTestSync();
    });

    it("ブラウザ内のノートを開き、未ログインなら「ブラウザ内・匿名」として渡す", async () => {
        await currentSync.createStudy(createTestDoc(STUDY_ID, "開くノート"));
        render(<StudyPage />);

        expect((await screen.findByTestId("workspace")).textContent).toBe(
            "開くノート/local/anonymous",
        );
        expect(getPublic).not.toHaveBeenCalled();
        expect(workspaceProps?.onConvertLayers).toBeTypeOf("function");
        expect(workspaceProps?.engine).toMatchObject({ kind: "wasm", name: "rshogi" });
    });

    it.each([AUTH_SIGNED_OUT, authSignedIn("other-user")])(
        "公開ノートを閲覧専用で開き、保存に流さない",
        async (session) => {
            auth = session;
            currentSync = createTestSync(
                createOfflineApi({ get: async () => ({ ok: false, status: 404, error: {} }) }),
            );
            const doc = mockSharedStudy();
            const applyOps = vi.spyOn(currentSync, "applyOps");
            const flush = vi.spyOn(currentSync, "flush");
            const view = render(<StudyPage />);

            expect((await screen.findByTestId("workspace")).textContent).toContain(doc.title);
            expect(getPublic).toHaveBeenCalledWith(STUDY_ID);
            expect(workspaceProps?.doc).toEqual(doc);
            expect(workspaceProps?.readOnly).toBe(true);
            expect(workspaceProps?.onConvertLayers).toBeUndefined();
            expect(workspaceProps?.onViewChange).toBeUndefined();
            expect(workspaceProps?.shareDialog).toBeUndefined();
            // 閲覧のみのノートからも、新しいノートを作れる。
            expect(workspaceProps?.newNote).toBeDefined();
            expect(await workspaceProps?.onApplyOps([{ type: "setTitle", value: "変更" }])).toBe(
                false,
            );
            expect(applyOps).not.toHaveBeenCalled();
            expect(await currentSync.load(STUDY_ID)).toBeNull();
            view.unmount();
            expect(flush).not.toHaveBeenCalled();
        },
    );

    it.each([
        {
            kind: "公開ノート",
            shared: true,
            back: (id: string) => ({
                search: { node: `n-${id}` },
                state: { studyMobileTab: "moves" },
            }),
        },
        {
            kind: "自分のノート",
            shared: false,
            back: (nodeId: string) => ({
                search: {},
                state: {
                    studyMobileTab: "moves",
                    studyViewerEntry: { studyId: STUDY_ID, nodeId },
                },
            }),
        },
    ])(
        "$kind から定跡へは、いまの履歴に見ている局面と欄を書いてから移る",
        async ({ shared, back }) => {
            const doc = shared ? mockSharedStudy() : createTestDoc(STUDY_ID, "自分のノート");
            if (!shared) await currentSync.createStudy(doc);
            render(<StudyPage />);
            await screen.findByTestId("workspace");
            const nodeId = studyChildNodeId(doc.tree.rootId, "7g7f");
            const bookHandoff = { sfen: "startpos", moves: ["7g7f"], ply: 1, names: null };
            navigate.mockClear();
            flushHistory.mockClear();
            historyLocation.state = { __TSR_index: 3 };
            workspaceProps?.onOpenInBook?.(bookHandoff, nodeId, "moves");

            expect(navigate.mock.calls).toEqual([
                [
                    {
                        to: "/studies/$studyId",
                        params: { studyId: STUDY_ID },
                        replace: true,
                        ...back(nodeId),
                    },
                ],
                [
                    {
                        to: "/book",
                        state: { bookHandoff, bookOrigin: { screen: "study", index: 3 } },
                    },
                ],
            ]);
            const [written, moved] = navigate.mock.invocationCallOrder;
            const [flushed] = flushHistory.mock.invocationCallOrder;
            expect(written < flushed && flushed < moved).toBe(true);

            // 定跡の画面を読み込んでいる間に、もう一度押した。
            historyLocation.state = { bookHandoff };
            workspaceProps?.onOpenInBook?.(bookHandoff, nodeId, "moves");
            expect(navigate).toHaveBeenCalledTimes(2);
        },
    );

    it("定跡から戻ると、開いていた欄を出す", async () => {
        await currentSync.createStudy(createTestDoc(STUDY_ID, "自分のノート"));
        historyLocation.state = { studyMobileTab: "graph" };
        render(<StudyPage />);
        await screen.findByTestId("workspace");
        expect(workspaceProps?.initialMobileTab).toBe("graph");
    });

    it("履歴に局面でない値が残っても、その印だけを取り除き前に見ていた局面へ戻る", async () => {
        const doc = createTestDoc(STUDY_ID, "保存したノート");
        const saved = doc.tree.nodes[doc.tree.rootId].children[0];
        await currentSync.createStudy(doc);
        await currentSync.setViewState(STUDY_ID, { currentNodeId: saved });
        window.history.replaceState(
            { studyViewerEntry: { studyId: STUDY_ID, nodeId: "toString" } },
            "",
        );

        render(<StudyPage />);
        await screen.findByTestId("workspace");
        expect(workspaceProps?.initialView).toEqual({ currentNodeId: saved });
        expect(window.history.state.studyViewerEntry).toBeUndefined();
    });

    it("共有リンクの局面を開き、ノートに無い局面なら開始局面に戻る", async () => {
        const doc = createTestDoc(STUDY_ID, "公開したノート");
        const first = studyChildNodeId(doc.tree.rootId, "7g7f");
        const variation = studyChildNodeId(first, "8c8d");
        const main = studyChildNodeId(first, "3c3d");
        mockSharedStudy(
            applyStudyOps(doc, [{ type: "addMoves", parentId: first, moves: ["8c8d"] }]),
        );
        linkedNode = `n-${variation}`;
        const view = render(<StudyPage />);

        await screen.findByTestId("workspace");
        expect(workspaceProps?.initialView).toEqual({ currentNodeId: variation });
        expect(workspaceProps?.readOnly).toBe(true);

        linkedNode = `n-${main}`;
        view.rerender(<StudyPage />);
        expect(workspaceProps?.initialView).toEqual({ currentNodeId: main });

        linkedNode = `n-${"0".repeat(32)}`;
        view.rerender(<StudyPage />);
        expect(workspaceProps?.initialView).toBeNull();
    });

    it("共有されていないノートは局面付きリンクでも開かない", async () => {
        linkedNode = `n-${"0".repeat(32)}`;
        render(<StudyPage />);
        await waitFor(() => expect(getPublic).toHaveBeenCalledWith(STUDY_ID));
        await screen.findByText("研究ノートが見つかりません");
        expect(screen.queryByTestId("workspace")).toBeNull();
    });

    it.each([true, false])(
        "手元にない共有先の局面は同期を待ち、同期先にも無ければ指定を終える (%s)",
        async (existsInCloud) => {
            const old = createTestDoc(STUDY_ID, "端末にあるノート");
            const first = studyChildNodeId(old.tree.rootId, "7g7f");
            const nodeId = studyChildNodeId(first, "8c8d");
            const newDoc = existsInCloud
                ? applyStudyOps(old, [{ type: "addMoves", parentId: first, moves: ["8c8d"] }])
                : old;
            const wire = (doc: typeof old, revision: number) => ({
                ok: true as const,
                status: 200,
                data: {
                    study: {
                        ...doc,
                        revision,
                        visibility: "unlisted" as const,
                        createdAt: "",
                        updatedAt: "",
                    },
                },
            });
            const store = createMemoryStudyStore();
            const seed = createTestSync(createOfflineApi({ get: async () => wire(old, 1) }), store);
            seed.setSession({ userId: "user-1" });
            expect((await seed.open(STUDY_ID)).status).toBe("ok");
            seed.dispose();

            let finishPull: (result: ReturnType<typeof wire>) => void = () => {};
            const waitForPull = new Promise<ReturnType<typeof wire>>((resolve) => {
                finishPull = resolve;
            });
            currentSync = createTestSync(createOfflineApi({ get: () => waitForPull }), store);
            auth = authSignedIn("user-1");
            linkedNode = `n-${nodeId}`;
            render(<StudyPage />);

            await screen.findByTestId("workspace");
            expect(workspaceProps?.linkedNodeId).toBe(nodeId);
            expect(workspaceProps?.waitForLinkedNode).toBe(true);
            expect(workspaceProps?.doc.tree.nodes[nodeId]).toBeUndefined();
            await act(async () => finishPull(wire(newDoc, 2)));
            await waitFor(() => expect(currentSync.getPullState(STUDY_ID)).toBe("done"));
            if (existsInCloud) {
                await waitFor(() => expect(workspaceProps?.doc.tree.nodes[nodeId]).toBeDefined());
            } else {
                expect(workspaceProps?.doc.tree.nodes[nodeId]).toBeUndefined();
            }
            await waitFor(() => expect(workspaceProps?.waitForLinkedNode).toBe(false));
        },
    );

    it("公開 API の status 503 は読み込みに失敗したと表示する", async () => {
        const status = 503;
        getPublic.mockResolvedValueOnce({ ok: false, status, error: {} });
        render(<StudyPage />);

        expect(
            await screen.findByRole("heading", { name: "研究ノートを読み込めませんでした" }),
        ).toBeTruthy();
        expect(screen.getByText(`HTTP ${status}`)).toBeTruthy();
        expect(screen.queryByRole("heading", { name: "研究ノートが見つかりません" })).toBeNull();
        mockSharedStudy();
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(await screen.findByTestId("workspace")).toBeTruthy();
    });

    it("持ち主の GET が status 503 なら公開 API に進まず、再試行で編集画面を開ける", async () => {
        const status = 503;
        auth = authSignedIn("user-1");
        const doc = mockSharedStudy();
        const get = vi
            .fn<StudyApi["get"]>()
            .mockResolvedValueOnce({ ok: false, status, error: {} })
            .mockResolvedValue({
                ok: true,
                status: 200,
                data: {
                    study: {
                        ...doc,
                        revision: 1,
                        createdAt: "",
                        updatedAt: "",
                        visibility: "unlisted",
                    },
                },
            });
        currentSync = createTestSync(createOfflineApi({ get }));
        render(<StudyPage />);

        expect(
            await screen.findByRole("heading", { name: "研究ノートを読み込めませんでした" }),
        ).toBeTruthy();
        expect(screen.getByText(`HTTP ${status}`)).toBeTruthy();
        expect(screen.queryByTestId("workspace")).toBeNull();
        expect(get).toHaveBeenCalledExactlyOnceWith(STUDY_ID);
        expect(getPublic).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        await screen.findByTestId("workspace");
        expect(workspaceProps?.doc).toEqual(doc);
        expect(workspaceProps?.readOnly).not.toBe(true);
        expect(workspaceProps?.shareDialog).toBeDefined();
        expect(workspaceProps?.newNote).toBeDefined();
        expect(getPublic).not.toHaveBeenCalled();
    });

    it("ノートを開く処理で例外が出たら公開 API に進まず、再試行を案内する", async () => {
        auth = authSignedIn("user-1");
        mockSharedStudy();
        vi.spyOn(currentSync, "open").mockRejectedValueOnce(new Error("read failed"));
        render(<StudyPage />);

        await screen.findByRole("button", { name: "もう一度読み込む" });
        expect(screen.getByText("read failed")).toBeTruthy();
        expect(screen.queryByTestId("workspace")).toBeNull();
        expect(getPublic).not.toHaveBeenCalled();
    });

    it("壊れた公開 API の応答は読み込み失敗にする", async () => {
        getPublic.mockResolvedValue({ ok: true, status: 200, data: {} });
        render(<StudyPage />);

        await screen.findByRole("heading", { name: "研究ノートを読み込めませんでした" });
        expect(screen.queryByTestId("workspace")).toBeNull();
        expect(getPublic).toHaveBeenCalledExactlyOnceWith(STUDY_ID);
    });

    describe("ログイン状態が分かる前", () => {
        it("匿名のノート（未ログイン中に作ったノート）は、確認を待たずに開く", async () => {
            await currentSync.createStudy(createTestDoc(STUDY_ID, "匿名のノート"));
            auth = AUTH_LOADING;
            render(<StudyPage />);

            expect((await screen.findByTestId("workspace")).textContent).toContain("匿名のノート");
            expect(currentSync.getSessionStatus()).toBe("unknown");
        });

        it("アカウントのノートは表示せず、「見つかりません」とも出さずに待ち、確定してから開く", async () => {
            await prepareOwnedStudy("アカウントのノート");
            auth = AUTH_LOADING;
            const load = vi.spyOn(currentSync, "load");
            const view = render(<StudyPage />);
            await act(async () => {
                await waitFor(() => expect(load).toHaveBeenCalledWith(STUDY_ID));
                await load.mock.results.at(-1)?.value;
            });
            expect(screen.getByText("研究ノートを読み込み中...")).toBeTruthy();
            expect(screen.queryByTestId("workspace")).toBeNull();
            expect(screen.queryByText("研究ノートが見つかりません")).toBeNull();

            auth = authSignedIn("user-1");
            view.rerender(<StudyPage />);

            expect((await screen.findByTestId("workspace")).textContent).toContain(
                "アカウントのノート",
            );
        });

        it("確認の結果が別のアカウント・未ログインなら、アカウントのノートは開かない", async () => {
            await prepareOwnedStudy("アカウントのノート");
            auth = AUTH_LOADING;
            const view = render(<StudyPage />);
            auth = AUTH_SIGNED_OUT;
            view.rerender(<StudyPage />);

            expect(
                await screen.findByRole("heading", { name: "研究ノートが見つかりません" }),
            ).toBeTruthy();
            expect(screen.queryByTestId("workspace")).toBeNull();
        });
    });

    describe("開いている間にログインが切れたとき", () => {
        it("「見つかりません」にせず、画面を残して編集を止め、書きかけのコメントを持ち主つきで残す", async () => {
            await prepareOwnedStudy("アカウントのノート");
            auth = authSignedIn("user-1");
            const view = render(<StudyPage />);
            await screen.findByTestId("workspace");
            expect(workspaceProps?.locked).toBe(false);
            const nodeId = workspaceProps?.doc.tree.rootId ?? "";

            // コメントを書いている途中（自動保存の前）にログインが切れる。
            workspaceProps?.onCommentDraftChange?.(nodeId, setDraft("書きかけのコメント"));
            auth = AUTH_SIGNED_OUT;
            view.rerender(<StudyPage />);

            await waitFor(() => expect(workspaceProps?.locked).toBe(true));
            expect(screen.getByTestId("workspace")).toBeTruthy();
            expect(screen.queryByText("研究ノートが見つかりません")).toBeNull();
            // 編集できない間の操作は保存を試みず、エラーの通知も出さない。
            expect(
                await workspaceProps?.onApplyOps([
                    { type: "setComment", nodeId, value: "書きかけのコメント" },
                ]),
            ).toBe(false);
            expect(workspaceProps?.notice ?? null).toBeNull();
            // 下書きは、ノートの持ち主と一緒に残っている。
            expect(JSON.parse(localStorage.getItem(DRAFTS_KEY) ?? "{}")[STUDY_ID]).toMatchObject({
                ownerId: "user-1",
                nodes: [{ nodeId, text: "書きかけのコメント", base: "" }],
            });

            // 同じアカウントでログインし直すと、そのまま編集できるようになる。
            auth = authSignedIn("user-1");
            view.rerender(<StudyPage />);
            await waitFor(() => expect(workspaceProps?.locked).toBe(false));
            expect(
                await workspaceProps?.onApplyOps([
                    { type: "setComment", nodeId, value: "書きかけのコメント" },
                ]),
            ).toBe(true);
            // 保存できたら、下書きは消える。
            // 別の内容の保存の完了（古いコメント欄からの通知）では、消さない。
            workspaceProps?.onCommentDraftChange?.(nodeId, clearDraft("別の内容"));
            expect(JSON.parse(localStorage.getItem(DRAFTS_KEY) ?? "{}")[STUDY_ID]).toBeDefined();
            workspaceProps?.onCommentDraftChange?.(nodeId, clearDraft("書きかけのコメント"));
            expect(JSON.parse(localStorage.getItem(DRAFTS_KEY) ?? "{}")[STUDY_ID]).toBeUndefined();
        });

        /** アカウントのノートを開いたあと、ログインが切れて編集が止まった状態にする。 */
        const openThenLock = async () => {
            await prepareOwnedStudy("アカウントのノート");
            auth = authSignedIn("user-1");
            const view = render(<StudyPage />);
            await screen.findByTestId("workspace");
            auth = AUTH_SIGNED_OUT;
            view.rerender(<StudyPage />);
            await waitFor(() => expect(workspaceProps?.locked).toBe(true));
            dispatchAuthSessionSyncEvent.mockClear();
            return view;
        };
        const stubSession = (authenticated: boolean) => {
            const assign = vi.fn();
            vi.stubGlobal("location", { ...window.location, assign });
            const fetchMock = vi.fn(async () => ({
                ok: true,
                json: async () => ({
                    authenticated,
                    user: authenticated ? { id: "user-1" } : null,
                }),
            }));
            vi.stubGlobal("fetch", fetchMock);
            return { assign, fetchMock };
        };

        it("セッション切れ（401）のあと、ログイン状態の取り直しに失敗しても、古いユーザーで送信を再開しない", async () => {
            const store = createMemoryStudyStore();
            const seed = createTestSync(createOfflineApi(), store);
            seed.setSession({ userId: "user-1" });
            await seed.createStudy(createTestDoc(STUDY_ID, "アカウントのノート"));
            seed.dispose();
            const unauthorized = async () => ({ ok: false as const, status: 401, error: {} });
            const api = createOfflineApi({ create: vi.fn(unauthorized) });
            currentSync = createTestSync(api, store);
            auth = authSignedIn("user-1");
            const view = render(<StudyPage />);
            await screen.findByTestId("workspace");
            // サーバーが 401 を返した。同期エンジンは送信を止め、画面はログイン状態を取り直す。
            await waitFor(() => expect(dispatchAuthSessionSyncEvent).toHaveBeenCalledTimes(1));
            expect(currentSync.getStatus(STUDY_ID).reason).toBe("signed_out");

            // 取り直しが通信エラーで失敗した（前の値が残り、エラーが立つ）。
            auth = { ...authSignedIn("user-1"), isLoadingSession: true };
            view.rerender(<StudyPage />);
            auth = { ...authSignedIn("user-1"), sessionError: "Failed to fetch" };
            const load = vi.spyOn(currentSync, "load");
            await act(async () => view.rerender(<StudyPage />));
            expect(load).toHaveBeenCalledWith(STUDY_ID);
            expect(load.mock.settledResults.at(-1)?.type).toBe("fulfilled");
            expect(currentSync.getStatus(STUDY_ID).reason).toBe("signed_out");
            expect(api.create).toHaveBeenCalledTimes(1);

            // 取り直せて、同じユーザーでログイン済みと分かれば、送信を再開する。
            auth = { ...authSignedIn("user-1"), isLoadingSession: true };
            view.rerender(<StudyPage />);
            auth = authSignedIn("user-1");
            view.rerender(<StudyPage />);
            await waitFor(() =>
                expect(currentSync.getStatus(STUDY_ID).reason).not.toBe("signed_out"),
            );
        });

        /** アカウントのノートを開き、サーバーが 1 度だけ 401 を返した（同期エンジンが送信を止めた）状態にする。 */
        const openThenUnauthorized = async () => {
            const store = createMemoryStudyStore();
            const seed = createTestSync(createOfflineApi(), store);
            seed.setSession({ userId: "user-1" });
            await seed.createStudy(createTestDoc(STUDY_ID, "アカウントのノート"));
            seed.dispose();
            const create = vi.fn(createOfflineApi().create).mockImplementationOnce(async () => ({
                ok: false as const,
                status: 401,
                error: {},
            }));
            currentSync = createTestSync(createOfflineApi({ create }), store);
            auth = authSignedIn("user-1");
            const view = render(<StudyPage />);
            await screen.findByTestId("workspace");
            await waitFor(() => expect(dispatchAuthSessionSyncEvent).toHaveBeenCalledTimes(1));
            return view;
        };

        it("セッション切れ（401）のあと、ログイン状態の取り直しに失敗している間は、編集を止めたままにする", async () => {
            const view = await openThenUnauthorized();
            const nodeId = workspaceProps?.doc.tree.rootId ?? "";
            const edit: StudyOp[] = [{ type: "setComment", nodeId, value: "送れない編集" }];

            // 401 を受けたら、取り直しの結果を待たずに編集を止める（画面は残す）。
            await waitFor(() => expect(workspaceProps?.locked).toBe(true));
            workspaceProps?.onCommentDraftChange?.(nodeId, setDraft("送れない編集"));

            // 取り直しが通信エラーで失敗した（認証の状態には前のユーザーが残る）。
            auth = { ...authSignedIn("user-1"), isLoadingSession: true };
            view.rerender(<StudyPage />);
            const subscribed = vi.spyOn(currentSync, "subscribeEvents");
            auth = { ...authSignedIn("user-1"), sessionError: "Failed to fetch" };
            const load = vi.spyOn(currentSync, "load");
            await act(async () => view.rerender(<StudyPage />));
            expect(load).toHaveBeenCalledWith(STUDY_ID);
            expect(load.mock.settledResults.at(-1)?.type).toBe("fulfilled");
            expect(screen.getByTestId("workspace")).toBeTruthy();
            expect(workspaceProps?.locked).toBe(true);
            // ノートは読めるが、編集は保存層に書かない（送れない編集を積み上げない）。
            expect(await workspaceProps?.onApplyOps(edit)).toBe(false);
            expect(workspaceProps?.notice ?? null).toBeNull();
            expect((await currentSync.load(STUDY_ID))?.doc.tree.nodes[nodeId].comment ?? "").toBe(
                "",
            );
            const [notify] = subscribed.mock.lastCall ?? [];
            if (!notify) throw new Error("研究ノートの変更が購読されていません");
            load.mockClear();
            await act(async () =>
                notify({ type: "document", studyId: STUDY_ID, origin: "other-tab" }),
            );
            expect(load).toHaveBeenCalledWith(STUDY_ID);
            expect(load.mock.settledResults.at(-1)?.type).toBe("fulfilled");
            expect(workspaceProps?.locked).toBe(true);
            // 書きかけは、持ち主と一緒に残っている。
            expect(JSON.parse(localStorage.getItem(DRAFTS_KEY) ?? "{}")[STUDY_ID]).toMatchObject({
                ownerId: "user-1",
                nodes: [{ nodeId, text: "送れない編集" }],
            });

            // 取り直せて、同じユーザーでログイン済みと分かったら、その場で編集できるようになる。
            auth = { ...authSignedIn("user-1"), isLoadingSession: true };
            view.rerender(<StudyPage />);
            auth = authSignedIn("user-1");
            view.rerender(<StudyPage />);
            await waitFor(() => expect(workspaceProps?.locked).toBe(false));
            expect(await workspaceProps?.onApplyOps(edit)).toBe(true);
        });

        it("編集を止めている間に届いた解析結果は、送らずにブラウザ内へ保存する", async () => {
            await openThenUnauthorized();
            await waitFor(() => expect(workspaceProps?.locked).toBe(true));
            const nodeId = workspaceProps?.doc.tree.rootId ?? "";

            let saved: unknown;
            act(() => {
                saved = workspaceProps?.onApplyOps(analysisOps(nodeId));
            });

            expect(await saved).toBe(true);
            expect(
                (await currentSync.load(STUDY_ID))?.doc.layers[0]?.results[nodeId],
            ).toBeDefined();
            expect(currentSync.isUnauthorized()).toBe(true);
            expect(currentSync.getStatus(STUDY_ID).pendingCount).toBeGreaterThan(0);
        });

        it("セッション切れ（401）のまま、取り直しに失敗した状態でノートを開いても、編集を止めて開く", async () => {
            const view = await openThenUnauthorized();
            view.unmount();
            workspaceProps = null;

            // 取り直しに失敗したまま（前のユーザーが残っている）、ノートを開き直す。
            auth = { ...authSignedIn("user-1"), sessionError: "Failed to fetch" };
            render(<StudyPage />);
            await screen.findByTestId("workspace");

            expect((workspaceProps as StudyWorkspaceProps | null)?.locked).toBe(true);
        });

        it("401 を受けていなければ、ログイン状態の取り直しに失敗しただけ（オフライン）では編集を止めない", async () => {
            await prepareOwnedStudy("アカウントのノート");
            auth = authSignedIn("user-1");
            const view = render(<StudyPage />);
            await screen.findByTestId("workspace");
            const nodeId = workspaceProps?.doc.tree.rootId ?? "";

            auth = { ...authSignedIn("user-1"), isLoadingSession: true };
            view.rerender(<StudyPage />);
            auth = { ...authSignedIn("user-1"), sessionError: "Failed to fetch" };
            const load = vi.spyOn(currentSync, "load");
            await act(async () => view.rerender(<StudyPage />));
            expect(load).toHaveBeenCalledWith(STUDY_ID);
            expect(load.mock.settledResults.at(-1)?.type).toBe("fulfilled");

            expect(workspaceProps?.locked).toBe(false);
            expect(
                await workspaceProps?.onApplyOps([
                    { type: "setComment", nodeId, value: "オフラインの編集" },
                ]),
            ).toBe(true);
        });

        it("別のタブでアカウントが切り替わったと分かったあと、取り直しに失敗しても、「見つかりません」にせず編集を止める", async () => {
            const store = createMemoryStudyStore();
            const seed = createTestSync(createOfflineApi(), store);
            seed.setSession({ userId: "user-1" });
            await seed.createStudy(createTestDoc(STUDY_ID, "アカウントのノート"));
            seed.dispose();
            // 作成の直前の確認で、サーバーから見たログイン状態が別のユーザーだった。
            currentSync = createStudySync({
                store,
                api: createOfflineApi(),
                verifySession: async () => ({ userId: "user-2" }),
            });
            auth = authSignedIn("user-1");
            const view = render(<StudyPage />);
            await screen.findByTestId("workspace");
            await waitFor(() => expect(dispatchAuthSessionSyncEvent).toHaveBeenCalled());
            await waitFor(() => expect(workspaceProps?.locked).toBe(true));

            // 取り直しが通信エラーで失敗した（認証の状態には前のユーザーが残る）。
            auth = { ...authSignedIn("user-1"), isLoadingSession: true };
            view.rerender(<StudyPage />);
            auth = { ...authSignedIn("user-1"), sessionError: "Failed to fetch" };
            const load = vi.spyOn(currentSync, "load");
            await act(async () => view.rerender(<StudyPage />));
            expect(load).toHaveBeenCalledWith(STUDY_ID);
            expect(load.mock.settledResults.at(-1)?.type).toBe("fulfilled");

            expect(screen.getByTestId("workspace")).toBeTruthy();
            expect(screen.queryByText("研究ノートが見つかりません")).toBeNull();
            expect(workspaceProps?.locked).toBe(true);
        });

        it("別のタブでログインし直してからこのタブに戻ると、セッションを取り直し、その場で編集できるようになる", async () => {
            const view = await openThenLock();

            // このタブに戻ってきた。
            window.dispatchEvent(new Event("focus"));
            expect(dispatchAuthSessionSyncEvent).toHaveBeenCalledTimes(1);

            // 取り直した結果、同じ持ち主でログイン済みだった。
            auth = authSignedIn("user-1");
            view.rerender(<StudyPage />);
            await waitFor(() => expect(workspaceProps?.locked).toBe(false));
            // 編集できるようになったら、タブに戻るたびの確認はやめる。
            dispatchAuthSessionSyncEvent.mockClear();
            window.dispatchEvent(new Event("focus"));
            expect(dispatchAuthSessionSyncEvent).not.toHaveBeenCalled();
        });

        it("ログイン済みなのに「ログインし直す」を押しても、ログインの画面へは送らず、セッションを取り直す", async () => {
            await openThenLock();
            const { assign, fetchMock } = stubSession(true);

            workspaceProps?.onLogin?.();

            await waitFor(() => expect(dispatchAuthSessionSyncEvent).toHaveBeenCalledTimes(1));
            expect(fetchMock).toHaveBeenCalledWith("/api/auth/session", expect.anything());
            expect(assign).not.toHaveBeenCalled();
        });

        it("ログインしていなければ、「ログインし直す」で（戻り先つきの）ログインへ進む", async () => {
            await openThenLock();
            const { assign } = stubSession(false);

            workspaceProps?.onLogin?.();

            await waitFor(() =>
                expect(assign).toHaveBeenCalledWith(`/auth?next=%2Fstudies%2F${STUDY_ID}`),
            );
            expect(dispatchAuthSessionSyncEvent).not.toHaveBeenCalled();
        });

        it("ログインし直して戻ってくると（ページを開き直しても）、下書きがその手のコメント欄に戻る", async () => {
            await prepareOwnedStudy("アカウントのノート");
            auth = authSignedIn("user-1");
            const first = render(<StudyPage />);
            await screen.findByTestId("workspace");
            const doc = workspaceProps?.doc;
            const nodeId = Object.keys(doc?.tree.nodes ?? {}).find((id) => id !== doc?.tree.rootId);
            expect(nodeId).toBeTruthy();
            workspaceProps?.onCommentDraftChange?.(nodeId ?? "", setDraft("戻ってくる下書き"));
            auth = AUTH_SIGNED_OUT;
            first.rerender(<StudyPage />);
            await waitFor(() => expect(workspaceProps?.locked).toBe(true));
            // ログインのためにページを離れる（OAuth でページが遷移する）。
            first.unmount();
            workspaceProps = null;

            auth = authSignedIn("user-1");
            render(<StudyPage />);
            await screen.findByTestId("workspace");

            const reopened = workspaceProps as StudyWorkspaceProps | null;
            // 書き始めたときのコメント（空）も一緒に戻す（変わっていたら、画面が利用者に選ばせる）。
            expect(reopened?.initialCommentDrafts).toEqual([
                { nodeId, text: "戻ってくる下書き", base: "" },
            ]);
            // 下書きのある手を開く。
            expect(reopened?.initialView?.currentNodeId).toBe(nodeId);
        });

        it("観戦で指定した局面を一度開き、別の手のコメント下書きを保持する", async () => {
            await prepareOwnedStudy("観戦中の棋譜");
            auth = authSignedIn("user-1");
            const first = render(<StudyPage />);
            await screen.findByTestId("workspace");
            const doc = workspaceProps?.doc;
            if (!doc) throw new Error("ノートがありません");
            const root = doc.tree.rootId;
            const child = doc.tree.nodes[root].children[0];
            workspaceProps?.onCommentDraftChange?.(child, setDraft("別の手の下書き"));
            first.unmount();
            window.history.replaceState(
                { studyViewerEntry: { studyId: STUDY_ID, nodeId: root } },
                "",
            );
            const viewer = render(<StudyPage />);
            await screen.findByTestId("workspace");
            expect(workspaceProps?.initialView).toEqual({
                currentNodeId: root,
                rememberOnOpen: true,
            });
            expect(workspaceProps?.initialCommentDrafts?.[0]?.nodeId).toBe(child);
            expect(window.history.state.studyViewerEntry).toBeUndefined();
            viewer.unmount();
            render(<StudyPage />);
            await screen.findByTestId("workspace");
            expect(workspaceProps?.initialView).toEqual({ currentNodeId: child });
        });

        it("別のアカウントでログインした場合は、ノートも下書きも出さない", async () => {
            await prepareOwnedStudy("アカウントのノート");
            auth = authSignedIn("user-1");
            const view = render(<StudyPage />);
            await screen.findByTestId("workspace");
            const nodeId = workspaceProps?.doc.tree.rootId ?? "";
            workspaceProps?.onCommentDraftChange?.(nodeId, setDraft("user-1 の下書き"));

            auth = authSignedIn("user-2");
            view.rerender(<StudyPage />);

            expect(
                await screen.findByRole("heading", { name: "研究ノートが見つかりません" }),
            ).toBeTruthy();
            expect(screen.queryByTestId("workspace")).toBeNull();
            // user-1 の下書きは消さずに残す（user-1 が戻ってきたときのため）。
            expect(JSON.parse(localStorage.getItem(DRAFTS_KEY) ?? "{}")[STUDY_ID]).toMatchObject({
                ownerId: "user-1",
            });
        });

        it("別の持ち主の下書きは、同じ ID のノートを開いても戻さない", async () => {
            // user-1 の下書きが残っているブラウザで、匿名のノート（持ち主なし）を同じ ID で開く。
            localStorage.setItem(
                DRAFTS_KEY,
                JSON.stringify({
                    [STUDY_ID]: { ownerId: "user-1", nodeId: "node", text: "他人の下書き", at: 1 },
                }),
            );
            await currentSync.createStudy(createTestDoc(STUDY_ID, "匿名のノート"));
            render(<StudyPage />);
            await screen.findByTestId("workspace");

            expect(workspaceProps?.initialCommentDrafts ?? []).toEqual([]);
        });
    });

    it("長すぎて保存できないコメントは、手ごとに下書きとして残り、開き直すとその手に戻る", async () => {
        await currentSync.createStudy(createTestDoc(STUDY_ID, "匿名のノート"));
        const first = render(<StudyPage />);
        await screen.findByTestId("workspace");
        const doc = workspaceProps?.doc;
        const [nodeA, nodeB] = Object.keys(doc?.tree.nodes ?? {}).filter(
            (id) => id !== doc?.tree.rootId,
        );
        const tooLong = "あ".repeat(2000);

        // 手 A に長すぎるコメントを書いたまま、手 B でコメントを書いて保存する。
        workspaceProps?.onCommentDraftChange?.(nodeA, setDraft(tooLong));
        workspaceProps?.onCommentDraftChange?.(nodeB, setDraft("保存できるコメント"));
        workspaceProps?.onCommentDraftChange?.(nodeB, clearDraft("保存できるコメント"));

        // 手 B を保存しても、手 A の下書きは消えない。
        expect(JSON.parse(localStorage.getItem(DRAFTS_KEY) ?? "{}")[STUDY_ID].nodes).toMatchObject([
            { nodeId: nodeA, text: tooLong, base: "" },
        ]);

        first.unmount();
        workspaceProps = null;
        render(<StudyPage />);
        await screen.findByTestId("workspace");
        const reopened = workspaceProps as StudyWorkspaceProps | null;
        expect(reopened?.initialCommentDrafts).toEqual([
            { nodeId: nodeA, text: tooLong, base: "" },
        ]);
        // 長すぎる下書きのために、開く局面は変えない（棋譜の印で知らせる）。
        expect(reopened?.initialView?.currentNodeId ?? null).toBeNull();
    });

    it("匿名のノートに残した下書きは、ログインして（ページを開き直して）ノートを引き継いだあとも、その手に戻る", async () => {
        await currentSync.createStudy(createTestDoc(STUDY_ID, "匿名のノート"));
        const first = render(<StudyPage />);
        await screen.findByTestId("workspace");
        const doc = workspaceProps?.doc;
        const nodeId = Object.keys(doc?.tree.nodes ?? {}).find((id) => id !== doc?.tree.rootId);
        const tooLong = "あ".repeat(2000);
        workspaceProps?.onCommentDraftChange?.(nodeId ?? "", setDraft(tooLong));
        // ログインのためにページを離れる（OAuth でページが遷移する）。
        first.unmount();
        workspaceProps = null;

        // ログインして戻ってきた。引き継ぎを終えてから、ノートを開く。
        auth = authSignedIn("user-1");
        render(<StudyPage />);
        await screen.findByTestId("workspace");

        const reopened = workspaceProps as StudyWorkspaceProps | null;
        expect((await currentSync.load(STUDY_ID))?.owner).toBe("user-1");
        expect(reopened?.initialCommentDrafts).toEqual([{ nodeId, text: tooLong, base: "" }]);
        expect(JSON.parse(localStorage.getItem(DRAFTS_KEY) ?? "{}")[STUDY_ID].ownerId).toBe(
            "user-1",
        );
    });

    it("ページを開き直した順（確認中は匿名のノートとして表示 → 確定して引き継ぎ → その直後の入力）でも、引き継いだ下書きを落とさない", async () => {
        await currentSync.createStudy(createTestDoc(STUDY_ID, "匿名のノート"));
        const draftsOf = (): { ownerId: string | null; nodes: Array<{ text: string }> } =>
            JSON.parse(localStorage.getItem(DRAFTS_KEY) ?? "{}")[STUDY_ID];
        // ログインする前に、2 つの手に残した下書き（保存できない長さ）。
        const first = render(<StudyPage />);
        await screen.findByTestId("workspace");
        const doc = workspaceProps?.doc;
        const [nodeA, nodeB, nodeC] = Object.keys(doc?.tree.nodes ?? {}).filter(
            (id) => id !== doc?.tree.rootId,
        );
        const longA = "あ".repeat(2000);
        const longB = "い".repeat(2000);
        workspaceProps?.onCommentDraftChange?.(nodeA, setDraft(longA));
        workspaceProps?.onCommentDraftChange?.(nodeB, setDraft(longB));
        first.unmount();
        workspaceProps = null;

        // ログインして戻ってきた。ログイン状態を確認している間は、匿名のノートとして表示する。
        auth = AUTH_LOADING;
        const view = render(<StudyPage />);
        await screen.findByTestId("workspace");
        const beforeAdoption = workspaceProps as StudyWorkspaceProps | null;
        expect(beforeAdoption?.initialCommentDrafts).toHaveLength(2);

        // ログイン状態が確定し、ノートと下書きの持ち主がアカウントに移った。
        auth = authSignedIn("user-1");
        view.rerender(<StudyPage />);
        await waitFor(() => expect(draftsOf().ownerId).toBe("user-1"));
        // その直後、画面がまだ匿名のノートのつもりでいる間に、別の手に書いた。
        beforeAdoption?.onCommentDraftChange?.(nodeC, setDraft("引き継ぎの直後の入力"));

        expect(draftsOf().ownerId).toBe("user-1");
        expect(
            draftsOf()
                .nodes.map((entry) => entry.text)
                .sort(),
        ).toEqual([longA, longB, "引き継ぎの直後の入力"].sort());

        // 画面の持ち主も、開き直しでアカウントに変わる（以後の入力は、アカウントの下書きとして置く）。
        await waitFor(() => expect(workspaceProps?.saveStatus.reason).not.toBe("anonymous"));
        // waitFor の中で読んだあとは null に絞り込まれるので、型を戻して読む。
        const afterAdoption = workspaceProps as StudyWorkspaceProps | null;
        afterAdoption?.onCommentDraftChange?.(nodeC, setDraft("そのあとの入力"));
        expect(draftsOf().ownerId).toBe("user-1");
        expect(draftsOf().nodes).toHaveLength(3);
    });

    it("以前の形（1 つのノートに 1 つの手）で残っていた下書きも戻す", async () => {
        await currentSync.createStudy(createTestDoc(STUDY_ID, "匿名のノート"));
        localStorage.setItem(
            DRAFTS_KEY,
            JSON.stringify({
                [STUDY_ID]: { ownerId: null, nodeId: "node", text: "前の形の下書き", at: 1 },
            }),
        );
        render(<StudyPage />);
        await screen.findByTestId("workspace");

        // 書き始めたときのコメントは分からない（画面は、自動では保存せず利用者に選ばせる）。
        expect(workspaceProps?.initialCommentDrafts).toEqual([
            { nodeId: "node", text: "前の形の下書き", base: null },
        ]);
    });

    describe("開いたあとの最初の取り込み（コメントの下書きの保存を解く合図）", () => {
        /**
         * サーバーに作成済みのアカウントのノート。取得の応答は手で進める（`release`）。
         * サーバー上のコメント（開始局面）は `remote.comment` で変えられる（別の端末の模擬）。
         */
        const prepareSyncedStudy = async (options: { held?: boolean } = {}) => {
            const doc = createTestDoc(STUDY_ID, "アカウントのノート");
            const detail = {
                ...doc,
                visibility: "private" as const,
                revision: 1,
                createdAt: "",
                updatedAt: "",
            };
            const remote = { comment: "他の端末のコメント C", revision: 2 };
            let release: () => void = () => {};
            const gate =
                options.held === false
                    ? Promise.resolve()
                    : new Promise<void>((resolve) => {
                          release = resolve;
                      });
            const api = createOfflineApi({
                create: vi.fn(async () => ({
                    ok: true as const,
                    status: 201,
                    data: { studyId: STUDY_ID, revision: 1 },
                })),
                get: vi.fn(async () => {
                    await gate;
                    const nodes = {
                        ...detail.tree.nodes,
                        [detail.tree.rootId]: {
                            ...detail.tree.nodes[detail.tree.rootId],
                            comment: remote.comment,
                        },
                    };
                    return {
                        ok: true as const,
                        status: 200,
                        data: {
                            study: {
                                ...detail,
                                revision: remote.revision,
                                tree: { ...detail.tree, nodes },
                            },
                        },
                    };
                }),
            });
            const store = createMemoryStudyStore();
            const seed = createTestSync(api, store);
            seed.setSession({ userId: "user-1" });
            await seed.createStudy(doc);
            await seed.flush(STUDY_ID);
            seed.dispose();
            currentSync = createTestSync(api, store);
            return { release, rootId: doc.tree.rootId, remote, store, api };
        };

        /** 書きかけを置いたあと、ログインが切れて編集が止まり、その間に別の端末がコメントを変える。 */
        const lockWithDraftThenChangeElsewhere = async () => {
            const prepared = await prepareSyncedStudy({ held: false });
            prepared.remote.comment = "";
            prepared.remote.revision = 1;
            auth = authSignedIn("user-1");
            const view = render(<StudyPage />);
            await screen.findByTestId("workspace");
            await waitFor(() => expect(workspaceProps?.commentBaseConfirmed).toBe(true));
            // コメントが空のときに書き始めた書きかけ。
            workspaceProps?.onCommentDraftChange?.(prepared.rootId, setDraft("書きかけ B"));
            auth = AUTH_SIGNED_OUT;
            view.rerender(<StudyPage />);
            await waitFor(() => expect(workspaceProps?.locked).toBe(true));
            // 別の端末が、同じ手のコメントを保存した。
            prepared.remote.comment = "別の端末のコメント C";
            prepared.remote.revision = 2;
            return { ...prepared, view };
        };
        const storedDraftTexts = (): string[] =>
            (JSON.parse(localStorage.getItem(DRAFTS_KEY) ?? "{}")[STUDY_ID]?.nodes ?? []).map(
                (entry: { text: string }) => entry.text,
            );

        it("ロック → 別の端末が変更 → その場で復帰: 取り込んだコメントと書きかけの両方を残して、画面に選ばせる", async () => {
            const { view, rootId } = await lockWithDraftThenChangeElsewhere();

            auth = authSignedIn("user-1");
            view.rerender(<StudyPage />);
            await waitFor(() => expect(workspaceProps?.locked).toBe(false));
            await waitFor(() => expect(workspaceProps?.commentBaseConfirmed).toBe(true));

            // 画面には、別の端末のコメントが保存済みとして渡る（書きかけで上書きしていない）。
            expect(workspaceProps?.doc.tree.nodes[rootId].comment).toBe("別の端末のコメント C");
            // 書きかけは残っている（画面のコメント欄が、この食い違いを見て選択の帯を出す）。
            expect(storedDraftTexts()).toEqual(["書きかけ B"]);
        });

        it("ロック → 別の端末が変更 → ページを開き直して復帰: 書きかけを書き始めたときのコメントと一緒に戻し、取り込んだコメントと照合させる", async () => {
            const { view, rootId } = await lockWithDraftThenChangeElsewhere();
            view.unmount();
            workspaceProps = null;

            auth = authSignedIn("user-1");
            render(<StudyPage />);
            await screen.findByTestId("workspace");
            const reopened = () => workspaceProps as StudyWorkspaceProps | null;

            // 書きかけは「空のときに書き始めた」ことと一緒に戻る。
            expect(reopened()?.initialCommentDrafts).toEqual([
                { nodeId: rootId, text: "書きかけ B", base: "" },
            ]);
            await waitFor(() => expect(reopened()?.commentBaseConfirmed).toBe(true));
            expect(reopened()?.doc.tree.nodes[rootId].comment).toBe("別の端末のコメント C");
            expect(storedDraftTexts()).toEqual(["書きかけ B"]);
        });

        it("取り込みが済むまでは「最新か分からない」と渡し、済んだら、取り込んだ内容と一緒に解く", async () => {
            const { release, rootId } = await prepareSyncedStudy();
            auth = authSignedIn("user-1");
            render(<StudyPage />);
            await screen.findByTestId("workspace");

            // 取得の応答を待っている間は、このブラウザに残っている内容を出し、保存は保留させる。
            expect(workspaceProps?.commentBaseConfirmed).toBe(false);
            expect(workspaceProps?.doc.tree.nodes[rootId].comment).toBe("");

            await act(async () => {
                release();
            });
            await waitFor(() => expect(workspaceProps?.commentBaseConfirmed).toBe(true));
            // 解いた時点で、画面の文書は取り込んだ内容になっている。
            expect(workspaceProps?.doc.tree.nodes[rootId].comment).toBe("他の端末のコメント C");
        });

        it("取り込む相手がいないノート（匿名）は、最初から保留しない", async () => {
            await currentSync.createStudy(createTestDoc(STUDY_ID, "匿名のノート"));
            render(<StudyPage />);
            await screen.findByTestId("workspace");

            expect(workspaceProps?.commentBaseConfirmed).toBe(true);
        });
    });

    it("開き直し（ログイン状態の確定）の途中で保存した編集を、古い内容で消さない", async () => {
        await currentSync.createStudy(createTestDoc(STUDY_ID, "匿名のノート"));
        auth = AUTH_LOADING;
        const view = render(<StudyPage />);
        await screen.findByTestId("workspace");
        const nodeId = workspaceProps?.doc.tree.rootId ?? "";

        // 開き直しの途中（表示の状態の読み込み）で止める。
        const getViewState = currentSync.getViewState.bind(currentSync);
        let release: () => void = () => {};
        const held = new Promise<void>((resolve) => {
            release = resolve;
        });
        const readView = vi
            .spyOn(currentSync, "getViewState")
            .mockImplementationOnce(async (id) => {
                await held;
                return getViewState(id);
            });
        const load = currentSync.load.bind(currentSync);
        const loadSpy = vi.spyOn(currentSync, "load");
        auth = AUTH_SIGNED_OUT;
        view.rerender(<StudyPage />);
        await waitFor(() => expect(readView).toHaveBeenCalledWith(STUDY_ID));

        // 待っている間に、コメントを保存する。
        let saved: unknown;
        act(() => {
            saved = workspaceProps?.onApplyOps([
                { type: "setComment", nodeId, value: "待機中に書いたコメント" },
            ]);
        });
        expect(await saved).toBe(true);
        // 読み出しが古い内容を返しても（読んだ直後に編集が入った場合の模擬）、読み直す。
        loadSpy.mockClear().mockImplementationOnce(async (id) => {
            const stale = await load(id);
            void workspaceProps?.onApplyOps([{ type: "setTitle", value: "さらに後の編集" }]);
            return stale;
        });
        await act(async () => {
            release();
            await waitFor(() => expect(loadSpy.mock.calls.length).toBeGreaterThanOrEqual(2));
            await loadSpy.mock.results.at(-1)?.value;
        });

        expect(workspaceProps?.doc.tree.nodes[nodeId]?.comment).toBe("待機中に書いたコメント");
        expect(workspaceProps?.doc.title).toBe("さらに後の編集");
        expect((await currentSync.load(STUDY_ID))?.doc.title).toBe("さらに後の編集");
    });

    it("編集の操作は画面にすぐ反映し、保存層へ流す", async () => {
        await currentSync.createStudy(createTestDoc(STUDY_ID, "開くノート"));
        render(<StudyPage />);
        await screen.findByTestId("workspace");
        const ops: StudyOp[] = [{ type: "setTitle", value: "変えた表題" }];

        let saved: unknown;
        act(() => {
            saved = workspaceProps?.onApplyOps(ops);
        });

        expect(workspaceText()).toContain("変えた表題");
        expect(await saved).toBe(true);
        expect((await currentSync.load(STUDY_ID))?.doc.title).toBe("変えた表題");
    });

    it("保存層が受け付けなかった操作は、理由を通知して画面を元に戻し、false を返す", async () => {
        await currentSync.createStudy(createTestDoc(STUDY_ID, "開くノート"));
        render(<StudyPage />);
        await screen.findByTestId("workspace");

        let saved: unknown;
        act(() => {
            saved = workspaceProps?.onApplyOps([{ type: "setTitle", value: "あ".repeat(201) }]);
        });

        expect(await saved).toBe(false);
        await waitFor(() => expect(workspaceProps?.notice?.text).toBe("表題が長すぎます。"));
        expect(workspaceProps?.notice?.type).toBe("error");
        await waitFor(() => expect(workspaceText()).toContain("開くノート"));
    });

    it("他のタブの変更を読み直している間の編集を、古い内容で消さない", async () => {
        await currentSync.createStudy(createTestDoc(STUDY_ID, "開くノート"));
        let emit: (event: StudySyncEvent) => void = () => {};
        const subscribe = currentSync.subscribeEvents.bind(currentSync);
        vi.spyOn(currentSync, "subscribeEvents").mockImplementation((listener) => {
            emit = listener;
            return subscribe(listener);
        });
        render(<StudyPage />);
        await screen.findByTestId("workspace");

        // 読み直しの読み出しを途中で止める（読んだ時点の古い内容を、あとで返す）。
        const load = currentSync.load.bind(currentSync);
        let release: () => void = () => {};
        const held = new Promise<void>((resolve) => {
            release = resolve;
        });
        let snapshotRead!: () => void;
        const reading = new Promise<void>((resolve) => {
            snapshotRead = resolve;
        });
        vi.spyOn(currentSync, "load").mockImplementationOnce(async (id) => {
            const snapshot: StoredStudy | null = await load(id);
            snapshotRead();
            await held;
            return snapshot;
        });
        act(() => emit({ type: "document", studyId: STUDY_ID, origin: "other-tab" }));
        await reading;

        // 読み直しの最中に、こちらで編集する。
        act(() => {
            void workspaceProps?.onApplyOps([{ type: "setTitle", value: "読み直し中の編集" }]);
        });
        expect(workspaceText()).toContain("読み直し中の編集");

        // 古い内容が届いても、編集は消えない。
        await act(async () => {
            release();
            await currentSync.whenLocalWritesSettled();
        });
        expect(workspaceText()).toContain("読み直し中の編集");
        expect((await currentSync.load(STUDY_ID))?.doc.title).toBe("読み直し中の編集");
    });

    it("前に開いていたノートの画面から届いた操作は、いま開いているノートの表示を変えない", async () => {
        await currentSync.createStudy(createTestDoc(STUDY_ID, "1 つ目"));
        await currentSync.createStudy(createTestDoc(OTHER_ID, "2 つ目"));
        const view = render(<StudyPage />);
        await waitFor(() => expect(workspaceText()).toContain("1 つ目"));
        const firstProps = workspaceProps;

        currentStudyId = OTHER_ID;
        view.rerender(<StudyPage />);
        await waitFor(() => expect(workspaceText()).toContain("2 つ目"));

        // 1 つ目の画面に残っていた処理（解析の残りの結果など）が、遅れて操作を渡してくる。
        let saved: unknown;
        act(() => {
            saved = firstProps?.onApplyOps([{ type: "setTitle", value: "遅れて届いた変更" }]);
        });
        expect(await saved).toBe(true);

        expect(workspaceText()).toContain("2 つ目");
        expect((await currentSync.load(STUDY_ID))?.doc.title).toBe("遅れて届いた変更");
        expect((await currentSync.load(OTHER_ID))?.doc.title).toBe("2 つ目");
    });

    it("画面を離れたあとに届いた書き込み（欄を閉じるときのコメントの保存など）は、間引かずに送る", async () => {
        await currentSync.createStudy(createTestDoc(STUDY_ID, "開くノート"));
        const view = render(<StudyPage />);
        await screen.findByTestId("workspace");
        const props = workspaceProps;
        const nodeId = props?.doc.tree.rootId ?? "";
        const applyOps = vi.spyOn(currentSync, "applyOps");
        const flush = vi.spyOn(currentSync, "flush");

        // 親の後始末（送信）が先に走って済み、子の後始末の書き込みはそのあとに届く。
        view.unmount();
        expect(flush).toHaveBeenCalledWith(STUDY_ID);
        await flush.mock.results[0]?.value;
        expect(
            await props?.onApplyOps([{ type: "setComment", nodeId, value: "閉じるときの保存" }]),
        ).toBe(true);

        expect(applyOps).toHaveBeenCalledWith(STUDY_ID, expect.any(Array), { flushDelayMs: 0 });
    });

    it("表示レイヤーの保存履歴があっても、見ていた局面だけを復元・保存する", async () => {
        const doc = createTestDoc(STUDY_ID, "開くノート");
        await currentSync.createStudy(doc);
        await currentSync.setViewState(STUDY_ID, {
            selectedLayerId: "layer-1",
            currentNodeId: doc.tree.rootId,
        });
        render(<StudyPage />);
        await screen.findByTestId("workspace");

        expect(workspaceProps?.initialView).toEqual({
            currentNodeId: doc.tree.rootId,
        });
        workspaceProps?.onViewChange?.({ currentNodeId: "node-9" });
        await waitFor(async () =>
            expect(await currentSync.getViewState(STUDY_ID)).toMatchObject({
                currentNodeId: "node-9",
            }),
        );
    });

    it("ログインへ進む前に、ブラウザ内への書き込みが終わるのを待つ", async () => {
        await currentSync.createStudy(createTestDoc(STUDY_ID, "開くノート"));
        const settled = vi.spyOn(currentSync, "whenLocalWritesSettled");
        const assign = vi.fn();
        vi.stubGlobal("location", { ...window.location, assign });
        render(<StudyPage />);
        await screen.findByTestId("workspace");
        settled.mockClear();

        workspaceProps?.onLogin?.();

        await waitFor(() =>
            expect(assign).toHaveBeenCalledWith(`/auth?next=%2Fstudies%2F${STUDY_ID}`),
        );
        expect(settled).toHaveBeenCalled();
    });

    it("セッションが切れた持ち主付きのノートでは匿名用の操作を出さない", async () => {
        await prepareOwnedStudy("アカウントのノート");
        auth = authSignedIn("user-1");
        const view = render(<StudyPage />);
        await screen.findByTestId("workspace");
        auth = AUTH_SIGNED_OUT;
        view.rerender(<StudyPage />);
        await waitFor(() => expect(workspaceProps?.locked).toBe(true));
        act(() => workspaceProps?.shareDialog?.onOpen(workspaceProps.doc.tree.rootId, vi.fn()));
        expect(screen.getByRole("dialog")).toBeTruthy();
        expect(screen.queryByRole("button", { name: "棋譜をコピー（KIF）" })).toBeNull();
        expect(screen.queryByRole("button", { name: "ログインして共有する" })).toBeNull();
    });

    it("未ログインの共有では棋譜をコピーでき、端末への保存後に同じノートを戻り先としてログインする", async () => {
        const doc = createTestDoc(STUDY_ID, "開くノート");
        await currentSync.createStudy(doc);
        const assign = vi.fn();
        vi.stubGlobal("location", { ...window.location, origin: window.location.origin, assign });
        render(<StudyPage />);
        await screen.findByTestId("workspace");
        const copyKif = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
        act(() => workspaceProps?.shareDialog?.onOpen(doc.tree.rootId, copyKif));
        const copy = screen.getByRole("button", { name: "棋譜をコピー（KIF）" });
        fireEvent.click(copy);
        expect(await screen.findByRole("alert")).toBeTruthy();
        fireEvent.click(copy);
        expect(await screen.findByText("棋譜をコピーしました。")).toBeTruthy();
        expect(screen.queryByRole("alert")).toBeNull();
        expect(copyKif).toHaveBeenCalledTimes(2);
        expect(assign).not.toHaveBeenCalled();
        let finish!: () => void;
        const writes = new Promise<void>((resolve) => {
            finish = resolve;
        });
        const settled = vi.spyOn(currentSync, "whenLocalWritesSettled").mockReturnValue(writes);
        fireEvent.click(screen.getByRole("button", { name: "ログインして共有する" }));
        expect(settled).toHaveBeenCalled();
        expect(assign).not.toHaveBeenCalled();
        finish();
        await waitFor(() =>
            expect(assign).toHaveBeenCalledWith(`/auth?next=%2Fstudies%2F${STUDY_ID}`),
        );
    });

    it("見出しの「ログイン」にも戻り先（このノート）を付け、書き込みが終わるのを待ってから進む", async () => {
        await currentSync.createStudy(createTestDoc(STUDY_ID, "開くノート"));
        const settled = vi.spyOn(currentSync, "whenLocalWritesSettled");
        const assign = vi.fn();
        vi.stubGlobal("location", { ...window.location, assign });
        render(<StudyPage />);
        await screen.findByTestId("workspace");
        settled.mockClear();

        expect(headerLogin?.href).toBe(`/auth?next=%2Fstudies%2F${STUDY_ID}`);
        headerLogin?.onNavigate();

        await waitFor(() =>
            expect(assign).toHaveBeenCalledWith(`/auth?next=%2Fstudies%2F${STUDY_ID}`),
        );
        expect(settled).toHaveBeenCalled();
    });

    it.each([
        ["自分のノート", false],
        ["公開ノート", true],
    ])(
        "スマートフォンで%sを開くと見出しを省き、タブの行のメニューのログインはこのノートへ戻る",
        async (_name, shared) => {
            if (shared) {
                currentSync = createTestSync(
                    createOfflineApi({ get: async () => ({ ok: false, status: 404, error: {} }) }),
                );
                mockSharedStudy();
            } else {
                await currentSync.createStudy(createTestDoc(STUDY_ID, "開くノート"));
            }
            mobile = true;
            render(<StudyPage />);
            await screen.findByTestId("workspace");

            expect(headerHidden).toBe(true);
            const menu = workspaceProps?.mobileLeading as ReactElement<{
                login?: { href: string };
            }>;
            expect(menu.props.login?.href).toBe(`/auth?next=%2Fstudies%2F${STUDY_ID}`);
        },
    );

    it("PC の幅では、ノートを開いても見出しを省かない", async () => {
        await currentSync.createStudy(createTestDoc(STUDY_ID, "開くノート"));
        render(<StudyPage />);
        await screen.findByTestId("workspace");

        expect(headerHidden).toBe(false);
    });

    it("ログイン状態を確認できなかったあとの「もう一度読み込む」は、確認からやり直す", async () => {
        // 確認そのものが失敗した（backend に届かない）。ブラウザ内にもノートは無い。
        auth = { session: null, isLoadingSession: false, sessionError: "通信エラー" };
        mockSharedStudy();
        const view = render(<StudyPage />);

        expect(
            await screen.findByRole("heading", { name: "研究ノートを読み込めませんでした" }),
        ).toBeTruthy();
        expect(screen.getByText("ログイン状態を確認できませんでした。")).toBeTruthy();
        expect(getPublic).not.toHaveBeenCalled();
        expect(refreshSession).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(refreshSession).toHaveBeenCalledTimes(1);

        // 取り直して確認できたら、アカウントのノートが開く。
        await prepareOwnedStudy("アカウントのノート");
        resetStudySyncForTest();
        auth = authSignedIn("user-1");
        view.rerender(<StudyPage />);
        await screen.findByTestId("workspace");
        expect(workspaceText()).toContain("アカウントのノート");
    });

    it("どこにも無いノートは「見つかりません」と、未ログインならログインの案内を出す", async () => {
        render(<StudyPage />);

        expect(
            await screen.findByRole("heading", { name: "研究ノートが見つかりません" }),
        ).toBeTruthy();
        expect(screen.getByRole("link", { name: "ログイン" }).getAttribute("href")).toBe(
            `/auth?next=%2Fstudies%2F${STUDY_ID}`,
        );
        expect(screen.getByRole("link", { name: "研究ノートの一覧へ" })).toBeTruthy();
    });

    it("クラウドへの問い合わせが 401（セッション切れ）だったときは、「見つかりません」と決めつけず、確認からやり直せる", async () => {
        const unauthorized = async () => ({ ok: false as const, status: 401, error: {} });
        currentSync = createTestSync(createOfflineApi({ get: vi.fn(unauthorized) }));
        auth = authSignedIn("user-1");
        mockSharedStudy();
        const view = render(<StudyPage />);

        expect(
            await screen.findByRole("heading", { name: "研究ノートを読み込めませんでした" }),
        ).toBeTruthy();
        expect(screen.queryByText("研究ノートが見つかりません")).toBeNull();
        expect(dispatchAuthSessionSyncEvent).toHaveBeenCalledTimes(1);
        expect(currentSync.isUnauthorized()).toBe(true);
        auth = { ...auth, sessionError: "通信エラー" };
        view.rerender(<StudyPage />);
        expect(await screen.findByText("ログイン状態を確認できませんでした。")).toBeTruthy();
        expect(getPublic).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        expect(refreshSession).toHaveBeenCalledTimes(1);
    });

    it("クラウドに問い合わせられなかったときは、読み込めなかったと伝えて再試行できる", async () => {
        auth = authSignedIn("user-1");
        const api = createOfflineApi();
        currentSync = createTestSync(api);
        render(<StudyPage />);

        expect(
            await screen.findByRole("heading", { name: "研究ノートを読み込めませんでした" }),
        ).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
        await waitFor(() => expect(api.get).toHaveBeenCalledTimes(2));
    });

    it("開いている間に削除されたら、削除されたことを出す", async () => {
        await currentSync.createStudy(createTestDoc(STUDY_ID, "開くノート"));
        render(<StudyPage />);
        await screen.findByTestId("workspace");

        await act(async () => {
            await currentSync.deleteStudy(STUDY_ID);
        });

        expect(
            await screen.findByRole("heading", { name: "この研究ノートは削除されました" }),
        ).toBeTruthy();
    });
});
