import { applyStudyOps, STUDY_LIMITS, type StudyDocument } from "@shogi/app-core";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type ComponentProps, useState } from "react";
import { expect, it, vi } from "vitest";
import { StudyNewNoteDialog } from "./StudyNewNoteDialog";
import { createTestStudy } from "./study-test-support";

it("取り込み中に閉じて開き直すと、取り込みのタブにだけ進捗を出す", async () => {
    const { doc, ids } = createTestStudy();
    let finish: () => void = () => {};
    const onImport = vi.fn(
        () =>
            new Promise<void>((resolve) => {
                finish = resolve;
            }),
    );
    const onOpenChange = vi.fn();
    const props = {
        doc,
        nodeId: ids[0],
        line: ids,
        positionTitle: "開始局面",
        onOpenChange,
        onCreateFromNote: vi.fn(),
        onImport,
    };
    const view = render(<StudyNewNoteDialog open {...props} />);
    fireEvent.click(screen.getByRole("tab", { name: "棋譜・局面を読む" }));
    fireEvent.change(screen.getByRole("textbox", { name: "棋譜のテキスト" }), {
        target: { value: "V2.2\nPI\n+\n+7776FU\n" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ノートを作る" }));
    expect(onImport).toHaveBeenCalledTimes(1);

    view.rerender(<StudyNewNoteDialog open={false} {...props} />);
    view.rerender(<StudyNewNoteDialog open {...props} />);
    const panel = within(screen.getByRole("tabpanel", { name: "棋譜・局面を読む" }));
    expect(panel.getByRole<HTMLTextAreaElement>("textbox", { name: "棋譜のテキスト" }).value).toBe(
        "",
    );
    expect(panel.getByRole<HTMLButtonElement>("button", { name: "取り込み中…" }).disabled).toBe(
        true,
    );
    expect(screen.queryByText("作成中…")).toBeNull();
    finish();
    await panel.findByRole("button", { name: "ノートを作る" });
    expect(onOpenChange).not.toHaveBeenCalled();
});

it("前の取り込みが失敗していても、コピー中に開き直すとコピーの進捗を出す", async () => {
    const { doc, ids } = createTestStudy();
    let finish: () => void = () => {};
    const props = {
        doc,
        nodeId: ids[0],
        line: ids,
        positionTitle: "開始局面",
        onOpenChange: vi.fn(),
        onCreateFromNote: vi.fn(
            () =>
                new Promise<void>((resolve) => {
                    finish = resolve;
                }),
        ),
        onImport: vi.fn().mockRejectedValue(new Error("取り込みに失敗しました")),
    };
    const view = render(<StudyNewNoteDialog open {...props} />);
    fireEvent.click(screen.getByRole("tab", { name: "棋譜・局面を読む" }));
    fireEvent.change(screen.getByRole("textbox", { name: "棋譜のテキスト" }), {
        target: { value: "V2.2\nPI\n+\n+7776FU\n" },
    });
    await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "ノートを作る" }));
    });
    expect(screen.getByText("取り込みに失敗しました")).toBeTruthy();
    const copyTab = screen.getByRole<HTMLButtonElement>("tab", { name: "いまのノートから" });
    expect(copyTab.disabled).toBe(false);
    fireEvent.click(copyTab);
    const createButton = within(
        screen.getByRole("tabpanel", { name: "いまのノートから" }),
    ).getByRole<HTMLButtonElement>("button", { name: "ノートを作る" });
    expect(createButton.disabled).toBe(false);
    fireEvent.click(createButton);
    expect(props.onCreateFromNote).toHaveBeenCalledTimes(1);

    view.rerender(<StudyNewNoteDialog open={false} {...props} />);
    view.rerender(<StudyNewNoteDialog open {...props} />);
    const panel = within(screen.getByRole("tabpanel", { name: "いまのノートから" }));
    expect(panel.getByRole<HTMLButtonElement>("button", { name: "作成中…" }).disabled).toBe(true);
    await act(async () => finish());
    await panel.findByRole("button", { name: "ノートを作る" });
});
type DialogProps = ComponentProps<typeof StudyNewNoteDialog>;
function DialogHost(props: Omit<DialogProps, "open" | "onOpenChange">) {
    const [open, setOpen] = useState(true);
    return (
        <>
            <button type="button" onClick={() => setOpen(true)}>
                新しいノート
            </button>
            <StudyNewNoteDialog {...props} open={open} onOpenChange={setOpen} />
        </>
    );
}

function renderDialog(
    options: Partial<Pick<DialogProps, "doc" | "onCreateFromNote" | "onImport">> = {},
    ply = 0,
) {
    const { doc, ids } = createTestStudy();
    render(
        <DialogHost
            doc={doc}
            line={ids}
            nodeId={ids[ply]}
            positionTitle={ply ? "1手目" : "開始局面"}
            onCreateFromNote={vi.fn()}
            onImport={vi.fn()}
            {...options}
        />,
    );
}
const getDialog = () => screen.getByRole("dialog", { name: "新しい研究ノート" });
it("「この局面だけ」では変化のチェックを押せず、表題は「（N 手目から）」になる", () => {
    renderDialog({}, 1);
    const dialog = getDialog();
    fireEvent.click(within(dialog).getByRole("radio", { name: /この局面だけ/ }));
    const variations = within(dialog).getByRole("checkbox", {
        name: /変化も入れる/,
    }) as HTMLInputElement;
    expect(variations.disabled).toBe(true);
    expect(variations.checked).toBe(false);
    expect(
        (
            within(dialog).getByRole("textbox", {
                name: "新しいノートの表題",
            }) as HTMLInputElement
        ).value,
    ).toBe("テストのノート（1 手目から）");
    fireEvent.click(within(dialog).getByRole("radio", { name: /ノートまるごと/ }));
    expect(
        (
            within(dialog).getByRole("textbox", {
                name: "新しいノートの表題",
            }) as HTMLInputElement
        ).value,
    ).toBe("テストのノート（写し）");
});

it("閉じて開き直すと、最初の面と既定の選び方に戻る", async () => {
    renderDialog();
    let dialog = getDialog();
    fireEvent.click(within(dialog).getByRole("radio", { name: /この局面だけ/ }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "棋譜・局面を読む" }));
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "新しい研究ノート" })).toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "新しいノート" }));
    dialog = getDialog();
    expect(
        within(dialog).getByRole("tab", { name: "いまのノートから" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(
        (
            within(dialog).getByRole("radio", {
                name: /開始局面からこの局面まで/,
            }) as HTMLInputElement
        ).checked,
    ).toBe(true);
});

it("左右の矢印キーで面を移る", () => {
    renderDialog();
    const dialog = getDialog();
    const first = within(dialog).getByRole("tab", { name: "いまのノートから" });
    fireEvent.keyDown(first, { key: "ArrowRight" });
    const second = within(dialog).getByRole("tab", { name: "棋譜・局面を読む" });
    expect(second.getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(second);
});

it("長い表題でも、範囲の印は切り詰めで落とさない", async () => {
    const { doc } = createTestStudy();
    const long = "長".repeat(STUDY_LIMITS.titleLength);
    const onCreateFromNote = vi.fn(async (_doc: StudyDocument) => {});
    renderDialog({ doc: { ...doc, title: long }, onCreateFromNote, onImport: vi.fn() });
    const dialog = getDialog();
    fireEvent.click(within(dialog).getByRole("radio", { name: /ノートまるごと/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "ノートを作る" }));
    await waitFor(() => expect(onCreateFromNote).toHaveBeenCalledTimes(1));
    const title = onCreateFromNote.mock.calls[0][0].title;
    expect(title.endsWith("（写し）")).toBe(true);
    expect(Array.from(title)).toHaveLength(STUDY_LIMITS.titleLength);
});

it("作っている間に閉じて開き直しても、保存が終わるまでは別のノートを作らせない", async () => {
    let finish: () => void = () => {};
    const onCreateFromNote = vi.fn(
        () =>
            new Promise<void>((resolve) => {
                finish = resolve;
            }),
    );
    const onImport = vi.fn(async () => {});
    renderDialog({ onCreateFromNote, onImport });
    let dialog = getDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: "ノートを作る" }));
    await waitFor(() => expect(onCreateFromNote).toHaveBeenCalledTimes(1));

    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "新しい研究ノート" })).toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "新しいノート" }));
    dialog = getDialog();
    expect(
        within(dialog).getByRole<HTMLButtonElement>("button", { name: "作成中…" }).disabled,
    ).toBe(true);
    expect(
        within(dialog).getByRole<HTMLButtonElement>("tab", { name: "棋譜・局面を読む" }).disabled,
    ).toBe(true);
    await act(async () => finish());
    expect(
        within(dialog).getByRole<HTMLButtonElement>("button", { name: "ノートを作る" }).disabled,
    ).toBe(false);
    expect(onImport).not.toHaveBeenCalled();
});

it("閉じて開き直したあとに作れなかったときも、理由を出す", async () => {
    let fail: (error: Error) => void = () => {};
    const onCreateFromNote = vi.fn(
        () =>
            new Promise<void>((_resolve, reject) => {
                fail = reject;
            }),
    );
    renderDialog({ onCreateFromNote, onImport: vi.fn() });
    let dialog = getDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: "ノートを作る" }));
    await waitFor(() => expect(onCreateFromNote).toHaveBeenCalledTimes(1));
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "新しい研究ノート" })).toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "新しいノート" }));
    dialog = getDialog();
    await act(async () => fail(new Error("保存できませんでした")));
    expect((await within(dialog).findByRole("alert")).textContent).toBe("保存できませんでした");
});

it("棋譜から作るのを閉じて開き直したあとに失敗しても、取り込みの面に理由を出す", async () => {
    let fail: (error: Error) => void = () => {};
    const onImport = vi.fn(
        () =>
            new Promise<void>((_resolve, reject) => {
                fail = reject;
            }),
    );
    renderDialog({ onCreateFromNote: vi.fn(), onImport });
    let dialog = getDialog();
    fireEvent.click(within(dialog).getByRole("tab", { name: "棋譜・局面を読む" }));
    fireEvent.change(within(dialog).getByRole("textbox", { name: "棋譜のテキスト" }), {
        target: { value: "position startpos moves 7g7f" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "ノートを作る" }));
    await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "新しい研究ノート" })).toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "新しいノート" }));
    dialog = getDialog();
    await act(async () => fail(new Error("取り込めませんでした")));
    fireEvent.click(within(dialog).getByRole("tab", { name: "棋譜・局面を読む" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe("取り込めませんでした");
});
it("作れなかったら理由を出し、閉じない", async () => {
    renderDialog({
        onCreateFromNote: async () => {
            throw new Error("保存できませんでした");
        },
        onImport: vi.fn(),
    });
    const dialog = getDialog();
    fireEvent.click(within(dialog).getByRole("button", { name: "ノートを作る" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe("保存できませんでした");
    expect(screen.getByRole("dialog", { name: "新しい研究ノート" })).toBeTruthy();
});

it("「棋譜・局面を読む」で貼り付けた棋譜からも作れる", async () => {
    const onImport = vi.fn(async () => {});
    renderDialog({ onCreateFromNote: vi.fn(), onImport });
    const dialog = getDialog();
    fireEvent.click(within(dialog).getByRole("tab", { name: "棋譜・局面を読む" }));
    fireEvent.change(within(dialog).getByRole("textbox", { name: "棋譜のテキスト" }), {
        target: { value: "position startpos moves 7g7f" },
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "ノートを作る" }));
    await waitFor(() => expect(onImport).toHaveBeenCalledTimes(1));
    expect(onImport.mock.calls[0]).toEqual([
        expect.objectContaining({ kind: "moves", moves: ["7g7f"] }),
        { shouldOpen: expect.any(Function) },
    ]);
});

it("面を移っても入れた内容が残り、見えていない面は操作できない", () => {
    renderDialog({}, 1);
    const dialog = getDialog();
    const panels = () => within(dialog).getAllByRole("tabpanel", { hidden: true });
    fireEvent.click(within(dialog).getByRole("radio", { name: /この局面だけ/ }));
    fireEvent.click(within(dialog).getByRole("tab", { name: "棋譜・局面を読む" }));
    expect(panels().map((panel) => panel.hasAttribute("inert"))).toEqual([true, false]);
    fireEvent.change(within(dialog).getByRole("textbox", { name: "棋譜のテキスト" }), {
        target: { value: "V2.2" },
    });
    fireEvent.click(within(dialog).getByRole("tab", { name: "いまのノートから" }));
    expect(panels().map((panel) => panel.hasAttribute("inert"))).toEqual([false, true]);
    expect(
        within(dialog).getByRole<HTMLInputElement>("radio", { name: /この局面だけ/ }).checked,
    ).toBe(true);
    fireEvent.click(within(dialog).getByRole("tab", { name: "棋譜・局面を読む" }));
    expect(
        within(dialog).getByRole<HTMLTextAreaElement>("textbox", { name: "棋譜のテキスト" }).value,
    ).toBe("V2.2");
});

it("変化が先にだけある棋譜では、手前に無いことと、入れない選び方を言い分ける", () => {
    const { doc, ids } = createTestStudy();
    renderDialog(
        { doc: applyStudyOps(doc, [{ type: "addMoves", parentId: ids[2], moves: ["9g9f"] }]) },
        1,
    );
    const dialog = getDialog();
    const summary = () =>
        within(dialog).getByText(/この局面より手前に変化は|変化は入れない/, {
            selector: ".sr-only",
            exact: false,
        }).textContent;
    expect(summary()).toContain("この局面より手前に変化はありません");
    fireEvent.click(within(dialog).getByRole("checkbox", { name: /変化も入れる/ }));
    expect(summary()).toContain("変化は入れない");
    expect(summary()).not.toContain("変化はありません");
});

it("局面を並べる入口は、移り先があるときだけ出し、取り込み中は押せない", () => {
    const { doc, ids } = createTestStudy();
    const onSetUpPosition = vi.fn();
    const props = {
        open: true,
        doc,
        nodeId: ids[0],
        line: ids,
        positionTitle: "開始局面",
        onOpenChange: vi.fn(),
        onCreateFromNote: vi.fn(),
        onImport: vi.fn(() => new Promise<void>(() => {})),
    };
    const view = render(<StudyNewNoteDialog {...props} />);
    fireEvent.click(screen.getByRole("tab", { name: "棋譜・局面を読む" }));
    expect(screen.queryByRole("button", { name: "局面を並べて作る" })).toBeNull();

    view.rerender(<StudyNewNoteDialog {...props} onSetUpPosition={onSetUpPosition} />);
    const entry = screen.getByRole<HTMLButtonElement>("button", { name: "局面を並べて作る" });
    fireEvent.click(entry);
    expect(onSetUpPosition).toHaveBeenCalledOnce();
    fireEvent.change(screen.getByRole("textbox", { name: "棋譜のテキスト" }), {
        target: { value: "V2.2\nPI\n+\n+7776FU\n" },
    });
    fireEvent.click(screen.getByRole("button", { name: "ノートを作る" }));
    expect(entry.disabled).toBe(true);
});
