import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const switchLocale = vi.fn();
vi.mock("../platform/locale", () => ({ switchLocale }));

const { LanguageMenu } = await import("./LanguageMenu");

describe("LanguageMenu", () => {
    it("英語でも分かる名前のボタンから 4 言語を選べ、今と違う言語を押すと切り替える", async () => {
        render(<LanguageMenu />);
        fireEvent.click(screen.getByRole("button", { name: "言語 / Language" }));
        const current = await screen.findByRole("button", { name: "日本語" });
        expect(current.getAttribute("aria-pressed")).toBe("true");
        for (const name of ["English", "简体中文", "繁體中文"]) {
            expect(screen.getByRole("button", { name })).toBeTruthy();
        }

        fireEvent.click(current);
        expect(switchLocale).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("button", { name: "繁體中文" }));
        expect(switchLocale).toHaveBeenCalledWith("zh-TW");
    });
});
