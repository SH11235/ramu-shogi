import { render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
    Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
}));
vi.mock("./NavDrawer", () => ({ NavDrawer: () => null }));
vi.mock("./HeaderNav", () => ({ HeaderNav: () => <nav aria-label="header-nav" /> }));

const { PageLoading } = await import("./PageLoading");

describe("PageLoading", () => {
    it("開く画面のヘッダーと見出しを出し、本文の位置で待っていることを知らせる", () => {
        render(
            <PageLoading
                items={[{ label: "ラム将棋", to: "/" }, { label: "マイ棋譜" }]}
                heading="マイ棋譜"
                message="読み込み中..."
            />,
        );
        expect(screen.getByRole("navigation", { name: "header-nav" })).toBeTruthy();
        expect(screen.getByRole("heading", { level: 1, name: "マイ棋譜" })).toBeTruthy();
        expect(screen.getByRole("status").textContent).toBe("読み込み中...");
        expect(document.title).toBe("マイ棋譜 | ラム将棋");
    });
});
