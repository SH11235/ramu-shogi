import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StudyCommentBox } from "./StudyCommentBox";

function renderWithPendingSave() {
    let settle: (saved: boolean) => void = () => {};
    const onChange = vi.fn(
        () =>
            new Promise<boolean>((resolve) => {
                settle = resolve;
            }),
    );
    const onDone = vi.fn();
    const view = render(<StudyCommentBox value="" onChange={onChange} onDone={onDone} />);
    fireEvent.change(screen.getByRole("textbox", { name: "コメント" }), {
        target: { value: "ここが分岐点" },
    });
    return { onChange, onDone, settle: (saved: boolean) => settle(saved), unmount: view.unmount };
}

describe("StudyCommentBox の「完了」", () => {
    it("保存の結果を待ち、保存できてから閉じる", async () => {
        const { onChange, onDone, settle } = renderWithPendingSave();
        fireEvent.click(screen.getByRole("button", { name: "完了" }));
        expect(onChange).toHaveBeenCalledWith("ここが分岐点");
        expect(onDone).not.toHaveBeenCalled();
        expect(
            (screen.getByRole("button", { name: "保存しています…" }) as HTMLButtonElement).disabled,
        ).toBe(true);

        await act(async () => settle(true));
        expect(onDone).toHaveBeenCalledTimes(1);
    });

    it("保存できなかったら閉じず、保存できなかったことを出す", async () => {
        const { onDone, settle } = renderWithPendingSave();
        fireEvent.click(screen.getByRole("button", { name: "完了" }));

        await act(async () => settle(false));
        expect(onDone).not.toHaveBeenCalled();
        expect(screen.getByText("保存できませんでした")).toBeTruthy();
        expect(screen.getByRole("button", { name: "完了" })).toBeTruthy();
    });

    it("保存できなかった後にもう一度閉じようとしたら、書きかけを残して閉じる", async () => {
        const { onDone, settle } = renderWithPendingSave();
        fireEvent.click(screen.getByRole("button", { name: "完了" }));
        await act(async () => settle(false));
        fireEvent.click(screen.getByRole("button", { name: "完了" }));
        await act(async () => settle(false));
        expect(onDone).toHaveBeenCalledTimes(1);
    });

    it("長すぎて保存できない書きかけは、保存せずに閉じる", () => {
        const { onChange, onDone } = renderWithPendingSave();
        fireEvent.change(screen.getByRole("textbox", { name: "コメント" }), {
            target: { value: "あ".repeat(2000) },
        });
        fireEvent.click(screen.getByRole("button", { name: "完了" }));
        expect(onDone).toHaveBeenCalledTimes(1);
        expect(onChange).not.toHaveBeenCalled();
    });

    it("入力欄の Esc は「完了」と同じ。変換の取り消しに使った Esc では閉じない", async () => {
        const { onChange, onDone, settle } = renderWithPendingSave();
        const input = screen.getByRole("textbox", { name: "コメント" });
        fireEvent.keyDown(input, { key: "Escape", isComposing: true });
        expect(onChange).not.toHaveBeenCalled();
        fireEvent.keyDown(input, { key: "Escape" });
        expect(onChange).toHaveBeenCalledWith("ここが分岐点");
        await act(async () => settle(true));
        expect(onDone).toHaveBeenCalledTimes(1);
    });

    it("保存を待っている間は書き換えられない", () => {
        renderWithPendingSave();
        fireEvent.click(screen.getByRole("button", { name: "完了" }));
        expect(
            (screen.getByRole("textbox", { name: "コメント" }) as HTMLTextAreaElement).readOnly,
        ).toBe(true);
    });

    it("保存を待っている間に欄が消えたら、保存が済んでも閉じる処理をしない", async () => {
        const { onDone, settle, unmount } = renderWithPendingSave();
        fireEvent.click(screen.getByRole("button", { name: "完了" }));
        unmount();
        await act(async () => settle(true));
        expect(onDone).not.toHaveBeenCalled();
    });
});
describe("コメントの下書きと保存済みのコメント", () => {
    beforeEach(() => {
        vi.useFakeTimers({ shouldAdvanceTime: true });
    });
    afterEach(() => {
        vi.useRealTimers();
    });
    const comment = () => screen.getByRole<HTMLTextAreaElement>("textbox", { name: "コメント" });
    /** 選択を待っている欄（選ぶボタンは見出しの行、保存されているコメントはその下にある）。 */
    const prompt = () => {
        const actions = screen.getByRole("group", { name: "書きかけの扱い" });
        return actions.closest("section") as HTMLElement;
    };
    const queryPrompt = () => screen.queryByRole("group", { name: "書きかけの扱い" });
    const advanceAutosave = () => act(() => vi.advanceTimersByTimeAsync(700));
    function renderComment(
        value = "",
        initialDraft?: { text: string; base?: string },
        confirmed = true,
        disabled = false,
    ) {
        const onChange = vi.fn((saved: string) => update(saved));
        const onDraft = vi.fn();
        const box = () => (
            <StudyCommentBox
                value={value}
                initialDraft={initialDraft && { ...initialDraft, fromStorage: true }}
                onChange={onChange}
                onDraftChange={onDraft}
                baseConfirmed={confirmed}
                disabled={disabled}
            />
        );
        const view = render(box());
        const update = (saved: string, baseConfirmed = confirmed, locked = disabled) => {
            value = saved;
            confirmed = baseConfirmed;
            disabled = locked;
            view.rerender(box());
        };
        return { onChange, onDraft, update };
    }
    it("打った分をすぐ消して保存済みに戻したら、途中の書きかけを残さない", () => {
        const { onDraft } = renderComment();

        fireEvent.change(comment(), { target: { value: "けす" } });
        fireEvent.change(comment(), { target: { value: "け" } });
        expect(onDraft).toHaveBeenLastCalledWith({ type: "set", text: "け", base: "" });
        fireEvent.change(comment(), { target: { value: "" } });

        expect(onDraft).toHaveBeenLastCalledWith({ type: "clear", savedText: null });
    });
    it("保存済みと同じ下書きは消すだけにし、あとから取り込んだコメントを上書きしない", async () => {
        const { onDraft, onChange, update } = renderComment("コメント A", {
            text: "コメント A",
            base: "",
        });

        expect(onDraft).toHaveBeenLastCalledWith({
            type: "clear",
            savedText: "コメント A",
        });

        update("コメント B");
        expect(comment().value).toBe("コメント B");
        await advanceAutosave();

        expect(onChange).not.toHaveBeenCalled();
        expect(comment().value).toBe("コメント B");
        expect(
            onDraft.mock.calls.some(([change]) => (change as { type: string }).type === "set"),
        ).toBe(false);
    });
    it("書きかけを捨てると、保存済みのコメントに戻り、書きかけだけが消える", () => {
        const { onDraft, onChange } = renderComment("コメント B", { text: "書きかけ A" });

        fireEvent.click(within(prompt()).getByRole("button", { name: "捨てる" }));

        expect(comment().value).toBe("コメント B");
        expect(queryPrompt()).toBeNull();
        expect(onDraft).toHaveBeenLastCalledWith({ type: "clear", savedText: null });
        expect(onChange).not.toHaveBeenCalled();
    });
    it("入力中に別の画面が同じ手を保存したら、入力を妨げず、次の自動保存の前に選ばせる（黙って上書きしない）", async () => {
        const { onChange, update } = renderComment();
        fireEvent.focus(comment());
        fireEvent.change(comment(), { target: { value: "入力中" } });

        update("別の画面のコメント");
        expect(comment().value).toBe("入力中");
        expect(prompt().textContent).toContain("別の画面のコメント");

        fireEvent.change(comment(), { target: { value: "入力中の続き" } });
        expect(comment().value).toBe("入力中の続き");
        await advanceAutosave();
        fireEvent.blur(comment());
        expect(onChange).not.toHaveBeenCalled();
        expect(queryPrompt()).toBeTruthy();

        fireEvent.click(within(prompt()).getByRole("button", { name: "書きかけを使う" }));
        expect(onChange).toHaveBeenCalledWith("入力中の続き");
        expect(queryPrompt()).toBeNull();
    });

    it("保存結果が届く前に再描画しても入力を戻さず、その後の別の画面の変更は選ばせる", async () => {
        const onChange = vi.fn();
        const view = render(<StudyCommentBox value="元" onChange={onChange} />);
        fireEvent.change(comment(), { target: { value: "保存した入力" } });
        await advanceAutosave();
        expect(onChange).toHaveBeenCalledWith("保存した入力");

        view.rerender(<StudyCommentBox value="元" onChange={onChange} />);
        expect(comment().value).toBe("保存した入力");
        expect(queryPrompt()).toBeNull();

        fireEvent.change(comment(), { target: { value: "続き" } });
        view.rerender(<StudyCommentBox value="別の画面の入力" onChange={onChange} />);
        await advanceAutosave();
        expect(comment().value).toBe("続き");
        expect(prompt().textContent).toContain("別の画面の入力");
        expect(onChange).toHaveBeenCalledTimes(1);
    });

    it("自動保存のあとに別の画面の保存が届いた場合は、書きかけが無いので、そのまま取り込む", async () => {
        const { onChange, update } = renderComment();
        fireEvent.focus(comment());
        fireEvent.change(comment(), { target: { value: "入力" } });
        await advanceAutosave();
        expect(onChange).toHaveBeenCalledWith("入力");

        update("別の画面のコメント");

        expect(comment().value).toBe("別の画面のコメント");
        expect(queryPrompt()).toBeNull();
    });

    it("書きかけと同じ内容を別の画面が保存したら、書きかけを消すだけで、帯は出さない", () => {
        const { onChange, onDraft, update } = renderComment();
        fireEvent.focus(comment());
        fireEvent.change(comment(), { target: { value: "同じ内容" } });

        update("同じ内容");

        expect(comment().value).toBe("同じ内容");
        expect(queryPrompt()).toBeNull();
        expect(onDraft).toHaveBeenLastCalledWith({
            type: "clear",
            savedText: "同じ内容",
        });
        fireEvent.blur(comment());
        expect(onChange).not.toHaveBeenCalled();
    });
    it("取得が遅い場合: 取り込みが済むまで自動では保存せず、別の端末のコメント C を取り込んだら、上書きせず選ばせる", async () => {
        const { onChange, onDraft, update } = renderComment(
            "コメント A",
            { text: "書きかけ B", base: "コメント A" },
            false,
        );

        expect(comment().value).toBe("書きかけ B");
        expect(screen.getByText(/最新のコメントを確認しています/)).toBeTruthy();
        await advanceAutosave();
        fireEvent.blur(comment());
        expect(onChange).not.toHaveBeenCalled();

        update("コメント C");
        update("コメント C", true);

        expect(comment().value).toBe("書きかけ B");
        expect(prompt().textContent).toContain("以前の書きかけがあります");
        expect(prompt().textContent).toContain("コメント C");
        expect(onDraft).not.toHaveBeenCalledWith(expect.objectContaining({ type: "clear" }));
        await advanceAutosave();
        expect(onChange).not.toHaveBeenCalled();

        fireEvent.click(within(prompt()).getByRole("button", { name: "書きかけを使う" }));
        expect(onChange).toHaveBeenCalledWith("書きかけ B");
    });

    it("取得がすぐ返る場合: 取り込みと「確かめられた」が自動保存より先に同時に届いても、書きかけを黙って捨てず、選ばせる", async () => {
        const { onChange, onDraft, update } = renderComment(
            "コメント A",
            { text: "書きかけ B", base: "コメント A" },
            false,
        );

        update("コメント C", true);

        expect(comment().value).toBe("書きかけ B");
        expect(prompt().textContent).toContain("コメント C");
        expect(onDraft).not.toHaveBeenCalledWith(expect.objectContaining({ type: "clear" }));
        await advanceAutosave();
        expect(onChange).not.toHaveBeenCalled();

        fireEvent.click(within(prompt()).getByRole("button", { name: "捨てる" }));
        expect(comment().value).toBe("コメント C");
        expect(onDraft).toHaveBeenLastCalledWith({ type: "clear", savedText: null });
        expect(onChange).not.toHaveBeenCalled();
    });

    it("ロックからの復帰（その場）: 復帰と取り込みがどの順で届いても、別の端末のコメントと書きかけの両方を残して選ばせる", async () => {
        const { onChange, onDraft, update } = renderComment(
            "コメント A",
            { text: "書きかけ B", base: "コメント A" },
            false,
            true,
        );
        expect(comment().value).toBe("書きかけ B");

        update("コメント A", false, false);
        await advanceAutosave();
        expect(onChange).not.toHaveBeenCalled();

        update("コメント C");
        update("コメント C", true);

        expect(comment().value).toBe("書きかけ B");
        expect(prompt().textContent).toContain("コメント C");
        expect(onDraft).not.toHaveBeenCalledWith(expect.objectContaining({ type: "clear" }));
        await advanceAutosave();
        expect(onChange).not.toHaveBeenCalled();
    });

    it("取り込みが済み、コメントが書き始めたときのままなら、これまでどおり自動で保存する", async () => {
        const { onChange, update } = renderComment(
            "コメント A",
            { text: "書きかけ B", base: "コメント A" },
            false,
        );
        await advanceAutosave();
        expect(onChange).not.toHaveBeenCalled();

        update("コメント A", true);

        expect(comment().value).toBe("書きかけ B");
        expect(screen.queryByText(/最新のコメントを確認しています/)).toBeNull();
        expect(queryPrompt()).toBeNull();
        await advanceAutosave();
        expect(onChange).toHaveBeenCalledWith("書きかけ B");
    });

    it("取り込めないままのときは保留し、利用者が「書きかけを使う」を選べば保存する", async () => {
        const { onChange } = renderComment(
            "コメント A",
            { text: "書きかけ B", base: "コメント A" },
            false,
        );
        await advanceAutosave();
        expect(onChange).not.toHaveBeenCalled();
        expect(comment().value).toBe("書きかけ B");

        fireEvent.click(screen.getByRole("button", { name: "書きかけを使う" }));

        expect(onChange).toHaveBeenCalledWith("書きかけ B");
    });

    it("取り込みの前に書き始めた入力も、最初の保存の前に、書き始めたときのコメントとの照合を通す", async () => {
        const { onChange, update } = renderComment("コメント A", undefined, false);
        fireEvent.change(comment(), { target: { value: "コメント A に書き足し" } });
        fireEvent.blur(comment());
        await advanceAutosave();
        expect(onChange).not.toHaveBeenCalled();

        update("コメント C");
        update("コメント C", true);

        expect(comment().value).toBe("コメント A に書き足し");
        expect(prompt().textContent).toContain("このコメントは別の画面で変更されました");
        expect(prompt().textContent).toContain("コメント C");
        await advanceAutosave();
        expect(onChange).not.toHaveBeenCalled();
    });
});
