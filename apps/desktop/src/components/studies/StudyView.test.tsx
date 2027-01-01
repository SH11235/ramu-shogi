import { createStudyDocumentFromMoves, type StudyDocument, type StudyOp } from "@shogi/app-core";
import {
    createMemoryStudyStore,
    createStudySync,
    type StudyApi,
    type StudySync,
} from "@shogi/study-client";
import type { StudyWorkspaceViewState } from "@shogi/ui";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

// 研究ノートの画面そのもの（盤・解析）は ui 側で確かめている。ここでは、Desktop の保存との
// つなぎ（開く・操作を流す・拒否されたら戻す）だけを見るので、受け取った値を出すだけの部品にする。
const workspace = vi.hoisted(() => ({
    initialView: undefined as StudyWorkspaceViewState | null | undefined,
    onApplyOps: null as ((ops: unknown[]) => unknown) | null,
    newNote: undefined as
        | {
              onCreateFromNote: (
                  doc: StudyDocument,
                  options: { shouldOpen: () => boolean },
              ) => Promise<void>;
              onSetUpPosition?: () => void;
          }
        | undefined,
}));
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
    StudyWorkspace: (props: {
        navigation?: ReactNode;
        doc: StudyDocument;
        onApplyOps: (ops: StudyOp[]) => unknown;
        notice?: { text: string } | null;
        engineOptions: Array<{ id: string }>;
        initialView?: StudyWorkspaceViewState | null;
        newNote?: {
            onCreateFromNote: (
                doc: StudyDocument,
                options: { shouldOpen: () => boolean },
            ) => Promise<void>;
            onSetUpPosition?: () => void;
        };
    }) => {
        workspace.initialView = props.initialView;
        workspace.onApplyOps = props.onApplyOps as (ops: unknown[]) => unknown;
        workspace.newNote = props.newNote;
        return (
            <div>
                {props.navigation}
                <p data-testid="title">{props.doc.title}</p>
                <p data-testid="nodes">{Object.keys(props.doc.tree.nodes).length}</p>
                <p data-testid="engines">{props.engineOptions.map((e) => e.id).join(",")}</p>
                {props.notice && <p role="alert">{props.notice.text}</p>}
            </div>
        );
    },
    NnueLibraryDialog: () => null,
}));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn(async () => null) }));
vi.mock("@shogi/engine-tauri", () => ({
    getLegalMoves: vi.fn(async () => []),
    createTauriNnueStorage: vi.fn(),
    createTauriEngineClient: vi.fn(),
}));

const { StudyView } = await import("./StudyView");

const unreachable = vi.fn(
    async () => ({ ok: false, status: 0, error: { error: "NETWORK_ERROR" } }) as const,
);
const api: StudyApi = {
    list: unreachable,
    create: unreachable,
    get: unreachable,
    postOps: unreachable,
    delete: unreachable,
    limits: unreachable,
};

const createSync = (): StudySync => {
    const sync = createStudySync({ store: createMemoryStudyStore(), api });
    sync.setSession(null);
    return sync;
};

const STUDY_ID = "11111111-1111-4111-8111-111111111111";
const createDoc = () =>
    createStudyDocumentFromMoves({
        id: STUDY_ID,
        title: "テストのノート",
        origin: { kind: "paste", ref: null },
        startSfen: "startpos",
        moves: ["7g7f", "3c3d"],
        meta: {},
    });

const engineOptions = [
    { id: "native", label: "内蔵エンジン", createClient: vi.fn(), kind: "internal" as const },
];

const studyView = (sync: StudySync, studyId = STUDY_ID, viewerNodeId?: string) => (
    <StudyView
        sync={sync}
        studyId={studyId}
        viewerNodeId={viewerNodeId}
        engineOptions={engineOptions}
        onBackToList={vi.fn()}
        onBackToLocal={vi.fn()}
        onOpenStudy={vi.fn()}
        onSetUpPosition={vi.fn()}
        onPlayFromPosition={vi.fn()}
    />
);

const renderView = (sync: StudySync, studyId = STUDY_ID) => render(studyView(sync, studyId));

describe("StudyView（Desktop の研究ノートの画面）", () => {
    afterEach(() => cleanup());

    it("この端末のノートを開いて、画面に渡す", async () => {
        const sync = createSync();
        await sync.createStudy(createDoc());
        renderView(sync);

        expect((await screen.findByTestId("title")).textContent).toBe("テストのノート");
        expect(screen.getByTestId("nodes").textContent).toBe("3");
        expect(screen.getByTestId("engines").textContent).toBe("native");
    });

    it.each(["valid", "missing", "inherited"])("表示中の局面を復元する (%s)", async (kind) => {
        const sync = createSync();
        const doc = createDoc();
        await sync.createStudy(doc);
        const root = doc.tree.rootId;
        const saved = doc.tree.nodes[root].children[0];
        await sync.setViewState(STUDY_ID, { currentNodeId: saved, flipBoard: true });

        const requested =
            kind === "valid" ? root : kind === "inherited" ? "toString" : "unknown-node";
        render(studyView(sync, STUDY_ID, requested));
        await screen.findByTestId("title");

        expect(workspace.initialView).toEqual(
            kind === "valid"
                ? { currentNodeId: root, flipBoard: true, rememberOnOpen: true }
                : { currentNodeId: saved, flipBoard: true },
        );
    });

    it("「新しいノート」で写した文書を、この端末に新しいノートとして保存して開く", async () => {
        const sync = createSync();
        await sync.createStudy(createDoc());
        const onOpenStudy = vi.fn();
        const onSetUpPosition = vi.fn();
        render(
            <StudyView
                sync={sync}
                studyId={STUDY_ID}
                engineOptions={engineOptions}
                onBackToList={vi.fn()}
                onBackToLocal={vi.fn()}
                onOpenStudy={onOpenStudy}
                onSetUpPosition={onSetUpPosition}
                onPlayFromPosition={vi.fn()}
            />,
        );
        await screen.findByTestId("title");
        workspace.newNote?.onSetUpPosition?.();
        expect(onSetUpPosition).toHaveBeenCalledOnce();
        await act(async () => {
            await workspace.newNote?.onCreateFromNote(
                { ...createDoc(), title: "写したノート" },
                { shouldOpen: () => true },
            );
        });
        expect(onOpenStudy).toHaveBeenCalledTimes(1);
        const created = onOpenStudy.mock.calls[0][0] as string;
        expect(created).not.toBe(STUDY_ID);
        expect((await sync.load(created))?.doc.title).toBe("写したノート");
    });

    it("サーバーへは何も送らない（保存はこの端末の中だけ）", async () => {
        unreachable.mockClear();
        const sync = createSync();
        await sync.createStudy(createDoc());
        renderView(sync);
        await screen.findByTestId("title");
        await act(async () => {
            await workspace.onApplyOps?.([
                { type: "addMoves", parentId: createDoc().tree.rootId, moves: ["2g2f"] },
            ]);
        });
        await sync.flush(STUDY_ID).catch(() => undefined);

        expect(unreachable).not.toHaveBeenCalled();
    });

    it("ノートを読めなかったときは、無いとは言わずに、読めなかったと知らせる", async () => {
        const sync = createSync();
        await sync.createStudy(createDoc());
        sync.load = async () => {
            throw new Error("保存領域を開けません");
        };
        renderView(sync);

        expect((await screen.findByRole("alert")).textContent).toContain("保存領域を開けません");
        expect(screen.queryByText(/この端末にありません/)).toBeNull();
    });

    it("この端末に無いノートは、そう知らせる", async () => {
        renderView(createSync(), "99999999-9999-4999-8999-999999999999");
        expect(await screen.findByText(/この研究ノートは、この端末にありません/)).toBeTruthy();
    });

    it("編集の操作は、画面にすぐ反映して保存層へ流す", async () => {
        const sync = createSync();
        const doc = createDoc();
        await sync.createStudy(doc);
        renderView(sync);
        await screen.findByTestId("title");

        let saved: unknown;
        await act(async () => {
            saved = await workspace.onApplyOps?.([
                { type: "addMoves", parentId: doc.tree.rootId, moves: ["2g2f"] },
            ]);
        });

        expect(saved).toBe(true);
        expect(screen.getByTestId("nodes").textContent).toBe("4");
        const stored = await sync.load(STUDY_ID);
        expect(Object.keys(stored?.doc.tree.nodes ?? {})).toHaveLength(4);
    });

    it("同じ表題の後の編集を、先に保存が終わった操作で上書きしない", async () => {
        const sync = createSync();
        const doc = createDoc();
        await sync.createStudy(doc);
        renderView(sync);
        await screen.findByTestId("title");

        let finishFirst!: (doc: StudyDocument) => void;
        let finishSecond!: (doc: StudyDocument) => void;
        const first = new Promise<StudyDocument>((resolve) => {
            finishFirst = resolve;
        });
        const second = new Promise<StudyDocument>((resolve) => {
            finishSecond = resolve;
        });
        vi.spyOn(sync, "applyOps").mockReturnValueOnce(first).mockReturnValueOnce(second);
        let firstSave: unknown;
        let secondSave: unknown;
        act(() => {
            firstSave = workspace.onApplyOps?.([{ type: "setTitle", value: "先の入力" }]);
            secondSave = workspace.onApplyOps?.([{ type: "setTitle", value: "後の入力" }]);
        });

        await act(async () => {
            finishFirst({ ...doc, title: "先の保存結果" });
            expect(await firstSave).toBe(true);
        });
        expect(screen.getByTestId("title").textContent).toBe("後の入力");

        await act(async () => {
            finishSecond({ ...doc, title: "後の保存結果" });
            expect(await secondSave).toBe(true);
        });
        expect(screen.getByTestId("title").textContent).toBe("後の保存結果");
    });

    it("保存層が受け付けなかった操作は、理由を出して、画面を保存済みの内容に戻す", async () => {
        const sync = createSync();
        await sync.createStudy(createDoc());
        renderView(sync);
        await screen.findByTestId("title");

        let saved: unknown;
        await act(async () => {
            // 表題の上限（200 文字）を超える。
            saved = await workspace.onApplyOps?.([{ type: "setTitle", value: "あ".repeat(201) }]);
        });

        expect(saved).toBe(false);
        expect((await screen.findByRole("alert")).textContent).toContain("表題が長すぎます");
        await waitFor(() => expect(screen.getByTestId("title").textContent).toBe("テストのノート"));
    });

    it("開いている間に削除されたら、そう知らせる", async () => {
        const sync = createSync();
        await sync.createStudy(createDoc());
        renderView(sync);
        await screen.findByTestId("title");

        await act(async () => {
            await sync.deleteStudy(STUDY_ID);
        });

        expect(await screen.findByText("この研究ノートは削除されました。")).toBeTruthy();
    });

    it.each(["成功", "失敗"])(
        "切替前の保存が%sしても、次のノートの本文と通知を保つ",
        async (result) => {
            const sync = createSync();
            const first = createDoc();
            const second = {
                ...createDoc(),
                id: "22222222-2222-4222-8222-222222222222",
                title: "次の定跡",
            };
            await sync.createStudy(first);
            await sync.createStudy(second);

            let finish!: () => void;
            const pending = new Promise<void>((resolve) => {
                finish = resolve;
            });
            vi.spyOn(sync, "applyOps").mockImplementationOnce(async () => {
                await pending;
                if (result === "失敗") throw new Error("書き込めませんでした");
                return { ...first, title: "編集中の定跡" };
            });
            const view = renderView(sync);
            await screen.findByText(first.title);
            let save: unknown;
            act(() => {
                save = workspace.onApplyOps?.([{ type: "setTitle", value: "編集中の定跡" }]);
            });
            view.rerender(studyView(sync, second.id));
            await screen.findByText(second.title);
            await act(async () => {
                finish();
                await save;
            });
            expect(screen.getByTestId("title").textContent).toBe(second.title);
            expect(screen.queryByRole("alert")).toBeNull();
        },
    );

    it("一覧・ローカル対局へ戻るボタンを出す", async () => {
        const sync = createSync();
        await sync.createStudy(createDoc());
        const onBackToList = vi.fn();
        render(
            <StudyView
                sync={sync}
                studyId={STUDY_ID}
                engineOptions={engineOptions}
                onBackToList={onBackToList}
                onBackToLocal={vi.fn()}
                onOpenStudy={vi.fn()}
                onSetUpPosition={vi.fn()}
                onPlayFromPosition={vi.fn()}
            />,
        );
        fireEvent.click(screen.getByRole("button", { name: "← ノート一覧へ戻る" }));
        expect(onBackToList).toHaveBeenCalledTimes(1);
    });
});
