import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { SettingsSyncNotice, SettingsSyncProvider } from "./SettingsSyncNotice";

describe("SettingsSyncNotice", () => {
    it("同期が止まったら読み上げて印を出し、確かめている間も理由と焦点を残す", () => {
        const retrySync = vi.fn();
        const notice = (syncError: string | null, isRechecking = false) => (
            <SettingsSyncProvider
                syncError={syncError}
                isRechecking={isRechecking}
                retrySync={retrySync}
            >
                <SettingsSyncNotice />
            </SettingsSyncProvider>
        );
        const { rerender } = render(notice(null));
        expect(screen.queryByRole("alert")).toBeNull();
        expect(screen.queryByRole("button")).toBeNull();

        rerender(notice("同期を停止しました"));
        expect(screen.getByRole("alert").textContent).toBe("同期を停止しました");
        fireEvent.click(screen.getByRole("button", { name: "同期エラー" }));
        const retry = screen.getByRole("button", { name: "再確認" });
        retry.focus();
        fireEvent.click(retry);
        expect(retrySync).toHaveBeenCalledTimes(1);

        rerender(notice("同期を停止しました", true));
        expect(screen.getByRole("dialog").textContent).toContain("同期を停止しました");
        expect(screen.queryByRole("alert")).toBeNull();
        expect(retry.textContent).toBe("確認中...");
        fireEvent.click(retry);
        expect(retrySync).toHaveBeenCalledTimes(1);

        rerender(notice("同期を停止しました"));
        expect(screen.getByRole("alert").textContent).toBe("同期を停止しました");
        expect(document.activeElement).toBe(retry);
        fireEvent.click(retry);
        expect(retrySync).toHaveBeenCalledTimes(2);

        rerender(notice(null));
        expect(screen.queryByRole("dialog")).toBeNull();
    });
});
