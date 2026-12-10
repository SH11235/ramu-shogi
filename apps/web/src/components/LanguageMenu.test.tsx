import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const chooseLocale = vi.fn();
vi.mock("../platform/locale", () => ({ chooseLocale }));

const { LanguageMenu } = await import("./LanguageMenu");

describe("LanguageMenu", () => {
    it("今の言語の名前と Language を持つボタンから 4 言語を選べ、選んだ言語を渡して閉じる", async () => {
        render(<LanguageMenu />);
        fireEvent.click(screen.getByRole("button", { name: "日本語 (言語 / Language)" }));
        expect(await screen.findByRole("dialog", { name: "言語 / Language" })).toBeTruthy();
        const current = screen.getByRole("button", { name: "日本語" });
        expect(current.getAttribute("aria-pressed")).toBe("true");
        for (const name of ["English", "简体中文", "繁體中文"]) {
            expect(screen.getByRole("button", { name })).toBeTruthy();
        }

        fireEvent.click(screen.getByRole("button", { name: "繁體中文" }));
        expect(chooseLocale).toHaveBeenCalledWith("zh-TW");
        expect(screen.queryByRole("dialog")).toBeNull();
    });
});
