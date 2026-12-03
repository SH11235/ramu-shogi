import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ConfirmButton } from "./PlayControls";

describe("ConfirmButton", () => {
    it("確認を開いたまま外されたら、閉じたと知らせる", () => {
        const onOpenChange = vi.fn();
        const { unmount } = render(
            <ConfirmButton
                label="対局をやめる"
                title="対局をやめますか？"
                description="設定の画面に戻ります。"
                actionLabel="やめる"
                onConfirm={vi.fn()}
                onOpenChange={onOpenChange}
            />,
        );
        fireEvent.click(screen.getByRole("button", { name: "対局をやめる" }));
        expect(screen.getByRole("alertdialog")).toBeTruthy();
        expect(onOpenChange).toHaveBeenLastCalledWith(true);
        unmount();
        expect(onOpenChange).toHaveBeenLastCalledWith(false);
    });
});
