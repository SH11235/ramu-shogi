import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { KifuKeyboardHelpButton } from "./KifuKeyboardHelp";

const title = "キーボード操作";
const trigger = () => screen.getByRole("button", { name: title });
const dialog = () => screen.queryByRole("dialog", { name: title });

describe("棋譜のキーボード操作の案内", () => {
    it("フォーカスがある案内ボタンでだけ ? を受け付け、Esc で元に戻す", async () => {
        render(
            <>
                <input aria-label="コメント" />
                <button type="button">次の手</button>
                <KifuKeyboardHelpButton />
            </>,
        );
        const next = screen.getByRole("button", { name: "次の手" });
        next.focus();
        fireEvent.keyDown(next, { key: "?" });
        expect(dialog()).toBeNull();
        const input = screen.getByRole("textbox", { name: "コメント" });
        input.focus();
        fireEvent.keyDown(input, { key: "?" });
        expect(dialog()).toBeNull();

        const button = trigger();
        button.focus();
        fireEvent.keyDown(button, { key: "?", shiftKey: true });
        expect(dialog()).not.toBeNull();
        expect(screen.getAllByRole("term")).toHaveLength(4);
        fireEvent.keyDown(screen.getByRole("button", { name: "閉じる" }), { key: "Escape" });
        await waitFor(() => expect(dialog()).toBeNull());
        await waitFor(() => expect(document.activeElement).toBe(button));
    });

    it("修飾キー、繰り返し、IME 変換中、処理済みの入力では開かない", () => {
        render(<KifuKeyboardHelpButton />);
        const button = trigger();
        button.focus();
        for (const flag of ["ctrlKey", "altKey", "metaKey", "repeat", "isComposing"]) {
            fireEvent.keyDown(button, { key: "?", [flag]: true });
            expect(dialog()).toBeNull();
        }
        const handled = new KeyboardEvent("keydown", {
            key: "?",
            bubbles: true,
            cancelable: true,
        });
        handled.preventDefault();
        act(() => {
            button.dispatchEvent(handled);
        });
        expect(dialog()).toBeNull();
    });
});
