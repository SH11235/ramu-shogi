import { createStudyDocumentFromMoves } from "@shogi/app-core";
import { t } from "@shogi/i18n";
import { createMemoryStudyStore, createStudySync, type StudySync } from "@shogi/study-client";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    AUTH_SIGNED_OUT,
    authSignedIn,
    createOfflineApi,
    createTestDoc,
    createTestSync,
    type TestAuthState,
} from "./studies-test-support";

const navigate = vi.fn(async () => {});
const router = { subscribe: () => () => {} };
let currentSync: StudySync;
let auth: TestAuthState = AUTH_SIGNED_OUT;
const dispatchAuthSessionSyncEvent = vi.fn();

vi.mock("@tanstack/react-router", () => ({
    Link: ({
        to,
        params,
        search,
        children,
    }: {
        to: string;
        params?: { studyId?: string };
        search?: Record<string, string>;
        children: ReactNode;
    }) => {
        const path = params?.studyId ? to.replace("$studyId", params.studyId) : to;
        const query = search ? new URLSearchParams(search).toString() : "";
        return <a href={query ? `${path}?${query}` : path}>{children}</a>;
    },
    useNavigate: () => navigate,
    useRouter: () => router,
}));
vi.mock("../../hooks/useAuthSession", () => ({
    useAuthSession: () => ({ sessionError: null, ...auth }),
    dispatchAuthSessionSyncEvent: () => dispatchAuthSessionSyncEvent(),
}));
vi.mock("../../components/HeaderNav", () => ({ HeaderNav: () => null }));
vi.mock("../../components/PageHeader", () => ({ PageHeader: () => null }));
// `lib/studySync`（セッションの伝達・引き継ぎ）は本物を使い、その下の同期エンジンだけを差し替える。
vi.mock("@shogi/study-client", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@shogi/study-client")>()),
    createBrowserStudySync: () => ({ sync: currentSync, store: null, dispose: () => {} }),
}));

const { resetStudySyncForTest } = await import("../../lib/studySync");
const { default: StudiesPage } = await import("./StudiesPage");

const CSA = ["V2.2", "N+RAMU", "N-Panda", "PI", "+", "+7776FU", "-3334FU"].join("\n");
const LOCAL_ID = "11111111-1111-4111-8111-111111111111";
const CLOUD_ID = "22222222-2222-4222-8222-222222222222";

describe("StudiesPage", () => {
    beforeEach(() => {
        navigate.mockClear();
        dispatchAuthSessionSyncEvent.mockClear();
        auth = AUTH_SIGNED_OUT;
        localStorage.clear();
        resetStudySyncForTest();
        currentSync = createTestSync();
    });

    it("0 件のときは、棋譜を取り込む導線を主役にする", async () => {
        render(<StudiesPage api={createOfflineApi()} />);

        expect(
            await screen.findByRole("heading", { name: "棋譜から研究ノートを作る" }),
        ).toBeTruthy();
        expect(screen.getByRole("textbox", { name: "棋譜のテキスト" })).toBeTruthy();
        expect(screen.getByRole("button", { name: "ファイルを選ぶ" })).toBeTruthy();
        expect(screen.getByRole("link", { name: "観戦の棋譜から選ぶ" }).getAttribute("href")).toBe(
            "/studies/new",
        );
        expect(screen.getByRole("link", { name: /マイ棋譜から選ぶ/ }).getAttribute("href")).toBe(
            "/studies/new?from=games",
        );
    });

    it("貼り付けた棋譜から研究ノートを作って、その画面へ移る", async () => {
        render(<StudiesPage api={createOfflineApi()} />);

        fireEvent.change(await screen.findByRole("textbox", { name: "棋譜のテキスト" }), {
            target: { value: CSA },
        });
        fireEvent.click(screen.getByRole("button", { name: "研究ノートを作る" }));

        await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
        const local = await currentSync.listLocal();
        expect(local).toHaveLength(1);
        expect(local[0].title).toBe("RAMU 対 Panda");
        expect(navigate).toHaveBeenCalledWith({
            to: "/studies/$studyId",
            params: { studyId: local[0].id },
        });
    });

    it.each([
        ["未ログイン", AUTH_SIGNED_OUT],
        ["ログイン中", authSignedIn("user-1")],
    ])("ログイン状態の確認中に貼り付けた棋譜を、%sと分かっても消さない", async (_label, known) => {
        auth = { ...AUTH_SIGNED_OUT, session: null, isLoadingSession: true };
        const api = createOfflineApi();
        const listLocal = vi.spyOn(currentSync, "listLocal");
        const view = render(<StudiesPage api={api} />);
        const input = await screen.findByRole("textbox", { name: "棋譜のテキスト" });
        fireEvent.change(input, { target: { value: CSA } });

        auth = known;
        view.rerender(<StudiesPage api={api} />);

        await waitFor(() => expect(listLocal).toHaveBeenCalledTimes(2));
        await waitFor(() =>
            expect(screen.getByRole("textbox", { name: "棋譜のテキスト" })).toBe(input),
        );
        expect((input as HTMLTextAreaElement).value).toBe(CSA);
    });

    it("確認中をはさんで別のアカウントに替わったら、前のアカウントのブラウザ内のノートを見せない", async () => {
        const api = createOfflineApi();
        auth = authSignedIn("user-1");
        const view = render(<StudiesPage api={api} />);
        await screen.findByRole("textbox", { name: "棋譜のテキスト" });
        await currentSync.createStudy(createTestDoc(LOCAL_ID, "user-1 のノート"));
        auth = { ...auth, isLoadingSession: true };
        view.rerender(<StudiesPage api={api} />);
        expect(await screen.findByRole("link", { name: /user-1 のノート/ })).toBeTruthy();

        vi.spyOn(currentSync, "listLocal").mockReturnValue(new Promise(() => {}));
        auth = authSignedIn("user-2");
        view.rerender(<StudiesPage api={api} />);

        expect(screen.queryByRole("link", { name: /user-1 のノート/ })).toBeNull();
    });

    it("取り込み欄を開き直しても、選んだファイルの取り込み中はそのボタンに進捗を出す", async () => {
        await currentSync.createStudy(createTestDoc(LOCAL_ID, "ブラウザのノート"));
        render(<StudiesPage api={createOfflineApi()} />);
        const toggle = await screen.findByRole("button", { name: "棋譜を取り込む" });
        fireEvent.click(toggle);
        const textInput = () =>
            screen.getByRole<HTMLTextAreaElement>("textbox", { name: "棋譜のテキスト" });
        fireEvent.change(textInput(), { target: { value: CSA } });
        let finish: (buffer: ArrayBuffer) => void = () => {};
        const file = {
            name: "game.csa",
            size: CSA.length,
            arrayBuffer: () =>
                new Promise<ArrayBuffer>((resolve) => {
                    finish = resolve;
                }),
        };
        fireEvent.change(screen.getByLabelText(/^棋譜のファイル（/), {
            target: { files: [file] },
        });
        fireEvent.click(toggle);
        expect(screen.queryByRole("textbox", { name: "棋譜のテキスト" })).toBeNull();
        fireEvent.click(toggle);
        expect(textInput().value).toBe(CSA);
        expect(
            screen.getByRole<HTMLButtonElement>("button", { name: "取り込み中…" }).disabled,
        ).toBe(true);
        expect(screen.getByRole("button", { name: "研究ノートを作る" })).toBeTruthy();
        finish(new TextEncoder().encode(CSA).buffer);
        await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
    });

    it("取り込み欄を閉じて開き直しても、貼り付けた棋譜からノートを作れる", async () => {
        await currentSync.createStudy(createTestDoc(LOCAL_ID, "ブラウザのノート"));
        render(<StudiesPage api={createOfflineApi()} />);
        const toggle = await screen.findByRole("button", { name: "棋譜を取り込む" });
        fireEvent.click(toggle);
        fireEvent.change(screen.getByRole("textbox", { name: "棋譜のテキスト" }), {
            target: { value: CSA },
        });
        fireEvent.click(toggle);
        expect(screen.queryByRole("textbox", { name: "棋譜のテキスト" })).toBeNull();
        fireEvent.click(toggle);
        fireEvent.click(screen.getByRole("button", { name: "研究ノートを作る" }));

        await waitFor(() => expect(navigate).toHaveBeenCalledTimes(1));
        expect((await currentSync.listLocal()).map((item) => item.title)).toContain(
            "RAMU 対 Panda",
        );
    });

    it("読めない棋譜は、理由を出して作らない", async () => {
        render(<StudiesPage api={createOfflineApi()} />);

        fireEvent.change(await screen.findByRole("textbox", { name: "棋譜のテキスト" }), {
            target: { value: "こんにちは" },
        });
        fireEvent.click(screen.getByRole("button", { name: "研究ノートを作る" }));

        expect((await screen.findByRole("alert")).textContent).toContain(
            "棋譜の形式を判別できませんでした",
        );
        expect(navigate).not.toHaveBeenCalled();
    });

    it("同期エンジンがセッションの変化を知らせたら、ログイン状態を取り直す", async () => {
        auth = authSignedIn("user-1");
        // 別のタブでログアウトしていた（作成の直前の確認で分かる）。
        currentSync = createStudySync({
            store: createMemoryStudyStore(),
            api: createOfflineApi(),
            verifySession: async () => null,
        });
        render(<StudiesPage api={createOfflineApi()} />);
        await screen.findByRole("textbox", { name: "棋譜のテキスト" });
        expect(dispatchAuthSessionSyncEvent).not.toHaveBeenCalled();

        await currentSync.createStudy(createTestDoc(LOCAL_ID, "ブラウザのノート"));
        await waitFor(() => expect(dispatchAuthSessionSyncEvent).toHaveBeenCalledTimes(1));
    });

    describe("一覧の取得が 401（セッション切れ）", () => {
        const unauthorized = async () => ({ ok: false as const, status: 401, error: {} });

        it("ログイン状態を取り直し、未ログインと分かれば、未ログインの表示になって一覧の API を呼ばない", async () => {
            auth = authSignedIn("user-1");
            const api = createOfflineApi({ list: vi.fn(unauthorized) });
            const view = render(<StudiesPage api={api} />);

            await waitFor(() => expect(dispatchAuthSessionSyncEvent).toHaveBeenCalledTimes(1));

            // 取り直した結果、未ログインだった。
            auth = { ...authSignedIn("user-1"), isLoadingSession: true };
            view.rerender(<StudiesPage api={api} />);
            const listLocal = vi.spyOn(currentSync, "listLocal");
            auth = AUTH_SIGNED_OUT;
            view.rerender(<StudiesPage api={api} />);
            await waitFor(() => expect(listLocal).toHaveBeenCalled());
            await act(async () => {
                await listLocal.mock.results[0].value;
            });
            expect(
                await screen.findByRole("heading", { name: "棋譜から研究ノートを作る" }),
            ).toBeTruthy();
            expect(screen.queryByText(/読み込めませんでした/)).toBeNull();
            // 未ログインでは一覧の API を呼ばないので、取り直しは繰り返さない。
            expect(api.list).toHaveBeenCalledTimes(1);
            expect(dispatchAuthSessionSyncEvent).toHaveBeenCalledTimes(1);
        });

        it("取り直しても同じユーザーのまま 401 が続くときは、取り直しを繰り返さず、読み込めなかったと伝える", async () => {
            auth = authSignedIn("user-1");
            const api = createOfflineApi({ list: vi.fn(unauthorized) });
            const view = render(<StudiesPage api={api} />);
            await waitFor(() => expect(dispatchAuthSessionSyncEvent).toHaveBeenCalledTimes(1));

            auth = { ...authSignedIn("user-1"), isLoadingSession: true };
            view.rerender(<StudiesPage api={api} />);
            auth = authSignedIn("user-1");
            view.rerender(<StudiesPage api={api} />);

            expect(
                await screen.findByText(/クラウドに保存した研究ノートを読み込めませんでした/),
            ).toBeTruthy();
            expect(api.list).toHaveBeenCalledTimes(2);
            expect(dispatchAuthSessionSyncEvent).toHaveBeenCalledTimes(1);
        });
    });

    it("ブラウザ内のノートは盤を表示せず、表題・戦型・局面数を出す", async () => {
        await currentSync.createStudy(
            createStudyDocumentFromMoves({
                id: LOCAL_ID,
                title: "先手太郎 対 後手花子",
                origin: { kind: "paste", ref: null },
                startSfen: "startpos",
                moves: ["7g7f", "3c3d", "8h2b+", "3a2b"],
                // 棋譜由来の評価値を、ノートでの解析の有無と混同しない。
                annotations: [{ score: { kind: "cp", value: 38 } }],
                meta: { blackName: "先手太郎", whiteName: "後手花子" },
            }),
        );

        render(<StudiesPage api={createOfflineApi()} />);

        const row = await screen.findByRole("link", { name: /先手太郎 対 後手花子/ });
        expect(row.textContent).toContain("角換わり");
        expect(row.textContent).not.toContain("☗先手太郎");
        // 貼り付け・ファイルから作ったノートの作り方は、一覧では出さない。
        expect(row.textContent).not.toContain("入力・取り込み");
        expect(row.textContent).not.toContain("未解析");
        expect(row.textContent).not.toContain("解析記録");
        expect(row.textContent).toContain("5 局面");
        expect(row.querySelector("svg, span[aria-hidden='true']")).toBeNull();
    });

    it("ブラウザ内のノートとクラウドのノートを 1 つの一覧にする", async () => {
        auth = authSignedIn("user-1");
        currentSync.setSession({ userId: "user-1" });
        await currentSync.createStudy(createTestDoc(LOCAL_ID, "ブラウザのノート"));
        const api = createOfflineApi({
            list: vi.fn(async () => ({
                ok: true as const,
                status: 200,
                data: {
                    studies: [
                        {
                            id: CLOUD_ID,
                            title: "クラウドのノート",
                            origin: { kind: "rshogi_csa" as const, ref: "wdoor-1" },
                            meta: { blackName: "RAMU", whiteName: "Panda" },
                            visibility: "private" as const,
                            revision: 4,
                            nodeCount: 114,
                            layerCount: 1,
                            resultCount: 114,
                            updatedAt: "2026-10-01T00:00:00.000Z",
                        },
                    ],
                    nextCursor: null,
                },
            })),
        });

        render(<StudiesPage api={api} />);

        const cloud = await screen.findByRole("link", { name: /クラウドのノート/ });
        expect(cloud.getAttribute("href")).toBe(`/studies/${CLOUD_ID}`);
        expect(cloud.textContent).toContain("☗RAMU 対 ☖Panda");
        expect(cloud.querySelector("svg, span[aria-hidden='true']")).toBeNull();
        expect(cloud.textContent).toContain("観戦の棋譜");
        expect(cloud.textContent).not.toContain("解析済み");
        expect(cloud.textContent).toContain("解析記録 114 局面");
        expect(cloud.textContent).toContain("クラウドに保存済み");
        const local = screen.getByRole("link", { name: /ブラウザのノート/ });
        expect(local.textContent).not.toContain("未解析");
        expect(local.querySelector("svg, span[aria-hidden='true']")).toBeNull();
        expect(screen.getByText("2 件")).toBeTruthy();
        // 一覧があるときは、取り込みは畳んでおく。
        expect(screen.queryByRole("textbox", { name: "棋譜のテキスト" })).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "棋譜を取り込む" }));
        expect(screen.getByRole("textbox", { name: "棋譜のテキスト" })).toBeTruthy();
    });

    it("一部の局面にだけ結果があるときも、全局面に対する進捗ではなく記録の件数を示す", async () => {
        auth = authSignedIn("user-1");
        const api = createOfflineApi({
            list: async () => ({
                ok: true,
                status: 200,
                data: {
                    studies: [
                        {
                            id: CLOUD_ID,
                            title: "難所の研究",
                            origin: { kind: "paste", ref: null },
                            meta: {},
                            visibility: "private",
                            revision: 1,
                            nodeCount: 114,
                            layerCount: 2,
                            resultCount: 7,
                            updatedAt: "2026-10-01T00:00:00.000Z",
                        },
                    ],
                    nextCursor: null,
                },
            }),
        });
        render(<StudiesPage api={api} />);
        const row = await screen.findByRole("link", { name: /難所の研究/ });
        expect(within(row).getByText("解析記録 7 局面")).toBeTruthy();
        expect(row.textContent).not.toContain("114");
    });

    it("クラウドのノートは開いたときだけ詳細を取り、再訪時も一覧に盤や空き列を出さない", async () => {
        auth = authSignedIn("user-1");
        const title = "別の端末のノート：長い表題で解析候補を見分けるときに対局者と局面数も見たい";
        const doc = createTestDoc(CLOUD_ID, title);
        const summary = {
            id: doc.id,
            title: doc.title,
            origin: doc.origin,
            meta: doc.meta,
            visibility: "private" as const,
            revision: 1,
            nodeCount: 4,
            layerCount: 0,
            resultCount: 0,
            updatedAt: "2026-10-01T00:00:00.000Z",
        };
        const api = createOfflineApi({
            list: async () => ({
                ok: true,
                status: 200,
                data: { studies: [summary], nextCursor: null },
            }),
            get: vi.fn(async () => ({
                ok: true as const,
                status: 200,
                data: {
                    study: {
                        ...doc,
                        visibility: summary.visibility,
                        revision: 1,
                        createdAt: summary.updatedAt,
                        updatedAt: summary.updatedAt,
                    },
                },
            })),
        });
        currentSync = createTestSync(api);
        const initial = render(<StudiesPage api={api} />);
        const link = () => screen.findByRole("link", { name: /別の端末のノート/ });
        const initialRow = await link();
        expect(initialRow.querySelector("svg, span[aria-hidden='true']")).toBeNull();
        expect(within(initialRow).getByText(title).getAttribute("title")).toBe(title);
        expect(initialRow.textContent).toContain("4 局面");
        expect(api.get).not.toHaveBeenCalled();
        initial.unmount();
        expect((await currentSync.open(CLOUD_ID)).status).toBe("ok");
        currentSync.close(CLOUD_ID);
        render(<StudiesPage api={api} />);
        expect((await link()).querySelector("svg, span[aria-hidden='true']")).toBeNull();
        expect(screen.getAllByRole("link", { name: /別の端末のノート/ })).toHaveLength(1);
        expect(api.get).toHaveBeenCalledTimes(1);
    });

    it("未ログインでは、ブラウザ内にだけ保存されていることと、ログインの案内を出す", async () => {
        await currentSync.createStudy(createTestDoc(LOCAL_ID, "ブラウザのノート"));
        const api = createOfflineApi();
        render(<StudiesPage api={api} />);

        const link = await screen.findByRole("link", { name: /ブラウザのノート/ });
        expect(link.textContent).toContain("このブラウザに保存");
        expect(
            screen
                .getByRole("link", { name: "ログインするとクラウドにも保存できます" })
                .getAttribute("href"),
        ).toBe("/auth?next=%2Fstudies");
        expect(api.list).not.toHaveBeenCalled();
    });

    it("削除は確認してから行う", async () => {
        await currentSync.createStudy(createTestDoc(LOCAL_ID, "消すノート"));
        render(<StudiesPage api={createOfflineApi()} />);

        fireEvent.click(await screen.findByRole("button", { name: "「消すノート」を削除" }));
        const dialog = await screen.findByRole("alertdialog");
        expect(dialog.textContent).toContain("元に戻せません");
        expect(await currentSync.listLocal()).toHaveLength(1);

        fireEvent.click(within(dialog).getByRole("button", { name: "削除する" }));

        await waitFor(async () => expect(await currentSync.listLocal()).toHaveLength(0));
        // 0 件になったら、取り込みの導線に戻る。
        expect(
            await screen.findByRole("heading", { name: "棋譜から研究ノートを作る" }),
        ).toBeTruthy();
        await waitFor(() =>
            expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 })),
        );
    });

    it("削除を取り消すと元のボタンへ、確定すると残るノートのリンクへ戻る", async () => {
        await currentSync.createStudy(createTestDoc(LOCAL_ID, "消すノート"));
        await currentSync.createStudy(createTestDoc(CLOUD_ID, "残すノート"));
        render(<StudiesPage api={createOfflineApi()} />);
        const opener = await screen.findByRole("button", { name: "「消すノート」を削除" });
        fireEvent.click(opener);
        fireEvent.click(
            within(await screen.findByRole("alertdialog")).getByRole("button", { name: "やめる" }),
        );
        await waitFor(() => expect(document.activeElement).toBe(opener));
        fireEvent.click(opener);
        fireEvent.click(
            within(await screen.findByRole("alertdialog")).getByRole("button", {
                name: "削除する",
            }),
        );
        await waitFor(() =>
            expect(screen.queryByRole("button", { name: "「消すノート」を削除" })).toBeNull(),
        );
        await waitFor(() =>
            expect(document.activeElement).toBe(screen.getByRole("link", { name: /残すノート/ })),
        );
    });

    describe("クラウドにだけあるノートの削除が 404 だったとき", () => {
        const DRAFTS_KEY = "ramu-study-comment-drafts";
        const cloudApi = () =>
            createOfflineApi({
                list: vi.fn(async () => ({
                    ok: true as const,
                    status: 200,
                    data: {
                        studies: [
                            {
                                id: CLOUD_ID,
                                title: "クラウドのノート",
                                origin: { kind: "paste" as const, ref: null },
                                meta: {},
                                visibility: "private" as const,
                                revision: 1,
                                nodeCount: 3,
                                layerCount: 0,
                                resultCount: 0,
                                updatedAt: "2026-10-01T00:00:00.000Z",
                            },
                        ],
                        nextCursor: null,
                    },
                })),
                delete: vi.fn(async () => ({ ok: false as const, status: 404, error: {} })),
            });
        /** user-1 の一覧からクラウドのノートの削除を確定する。 */
        const deleteCloudStudy = async (
            verifySession: () => Promise<{ userId: string } | null>,
        ): Promise<void> => {
            auth = authSignedIn("user-1");
            localStorage.setItem(
                DRAFTS_KEY,
                JSON.stringify({
                    [CLOUD_ID]: { ownerId: "user-1", nodes: [{ nodeId: "n", text: "下書き" }] },
                }),
            );
            render(<StudiesPage api={cloudApi()} verifySession={verifySession} />);
            fireEvent.click(
                await screen.findByRole("button", { name: "「クラウドのノート」を削除" }),
            );
            const dialog = await screen.findByRole("alertdialog");
            fireEvent.click(within(dialog).getByRole("button", { name: "削除する" }));
        };
        const hasDraft = (): boolean =>
            Object.hasOwn(JSON.parse(localStorage.getItem(DRAFTS_KEY) ?? "{}"), CLOUD_ID);

        it("サーバーから見たログイン状態が一覧の持ち主のままなら、削除済みとして一覧と下書きから消す", async () => {
            await deleteCloudStudy(async () => ({ userId: "user-1" }));

            await waitFor(() =>
                expect(screen.queryByRole("link", { name: /クラウドのノート/ })).toBeNull(),
            );
            expect(hasDraft()).toBe(false);
            expect(dispatchAuthSessionSyncEvent).not.toHaveBeenCalled();
        });

        it.each([
            ["別のアカウントに切り替わっていた", async () => ({ userId: "user-2" })],
            ["ログアウトしていた", async () => null],
        ])(
            "別のタブで%sら、一覧からも下書きからも消さず、ログイン状態を取り直す",
            async (_, verifySession) => {
                await deleteCloudStudy(verifySession);

                expect(
                    (await screen.findByText(/研究ノートを削除できませんでした/)).textContent,
                ).toContain("ログイン状態が変わっています");
                expect(screen.getByRole("link", { name: /クラウドのノート/ })).toBeTruthy();
                expect(hasDraft()).toBe(true);
                expect(dispatchAuthSessionSyncEvent).toHaveBeenCalledTimes(1);
            },
        );

        it("削除の確認を開いたあとにアカウントが変わったら、確認を閉じ、前のアカウントのノートも下書きも消さない", async () => {
            const api = cloudApi();
            // サーバーから見たログイン状態は、切り替わったあとの user-2。
            const verifySession = vi.fn(async () => ({ userId: "user-2" }));
            auth = authSignedIn("user-1");
            localStorage.setItem(
                DRAFTS_KEY,
                JSON.stringify({
                    [CLOUD_ID]: { ownerId: "user-1", nodes: [{ nodeId: "n", text: "下書き" }] },
                }),
            );
            const view = render(<StudiesPage api={api} verifySession={verifySession} />);
            fireEvent.click(
                await screen.findByRole("button", { name: "「クラウドのノート」を削除" }),
            );
            await screen.findByRole("alertdialog");

            // 別のタブで user-2 に切り替わり、この画面のログイン状態も user-2 になった。
            auth = authSignedIn("user-2");
            view.rerender(<StudiesPage api={api} verifySession={verifySession} />);
            await waitFor(() => expect(api.list).toHaveBeenCalledTimes(2));
            await act(async () => {
                await vi.mocked(api.list).mock.results[1].value;
            });
            expect(screen.queryByRole("alertdialog")).toBeNull();

            expect(hasDraft()).toBe(true);
            expect(api.delete).not.toHaveBeenCalled();
        });

        it("ログイン状態を確かめられなければ、消さない", async () => {
            await deleteCloudStudy(async () => {
                throw new Error("Failed to fetch");
            });

            expect(await screen.findByText(/ログイン状態を確認できませんでした/)).toBeTruthy();
            expect(screen.getByRole("link", { name: /クラウドのノート/ })).toBeTruthy();
            expect(hasDraft()).toBe(true);
        });
    });

    const cloudNote = (id: string, title: string) => ({
        id,
        title,
        origin: { kind: "paste" as const, ref: null },
        meta: {},
        visibility: "private" as const,
        revision: 1,
        nodeCount: 10,
        layerCount: 0,
        resultCount: 0,
        updatedAt: "2026-10-01T00:00:00.000Z",
    });

    it("アカウントが変わったら、前のアカウントの一覧と続きの位置を残さない", async () => {
        const api = createOfflineApi({
            // セッション（Cookie）のアカウントのノートだけを返すサーバーの模擬。
            list: vi.fn(async () => {
                const userId = currentSync.getSession()?.userId;
                return {
                    ok: true as const,
                    status: 200,
                    data:
                        userId === "user-1"
                            ? {
                                  studies: [cloudNote(CLOUD_ID, "user-1 のノート")],
                                  nextCursor: "c1",
                              }
                            : { studies: [], nextCursor: null },
                };
            }),
        });
        auth = authSignedIn("user-1");
        const view = render(<StudiesPage api={api} />);
        expect(await screen.findByRole("link", { name: /user-1 のノート/ })).toBeTruthy();
        expect(screen.getByRole("button", { name: "もっと見る" })).toBeTruthy();

        auth = authSignedIn("user-2");
        view.rerender(<StudiesPage api={api} />);

        await waitFor(() =>
            expect(screen.queryByRole("link", { name: /user-1 のノート/ })).toBeNull(),
        );
        expect(screen.queryByRole("button", { name: "もっと見る" })).toBeNull();
        expect(
            await screen.findByRole("heading", { name: "棋譜から研究ノートを作る" }),
        ).toBeTruthy();
    });

    it("続きを読み込んでいる間にアカウントが変わったら、前のアカウントの続きを足さない", async () => {
        let releaseMore: () => void = () => {};
        const held = new Promise<void>((resolve) => {
            releaseMore = resolve;
        });
        let releaseList!: () => void;
        const nextList = new Promise<void>((resolve) => {
            releaseList = resolve;
        });
        const page = (title: string, id: string, nextCursor: string | null) => ({
            ok: true as const,
            status: 200,
            data: {
                studies: [
                    {
                        id,
                        title,
                        origin: { kind: "paste" as const, ref: null },
                        meta: {},
                        visibility: "private" as const,
                        revision: 1,
                        nodeCount: 10,
                        layerCount: 0,
                        resultCount: 0,
                        updatedAt: "2026-10-01T00:00:00.000Z",
                    },
                ],
                nextCursor,
            },
        });
        const api = createOfflineApi({
            list: vi.fn(async (params) => {
                if (params?.cursor === "c1") {
                    await held;
                    return page("user-1 の続き", LOCAL_ID, null);
                }
                if (currentSync.getSession()?.userId === "user-1")
                    return page("user-1 のノート", CLOUD_ID, "c1");
                await nextList;
                return page("user-2 のノート", CLOUD_ID, null);
            }),
        });
        auth = authSignedIn("user-1");
        const view = render(<StudiesPage api={api} />);
        fireEvent.click(await screen.findByRole("button", { name: "もっと見る" }));
        expect(api.list).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: "c1" }));
        const more = vi.mocked(api.list).mock.results.at(-1)?.value;

        auth = authSignedIn("user-2");
        view.rerender(<StudiesPage api={api} />);
        await waitFor(() => expect(api.list).toHaveBeenCalledTimes(3));
        await act(async () => {
            releaseMore();
            await more;
        });

        expect(screen.queryByRole("link", { name: /user-1 の続き/ })).toBeNull();
        await act(async () => {
            releaseList();
            await vi.mocked(api.list).mock.results[2].value;
        });
        expect(await screen.findByRole("link", { name: /user-2 のノート/ })).toBeTruthy();
    });

    it("続きの読み込みに失敗した案内は、読み直せたら消える", async () => {
        let attempts = 0;
        const api = createOfflineApi({
            list: vi.fn(async (options) => {
                if (!options?.cursor)
                    return {
                        ok: true as const,
                        status: 200,
                        data: { studies: [cloudNote(CLOUD_ID, "最初のノート")], nextCursor: "c1" },
                    };
                attempts += 1;
                if (attempts === 1) return { ok: false as const, status: 500, error: {} };
                return {
                    ok: true as const,
                    status: 200,
                    data: { studies: [cloudNote(LOCAL_ID, "続きのノート")], nextCursor: null },
                };
            }),
        });
        auth = authSignedIn("user-1");
        render(<StudiesPage api={api} />);
        const message = t("studiesPage.list.loadMoreError");
        fireEvent.click(await screen.findByRole("button", { name: "もっと見る" }));
        expect(await screen.findByText(message)).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: "もっと見る" }));
        expect(await screen.findByRole("link", { name: /続きのノート/ })).toBeTruthy();
        expect(screen.queryByText(message)).toBeNull();
    });
});
