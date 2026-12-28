import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AboutDialog } from "./AboutDialog";

describe("AboutDialog", () => {
    describe("表示", () => {
        it("open=true の場合、ダイアログが表示される", () => {
            render(<AboutDialog open={true} onOpenChange={vi.fn()} />);

            const dialog = within(screen.getByRole("dialog", { name: "このアプリについて" }));
            expect(dialog.getByRole("heading", { name: "Ramu Shogi" })).toBeTruthy();
            for (const [name, href] of [
                ["ソースコード (GitHub)", "https://github.com/SH11235/ramu-shogi"],
                ["ライセンス全文 (GPL-3.0)", "https://www.gnu.org/licenses/gpl-3.0.html"],
                ["Shogi Images", "https://sunfish-shogi.github.io/shogi-images"],
                ["sunfish-shogi (GitHub)", "https://github.com/sunfish-shogi"],
                ["CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/"],
            ]) {
                const link = dialog.getByRole("link", { name });
                expect(link.getAttribute("href")).toBe(href);
                expect(link.getAttribute("target")).toBe("_blank");
                expect(link.getAttribute("rel")).toBe("noopener noreferrer");
            }
        });

        it("open=false の場合、ダイアログが表示されない", () => {
            render(<AboutDialog open={false} onOpenChange={vi.fn()} />);

            expect(screen.queryByText("このアプリについて")).toBeNull();
        });
    });

    describe("閉じる動作", () => {
        it("閉じるボタンをクリックすると onOpenChange が呼ばれる", () => {
            const onOpenChange = vi.fn();
            render(<AboutDialog open={true} onOpenChange={onOpenChange} />);

            const closeButton = screen.getByLabelText("閉じる");
            fireEvent.click(closeButton);

            expect(onOpenChange).toHaveBeenCalledWith(false);
        });
    });
});
