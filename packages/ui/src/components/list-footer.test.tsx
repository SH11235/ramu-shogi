import { fireEvent, render, screen } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { ListMoreButton } from "./list-footer";

it("続きを読み込んでいる間も、失敗した後も、押したボタンにフォーカスが残る", () => {
    const onLoadMore = vi.fn();
    const props = { hasMore: true, isLoading: false, failed: false, onLoadMore };
    const { rerender } = render(<ListMoreButton {...props} />);
    const button = screen.getByRole("button", { name: "もっと見る" });
    button.focus();
    fireEvent.click(button);

    rerender(<ListMoreButton {...props} isLoading />);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    expect(onLoadMore).toHaveBeenCalledTimes(1);

    rerender(<ListMoreButton {...props} failed />);
    expect(screen.getByRole("button", { name: "再試行" })).toBe(button);
    expect(document.activeElement).toBe(button);
});
