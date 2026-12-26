import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BookNotice } from "./BookNotice";
import { useNoticeSpace } from "./noticeSpace";

const Space = () => <output>{useNoticeSpace()}</output>;

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
});
it("再描画で延ばさず3秒で閉じる", () => {
    vi.useFakeTimers();
    const done = vi.fn();
    const v = render(<BookNotice message="完了" onDismiss={() => done()} />);
    vi.advanceTimersByTime(2999);
    v.rerender(<BookNotice message="完了" onDismiss={done} />);
    expect(done).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(done).toHaveBeenCalledOnce();
});
it("取り消しと、閉じるまで残る知らせ", () => {
    vi.useFakeTimers();
    const onUndo = vi.fn(),
        onDismiss = vi.fn();
    const v = render(
        <BookNotice
            message="解除"
            onDismiss={onDismiss}
            action={{ label: "元に戻す", onSelect: onUndo }}
        />,
    );
    fireEvent.click(v.getByText("元に戻す"));
    expect(onUndo).toHaveBeenCalledOnce();
    v.rerender(<BookNotice message="失敗" onDismiss={onDismiss} persistent />);
    vi.advanceTimersByTime(4000);
    expect(onDismiss).toHaveBeenCalledOnce();
    expect(v.getByRole("status").textContent).toContain("失敗");
    fireEvent.click(v.getByLabelText("閉じる"));
    expect(onDismiss).toHaveBeenCalledTimes(2);
});
it("押すまで残る知らせだけ、画面の下端から隠している高さを伝える", () => {
    const top = window.innerHeight - 72;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ top } as DOMRect);
    const show = (persistent: boolean) => (
        <>
            <Space />
            <BookNotice message="失敗" onDismiss={() => undefined} persistent={persistent} />
        </>
    );
    const space = () => document.querySelector("output")?.textContent;
    const { rerender } = render(show(false));
    expect(space()).toBe("0");
    rerender(show(true));
    expect(space()).toBe("72");
    rerender(<Space />);
    expect(space()).toBe("0");
});
