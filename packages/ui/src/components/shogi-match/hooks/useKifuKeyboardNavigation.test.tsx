import { cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useKifuKeyboardNavigation } from "./useKifuKeyboardNavigation";

afterEach(cleanup);

function renderNavigation() {
    const containerRef = { current: document.createElement("div") };
    const handlers = {
        onForward: vi.fn(),
        onBack: vi.fn(),
        onToStart: vi.fn(),
        onToEnd: vi.fn(),
    };
    const hook = renderHook(() => useKifuKeyboardNavigation({ ...handlers, containerRef }));
    return { ...hook, ...handlers, containerRef };
}

it("ダイアログの中と外から届いたキーは盤を動かさず、閉じると再び手を送る", () => {
    const { onToEnd } = renderNavigation();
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

it("ブラウザーのショートカットや変換中のキーは棋譜に渡さない", () => {
    const { onBack } = renderNavigation();
    for (const flag of ["altKey", "ctrlKey", "metaKey", "shiftKey", "isComposing"]) {
        expect(fireEvent.keyDown(document.body, { key: "ArrowLeft", [flag]: true })).toBe(true);
    }
    expect(onBack).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(document.body, { key: "ArrowLeft" })).toBe(false);
    expect(onBack).toHaveBeenCalledOnce();
});

it("盤の上での拡大・横スクロールはブラウザーに任せ、縦のホイールだけで手を送る", () => {
    const { containerRef, onForward } = renderNavigation();
    const board = containerRef.current;
    for (const flag of ["ctrlKey", "shiftKey"]) {
        const event = new WheelEvent("wheel", { deltaY: 10, cancelable: true });
        // happy-dom の WheelEvent は初期化時に修飾キーを受け取らない。
        Object.defineProperty(event, flag, { value: true });
        expect(fireEvent(board, event)).toBe(true);
    }
    expect(fireEvent.wheel(board, { deltaY: 10, deltaX: 20 })).toBe(true);
    expect(onForward).not.toHaveBeenCalled();
    expect(fireEvent.wheel(board, { deltaY: 10 })).toBe(false);
    expect(onForward).toHaveBeenCalledOnce();
});

it("画面幅で盤が差し替わった後は新しい盤だけでホイール送りが効く", () => {
    const { containerRef, onBack, rerender, unmount } = renderNavigation();
    const before = containerRef.current;
    const after = document.createElement("div");
    containerRef.current = after;
    rerender();
    fireEvent.wheel(before, { deltaY: -10 });
    expect(onBack).not.toHaveBeenCalled();
    fireEvent.wheel(after, { deltaY: -10 });
    expect(onBack).toHaveBeenCalledOnce();
    unmount();
    fireEvent.wheel(after, { deltaY: -10 });
    expect(onBack).toHaveBeenCalledOnce();
});
