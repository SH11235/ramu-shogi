import { createStudyDocumentFromMoves } from "@shogi/app-core";
import {
    createMemoryStudyStore,
    createStudySync,
    type StudyApi,
    type StudySync,
} from "@shogi/study-client";
import { PAGE_TITLE_CLASS, SECTION_TITLE_CLASS } from "@shogi/ui";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type StudiesReturnTarget, StudiesView } from "./StudiesView";

const unreachable = async () =>
    ({ ok: false, status: 0, error: { error: "NETWORK_ERROR" } }) as const;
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

const createDoc = (id: string, title: string) =>
    createStudyDocumentFromMoves({
        id,
        title,
        origin: { kind: "paste", ref: null },
        startSfen: "startpos",
        moves: ["7g7f", "3c3d"],
        meta: { blackName: "先手太郎", whiteName: "後手花子" },
    });

const FIRST = "11111111-1111-4111-8111-111111111111";
const SECOND = "22222222-2222-4222-8222-222222222222";

describe("StudiesView（Desktop の研究ノートの一覧）", () => {
    afterEach(() => cleanup());

    it("この端末のノートを並べ、押すと開く", async () => {
        const sync = createSync();
        await sync.createStudy(createDoc(FIRST, "最初のノート"));
        await sync.createStudy(createDoc(SECOND, "次のノート"));
        const onOpenStudy = vi.fn();
        render(
            <StudiesView
                sync={sync}
                onBackToLocal={vi.fn()}
                onSetUpPosition={vi.fn()}
                onOpenStudy={onOpenStudy}
            />,
        );

        expect(await screen.findByText("最初のノート")).toBeTruthy();
        expect(screen.getByText("次のノート")).toBeTruthy();
        expect(screen.getByText("2 件")).toBeTruthy();
        expect(screen.getAllByText("☗先手太郎 対 ☖後手花子")).toHaveLength(2);
        expect(screen.getAllByText("未解析")).toHaveLength(2);

        fireEvent.click(screen.getByText("次のノート"));
        expect(onOpenStudy).toHaveBeenCalledWith(
            SECOND,
            expect.objectContaining({ studyId: SECOND }),
        );
    });

    it("行に終局図と戦型を出す", async () => {
        const sync = createSync();
        await sync.createStudy(
            createStudyDocumentFromMoves({
                id: FIRST,
                title: "先手太郎 対 後手花子",
                origin: { kind: "paste", ref: null },
                startSfen: "startpos",
                moves: ["7g7f", "3c3d", "8h2b+", "3a2b"],
                meta: { blackName: "先手太郎", whiteName: "後手花子" },
            }),
        );
        render(
            <StudiesView
                sync={sync}
                onBackToLocal={vi.fn()}
                onSetUpPosition={vi.fn()}
                onOpenStudy={vi.fn()}
            />,
        );

        const row = (await screen.findByText("角換わり")).closest("button");
        expect(row?.querySelectorAll("svg g path")).toHaveLength(4);
        expect(screen.queryByText("☗先手太郎 対 ☖後手花子")).toBeNull();
        expect(row?.textContent).not.toContain("入力・取り込み");
    });

    it("ノートが無くても、取り込みの欄は出る", async () => {
        render(
            <StudiesView
                sync={createSync()}
                onBackToLocal={vi.fn()}
                onSetUpPosition={vi.fn()}
                onOpenStudy={vi.fn()}
            />,
        );
        expect(await screen.findByRole("textbox", { name: "棋譜のテキスト" })).toBeTruthy();
        expect(document.querySelector("h1")?.className).toBe(PAGE_TITLE_CLASS);
        expect(document.querySelector("h2")?.className).toBe(SECTION_TITLE_CLASS);
        await waitFor(() => expect(screen.queryByText("読み込み中...")).toBeNull());
        expect(screen.queryByText(/件$/)).toBeNull();
    });

    it("ノートがあるときは、取り込みをボタンで重ねて開き、閉じるとボタンへ戻る", async () => {
        const sync = createSync();
        await sync.createStudy(createDoc(FIRST, "最初のノート"));
        render(
            <StudiesView
                sync={sync}
                onBackToLocal={vi.fn()}
                onSetUpPosition={vi.fn()}
                onOpenStudy={vi.fn()}
            />,
        );
        const toggle = await screen.findByRole("button", { name: "棋譜を取り込む" });
        expect(screen.queryByRole("textbox", { name: "棋譜のテキスト" })).toBeNull();
        fireEvent.click(toggle);
        expect(screen.getByRole("textbox", { name: "棋譜のテキスト" })).toBeTruthy();
        fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        await waitFor(() => expect(document.activeElement).toBe(toggle));
    });

    it("ノートから戻ると、開いた行へフォーカスを戻す", async () => {
        const sync = createSync();
        await sync.createStudy(createDoc(FIRST, "最初のノート"));
        await sync.createStudy(createDoc(SECOND, "次のノート"));
        const onOpenStudy = vi.fn();
        const first = render(
            <StudiesView
                sync={sync}
                onBackToLocal={vi.fn()}
                onSetUpPosition={vi.fn()}
                onOpenStudy={onOpenStudy}
            />,
        );
        fireEvent.click(await screen.findByText("最初のノート"));
        first.unmount();

        render(
            <StudiesView
                sync={sync}
                onBackToLocal={vi.fn()}
                onOpenStudy={vi.fn()}
                onSetUpPosition={vi.fn()}
                returnTo={onOpenStudy.mock.calls[0][1]}
            />,
        );
        const row = (await screen.findByText("最初のノート")).closest("button");
        await waitFor(() => expect(document.activeElement).toBe(row));
    });

    it("局面を並べる画面から戻ると、見ていた行の高さへ送り、押したボタンへフォーカスを戻す", async () => {
        const sync = createSync();
        await sync.createStudy(createDoc(FIRST, "最初のノート"));
        const onSetUpPosition = vi.fn();
        const view = (returnTo?: StudiesReturnTarget) => (
            <StudiesView
                sync={sync}
                onBackToLocal={vi.fn()}
                onSetUpPosition={onSetUpPosition}
                onOpenStudy={vi.fn()}
                returnTo={returnTo}
            />
        );
        const rowTop = vi
            .spyOn(HTMLButtonElement.prototype, "getBoundingClientRect")
            .mockReturnValue(new DOMRect(0, 120, 300, 50));
        const first = render(view());
        await screen.findByText("最初のノート");
        fireEvent.click(screen.getByRole("button", { name: "局面を並べて作る" }));
        expect(onSetUpPosition).toHaveBeenCalledWith({
            studyId: FIRST,
            viewportTop: 120,
            fromSetUpPosition: true,
        });
        first.unmount();

        rowTop.mockReturnValue(new DOMRect(0, 900, 300, 50));
        const scrollBy = vi.spyOn(window, "scrollBy").mockImplementation(() => {});
        render(view(onSetUpPosition.mock.calls[0][0]));
        await screen.findByText("最初のノート");
        expect(scrollBy).toHaveBeenCalledWith({ top: 780, behavior: "instant" });
        expect(document.activeElement).toBe(
            screen.getByRole("button", { name: "局面を並べて作る" }),
        );
        rowTop.mockRestore();
        scrollBy.mockRestore();
    });

    it("一覧を読めなくても、ノートを作る手段は残す", async () => {
        const sync = createSync();
        sync.listLocal = () => Promise.reject(new Error("broken"));
        render(
            <StudiesView
                sync={sync}
                onBackToLocal={vi.fn()}
                onSetUpPosition={vi.fn()}
                onOpenStudy={vi.fn()}
            />,
        );
        expect(await screen.findByRole("alert")).toBeTruthy();
        expect(screen.getByRole("button", { name: "平手から研究ノートを作る" })).toBeTruthy();
        expect(screen.getByRole("button", { name: "棋譜を取り込む" })).toBeTruthy();
    });

    it("削除は確認してから行い、一覧から消える", async () => {
        const sync = createSync();
        await sync.createStudy(createDoc(FIRST, "消すノート"));
        render(
            <StudiesView
                sync={sync}
                onBackToLocal={vi.fn()}
                onSetUpPosition={vi.fn()}
                onOpenStudy={vi.fn()}
            />,
        );

        fireEvent.click(
            await screen.findByRole("button", { name: /^「消すノート」（.+）を削除$/ }),
        );
        // やめれば残る。
        fireEvent.click(screen.getByRole("button", { name: "キャンセル" }));
        expect(screen.getByText("消すノート")).toBeTruthy();

        fireEvent.click(screen.getByRole("button", { name: /^「消すノート」（.+）を削除$/ }));
        fireEvent.click(screen.getByRole("button", { name: "削除する" }));
        await waitFor(() => expect(screen.queryByText("消すノート")).toBeNull());
        expect(await sync.listLocal()).toEqual([]);
    });
});
