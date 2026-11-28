import { fireEvent, render, screen, within } from "@testing-library/react";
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
    fireEvent.click(screen.getByRole("button", { name: "ノートを作る" }));
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("tab", { name: "いまのノートから" }));
    fireEvent.click(screen.getByRole("button", { name: "ノートを作る" }));
    expect(props.onCreateFromNote).toHaveBeenCalledTimes(1);

    view.rerender(<StudyNewNoteDialog open={false} {...props} />);
    view.rerender(<StudyNewNoteDialog open {...props} />);
    const panel = within(screen.getByRole("tabpanel", { name: "いまのノートから" }));
    expect(panel.getByRole<HTMLButtonElement>("button", { name: "作成中…" }).disabled).toBe(true);
    finish();
    await panel.findByRole("button", { name: "ノートを作る" });
});
