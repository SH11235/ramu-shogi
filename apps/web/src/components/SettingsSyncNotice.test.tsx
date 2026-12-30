import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SettingsSyncNotice, SettingsSyncProvider } from "./SettingsSyncNotice";

describe("SettingsSyncNotice", () => {
    it("同期が止まったら読み上げて印を出し、押すと理由と再確認を出す", () => {
        const retrySync = vi.fn();
        const notice = (syncError: string | null) => (
            <SettingsSyncProvider syncError={syncError} retrySync={retrySync}>
                <SettingsSyncNotice />
            </SettingsSyncProvider>
        );
        const { rerender } = render(notice(null));
        expect(screen.getByRole("alert").textContent).toBe("");
        expect(screen.queryByRole("button")).toBeNull();

        rerender(notice("同期を停止しました"));
        expect(screen.getByRole("alert").textContent).toBe("同期を停止しました");
        fireEvent.click(screen.getByRole("button", { name: "同期エラー" }));
        expect(screen.getByRole("dialog").textContent).toContain("同期を停止しました");
        fireEvent.click(screen.getByRole("button", { name: "再確認" }));
        expect(retrySync).toHaveBeenCalledTimes(1);

        rerender(notice(null));
        expect(screen.queryByRole("dialog")).toBeNull();
    });
});
