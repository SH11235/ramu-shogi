import { createStudyDocumentFromMoves } from "@shogi/app-core";
import type { StudySyncEvent } from "@shogi/study-client";
import {
    createMemoryHistory,
    createRootRoute,
    createRoute,
    createRouter,
    RouterProvider,
} from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createContext, useContext } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { useAuthSession } from "../../hooks/useAuthSession";
import { findSavedHashImport, saveHashImport } from "../../lib/studyEntry";
import { prepareStudyHashImport } from "../../lib/studyHashImport";
import StudyHashImportPage, { hashImportCellSize } from "./StudyHashImportPage";

vi.mock("../../components/HeaderNav", () => ({ HeaderNav: () => null }));
vi.mock("../../components/NavDrawer", () => ({ NavDrawer: () => null }));
vi.mock("../../hooks/useAuthSession", () => ({
    useAuthSession: () => useContext(TestAuthContext),
}));
vi.mock("../../lib/studySync", () => ({
    ensureStudySession: vi.fn(async () => {}),
    getStudySync: () => ({ subscribeEvents, subscribeStatus: () => () => {} }),
}));
vi.mock("@shogi/ui/presentation/static-board-view", () => ({ StaticBoardView: () => null }));
vi.mock("../../lib/studyEntry", () => ({ findSavedHashImport: vi.fn(), saveHashImport: vi.fn() }));
vi.mock("../../lib/studyHashImport", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../../lib/studyHashImport")>()),
    prepareStudyHashImport: vi.fn(),
}));

const hash = "#v=1&name=%E7%A0%94%E7%A9%B6%26%E5%A4%89%E5%8C%96&kif=test";
const importPath = `/studies/import${hash}`;
const doc = createStudyDocumentFromMoves({
    id: "prepared",
    title: "研究&変化",
    origin: { kind: "paste", ref: null },
    startSfen: "startpos",
    moves: ["7g7f"],
});
const saved = { studyId: "saved-study", title: "研究&変化" };
const prepare = vi.mocked(prepareStudyHashImport);
const create = vi.mocked(saveHashImport);
const recover = vi.mocked(findSavedHashImport);
const savedByOwner = new Map<string | null, typeof saved>();
type AuthSessionState = ReturnType<typeof useAuthSession>;
const TestAuthContext = createContext<AuthSessionState | null>(null);
let auth: AuthSessionState;
const subscribeEvents = vi.fn<(listener: (event: StudySyncEvent) => void) => () => void>();
const ready = () => screen.findByRole("button", { name: "研究ノートとして保存" });
const reopen = () => screen.findByRole("button", { name: "保存したノートを開く" });

function signIn(owner: string | null) {
    auth = {
        session:
            owner === null
                ? { authenticated: false, user: null }
                : {
                      authenticated: true,
                      user: {
                          id: owner,
                          email: `${owner}@example.com`,
                          displayName: owner,
                          avatarUrl: null,
                          emailVerified: true,
                          emailVerifiedAt: null,
                      },
                  },
        isLoadingSession: false,
        sessionError: null,
        refreshSession: async () => {},
    };
}

function deferred<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => {
        resolve = done;
    });
    return { promise, resolve };
}

async function show({
    entries = ["/studies", importPath],
    loadNote,
}: {
    entries?: string[];
    loadNote?: () => Promise<void>;
} = {}) {
    const root = createRootRoute();
    const routeTree = root.addChildren([
        createRoute({
            getParentRoute: () => root,
            path: "/studies",
            component: () => <h1>一覧</h1>,
        }),
        createRoute({
            getParentRoute: () => root,
            path: "/studies/import",
            component: StudyHashImportPage,
        }),
        createRoute({
            getParentRoute: () => root,
            path: "/studies/$studyId",
            loader: loadNote,
            component: () => <h1>保存した研究ノート</h1>,
        }),
    ]);
    const history = createMemoryHistory({ initialEntries: entries });
    const router = createRouter({ routeTree, history, defaultPendingMs: 60_000 });
    await router.load();
    const page = () => (
        <TestAuthContext.Provider value={auth}>
            <RouterProvider router={router} />
        </TestAuthContext.Provider>
    );
    const view = render(page());
    return { router, history, rerender: () => view.rerender(page()) };
}

describe("hashImportCellSize（取り込みの盤のマス）", () => {
    // 駒台の 2 段がマス 48px で取る高さ。
    const hands = { handsHeight: 112, current: 48 };

    it("低い PC の画面では、先手の駒台まで入る大きさに縮める", () => {
        const cell = hashImportCellSize({ room: 512, width: 440, ...hands });
        expect(cell).toBeGreaterThanOrEqual(42);
        expect(cell).toBeLessThanOrEqual(44);
        expect(cell * 9 + 3 + hands.handsHeight - (48 - cell) * 1.6).toBeLessThanOrEqual(512);
    });

    it("高さが足りても、上限と幅を超えない", () => {
        expect(hashImportCellSize({ room: 900, width: 700, ...hands })).toBe(48);
        expect(hashImportCellSize({ room: 900, width: 343, ...hands })).toBe(37);
    });

    it("入りきらない高さでも、駒の字が読める大きさを割らない", () => {
        expect(hashImportCellSize({ room: 100, width: 343, ...hands })).toBe(26);
    });
});

describe("StudyHashImportPage", () => {
    beforeEach(() => {
        sessionStorage.clear();
        savedByOwner.clear();
        signIn(null);
        subscribeEvents.mockReturnValue(() => {});
        prepare.mockImplementation(async (value) => {
            if (value !== hash) throw new Error("この取り込みリンクの形式に対応していません。");
            return doc;
        });
        recover.mockImplementation(async (_digest, owner) => savedByOwner.get(owner) ?? null);
        create.mockImplementation(async (_digest, owner, note) => {
            const created = { ...saved, title: note.title };
            savedByOwner.set(owner, created);
            return created;
        });
    });

    afterEach(() => {
        cleanup();
        vi.resetAllMocks();
        vi.restoreAllMocks();
        sessionStorage.clear();
    });

    it("開くだけでは保存せず、ハッシュのエンコードを保つ", async () => {
        await show();
        await ready();
        expect(screen.getByText("手目 ☗7六歩").textContent).toBe("1手目 ☗7六歩");
        expect(screen.getByText("評価値なし")).toBeTruthy();
        expect(prepare).toHaveBeenCalledWith(hash, { signal: expect.any(AbortSignal) });
        expect(create).not.toHaveBeenCalled();
        expect(sessionStorage.length).toBe(0);
    });

    it("続けて送信しても一件だけ保存し、履歴を置き換えてノートを開く", async () => {
        const saving = deferred<typeof saved>();
        create.mockReturnValue(saving.promise);
        const { router, history } = await show();
        const navigate = vi.spyOn(router, "navigate");
        const button = await ready();
        const form = button.closest("form") as HTMLFormElement;
        act(() => {
            fireEvent.submit(form);
            fireEvent.submit(form);
        });
        expect(create).toHaveBeenCalledTimes(1);
        expect(screen.getByRole("button", { name: "保存中…" })).toHaveProperty("disabled", true);
        expect(sessionStorage.length).toBe(0);
        await act(async () => saving.resolve(saved));

        await screen.findByRole("heading", { name: "保存した研究ノート" });
        expect(navigate).toHaveBeenCalledWith({
            to: "/studies/$studyId",
            params: { studyId: saved.studyId },
            replace: true,
        });
        act(() => history.back());
        await screen.findByRole("heading", { name: "一覧" });
    });

    it("保存の書き込み前に離れると、元の保存を中止する", async () => {
        const waitForOwner = deferred<void>();
        const write = vi.fn(() => saved);
        create.mockImplementation(async (_digest, _owner, _doc, shouldCreate) => {
            await waitForOwner.promise;
            if (!shouldCreate()) throw new Error("保存中止");
            return write();
        });
        const { router, history } = await show();
        fireEvent.click(await ready());
        await act(async () => {
            await router.navigate({ to: "/studies" });
        });
        act(() => history.back());
        const pending = await screen.findByRole("button", { name: "保存中…" });
        expect(pending).toHaveProperty("disabled", true);
        expect(create).toHaveBeenCalledTimes(1);

        await act(async () => waitForOwner.resolve());
        await ready();
        expect(write).not.toHaveBeenCalled();
    });

    it("保存後の移動だけ失敗すると、名前を保って開き直せる", async () => {
        const { router } = await show();
        const navigate = vi.spyOn(router, "navigate").mockRejectedValueOnce(new Error("移動失敗"));
        await ready();
        fireEvent.change(screen.getByLabelText("ノートの名前"), {
            target: { value: "変更した名前" },
        });
        fireEvent.click(await ready());
        expect((await screen.findByRole("alert")).textContent).toBe(
            "保存した研究ノートを開けませんでした。",
        );
        expect(screen.getByText("変更した名前").tagName).toBe("DD");
        expect(screen.queryByRole("textbox", { name: "ノートの名前" })).toBeNull();
        expect(screen.queryByText("保存を押すまでノートは作られません。")).toBeNull();
        fireEvent.click(await reopen());
        await screen.findByRole("heading", { name: "保存した研究ノート" });
        expect(create).toHaveBeenCalledTimes(1);
        expect(navigate).toHaveBeenCalledTimes(2);
    });

    it.each([false, true])("保存中の再読み込みから復帰する（書き込み済み=%s）", async (written) => {
        const writing = deferred<typeof saved>();
        create.mockReturnValueOnce(writing.promise);
        await show();
        fireEvent.click(await ready());
        if (written) savedByOwner.set(null, { ...saved, title: "書き込み済みの名前" });
        cleanup();

        await show();
        if (written) {
            await reopen();
            expect(screen.getByText("書き込み済みの名前")).toBeTruthy();
            expect(create).toHaveBeenCalledTimes(1);
            expect(sessionStorage.length).toBe(0);
        } else {
            fireEvent.click(await ready());
            await screen.findByRole("heading", { name: "保存した研究ノート" });
            expect(create).toHaveBeenCalledTimes(2);
        }
        await act(async () => writing.resolve(saved));
    });

    it("同じ取り込みページでアカウントを切り替えると新しく保存できる", async () => {
        signIn("A");
        savedByOwner.set("A", { ...saved, title: "A で保存した名前" });
        const { rerender } = await show();
        await reopen();
        expect(screen.getByText("A で保存した名前")).toBeTruthy();

        signIn("B");
        rerender();
        expect(screen.queryByText("A で保存した名前")).toBeNull();
        fireEvent.click(await ready());
        await screen.findByRole("heading", { name: "保存した研究ノート" });
        expect(create).toHaveBeenCalledWith(expect.any(String), "B", doc, expect.any(Function));
    });

    it("保存済みの表示後にノートが削除されたら、開く操作でもう一度確かめる", async () => {
        savedByOwner.set(null, saved);
        const { router } = await show();
        const button = await reopen();
        savedByOwner.delete(null);
        fireEvent.click(button);
        await ready();
        expect(router.state.location.pathname).toBe("/studies/import");
        expect(create).not.toHaveBeenCalled();
    });

    it("表示中のノートの削除通知を受けたら保存済み表示を外す", async () => {
        savedByOwner.set(null, { ...saved, title: "削除するノート" });
        await show();
        await reopen();
        await waitFor(() => expect(subscribeEvents).toHaveBeenCalled());

        savedByOwner.delete(null);
        await act(async () => {
            subscribeEvents.mock.lastCall?.[0]({ type: "removed", studyId: saved.studyId });
        });
        await ready();
        expect(screen.queryByText("削除するノート")).toBeNull();
    });

    it("履歴内の同じ取り込みリンクに戻る・進むで再訪しても二重に作らない", async () => {
        const { history, router } = await show({
            entries: ["/studies", importPath, "/studies", importPath],
        });
        fireEvent.click(await ready());
        await screen.findByRole("heading", { name: "保存した研究ノート" });
        act(() => history.go(-2));
        await reopen();
        act(() => history.back());
        await screen.findByRole("heading", { name: "一覧" });
        act(() => history.forward());
        fireEvent.click(await reopen());
        await screen.findByRole("heading", { name: "保存した研究ノート" });
        expect(router.state.location.pathname).toBe(`/studies/${saved.studyId}`);
        expect(create).toHaveBeenCalledTimes(1);
    });

    it("遷移先の解決を待っている間も、取り込みリンクのエラーを出さない", async () => {
        const destination = deferred<void>();
        const loadNote = vi.fn(() => destination.promise);
        const { router } = await show({
            entries: ["/studies", `/Studies/IMPORT${hash}`],
            loadNote,
        });
        fireEvent.click(await ready());
        await waitFor(() => expect(loadNote).toHaveBeenCalled());
        expect(router.state.location.pathname).toBe(`/studies/${saved.studyId}`);
        expect(await reopen()).toBeTruthy();
        expect(screen.queryByRole("alert")).toBeNull();
        expect(prepare.mock.calls.map(([value]) => value)).toEqual([hash]);
        await act(async () => destination.resolve());
        await screen.findByRole("heading", { name: "保存した研究ノート" });
    });
});
