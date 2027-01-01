import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { BottomSheet } from "./BottomSheet";

const sheet = (props: Partial<Parameters<typeof BottomSheet>[0]>) => (
    <BottomSheet open onOpenChange={() => {}} title="解析" {...props}>
        <p>中身</p>
    </BottomSheet>
);

describe("BottomSheet", () => {
    it("主な操作は、送る箱の外で「閉じる」と同じ段に並ぶ", () => {
        render(
            sheet({
                footer: <button type="button">始める</button>,
                footerNote: "いまの読みは止まります",
            }),
        );
        const start = screen.getByRole("button", { name: "始める" });
        const close = screen.getByRole("button", { name: "閉じる" });
        expect(start.parentElement).toBe(close.parentElement);
        expect(screen.getByText("中身").closest(".overflow-y-auto")).toBeTruthy();
        // 絶対配置の要素（sr-only の見出しなど）の基準が送る箱に無いと、シートの枠まで送れてしまう。
        expect(screen.getByText("中身").closest(".relative")?.matches(".overflow-y-auto")).toBe(
            true,
        );
        for (const fixed of [start, screen.getByText("いまの読みは止まります")]) {
            expect(fixed.closest(".overflow-y-auto")).toBeNull();
        }
    });

    it("主な操作が無ければ「閉じる」だけを全幅で出す", () => {
        render(sheet({ footer: undefined }));
        const row = screen.getByRole("button", { name: "閉じる" }).parentElement;
        expect(row?.children).toHaveLength(1);
        expect(row?.className).not.toContain("grid-cols-");
    });

    it("渡したクラスで高さの上限を変えられる", () => {
        render(sheet({ height: "full", className: "max-h-[480px]" }));
        const className = screen.getByRole("dialog").className;
        expect(className).toContain("max-h-[480px]");
        expect(className).not.toContain("max-h-[85vh]");
    });

    it("説明を渡すと、読み上げ用の説明としてシートに関連付ける", () => {
        render(
            <BottomSheet open onOpenChange={() => {}} title="解析の設定" description="設定の説明">
                <p>中身</p>
            </BottomSheet>,
        );

        const dialog = screen.getByRole("dialog", { name: "解析の設定" });
        expect(dialog.className).toContain("data-[state=open]:motion-reduce:animate-none");
        const describedBy = dialog.getAttribute("aria-describedby");
        expect(describedBy).toBeTruthy();
        expect(document.getElementById(describedBy ?? "")?.textContent).toBe("設定の説明");
    });

    it("説明を渡さなければ、これまでどおり関連付けない", () => {
        render(
            <BottomSheet open onOpenChange={() => {}} title="設定">
                <p>中身</p>
            </BottomSheet>,
        );

        expect(screen.getByRole("dialog", { name: "設定" }).hasAttribute("aria-describedby")).toBe(
            false,
        );
    });
});
