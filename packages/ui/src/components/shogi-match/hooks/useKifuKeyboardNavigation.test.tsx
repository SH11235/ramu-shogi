import { cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useKifuKeyboardNavigation } from "./useKifuKeyboardNavigation";

afterEach(cleanup);

it("ダイアログの中と外から届いたキーは盤を動かさず、閉じると再び手を送る", () => {
    const onToEnd = vi.fn();
    renderHook(() =>
        useKifuKeyboardNavigation({
            onForward: vi.fn(),
            onBack: vi.fn(),
            onToStart: vi.fn(),
            onToEnd,
        }),
    );
    const modal = render(
        <div role="dialog" data-state="open" aria-label="対局情報">
            <button type="button">閉じる</button>
        </div>,
    );
    fireEvent.keyDown(modal.getByRole("button"), { key: "End" });
    fireEvent.keyDown(document.body, { key: "End" });
    expect(onToEnd).not.toHaveBeenCalled();
    modal.unmount();
    fireEvent.keyDown(document.body, { key: "End" });
    expect(onToEnd).toHaveBeenCalledOnce();
});
