import { createEvent, fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { TooltipProvider } from "../tooltip";
import { StudyWorkspaceHeader } from "./StudyWorkspaceHeader";

function renderHeader() {
    const onCommitTitle = vi.fn();
    render(
        <TooltipProvider>
            <StudyWorkspaceHeader
                title="元の表題"
                locked={false}
                readOnly={false}
                onCommitTitle={onCommitTitle}
                settingsSummary={{ aiName: "RAMU", threads: 4 }}
                onOpenSettings={() => {}}
                metaRow={null}
            />
        </TooltipProvider>,
    );
    const input = screen.getByRole("textbox", { name: "研究ノートの表題" }) as HTMLInputElement;
    const type = (value: string) => {
        input.focus();
        fireEvent.change(input, { target: { value } });
    };
    return { input, type, onCommitTitle };
}

it("Esc で書き換えをやめると保存せず元の表題に戻り、次の書き換えは保存する", () => {
    const { input, type, onCommitTitle } = renderHeader();
    type("途中まで書いた");
    fireEvent.keyDown(input, { key: "Escape" });
    expect(document.activeElement).not.toBe(input);
    expect(onCommitTitle).not.toHaveBeenCalled();
    expect(input.value).toBe("元の表題");

    type("書き直した");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onCommitTitle.mock.calls).toEqual([["書き直した"]]);
});

it("欄の外へ移ると 1 回だけ保存する", () => {
    const { input, type, onCommitTitle } = renderHeader();
    type("欄の外");
    input.blur();
    expect(onCommitTitle.mock.calls).toEqual([["欄の外"]]);
});

it("変換の取り消しに使った Esc では、書き換えをやめない", () => {
    const { input, type, onCommitTitle } = renderHeader();
    type("へんかんちゅう");
    const event = createEvent.keyDown(input, { key: "Escape", isComposing: true });
    fireEvent(input, event);
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe("へんかんちゅう");
    expect(onCommitTitle).not.toHaveBeenCalled();
});
