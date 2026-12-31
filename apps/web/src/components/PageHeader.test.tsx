import { fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
    Link: ({ to, title, children }: { to: string; title?: string; children: ReactNode }) => (
        <a href={to} title={title}>
            {children}
        </a>
    ),
}));
vi.mock("./NavDrawer", () => ({ NavDrawer: () => null }));

const { PageHeader } = await import("./PageHeader");

describe("PageHeader", () => {
    beforeEach(() => {
        document.title = "ラム将棋";
    });

    it("タブの名前を現在地にし、外したら元に戻す", () => {
        const { unmount } = render(
            <PageHeader
                items={[
                    { label: "ラム将棋", to: "/" },
                    { label: "オンライン対局", to: "/online" },
                    { label: "対局設定" },
                ]}
            />,
        );
        expect(document.title).toBe("対局設定 | ラム将棋");
        unmount();
        expect(document.title).toBe("ラム将棋");
    });

    it("狭い幅で出さない現在地があるときは、直上の 1 段だけを出し、全文を title に持つ", () => {
        render(
            <PageHeader
                items={[
                    { label: "ラム将棋", to: "/" },
                    { label: "オンライン対局", to: "/online" },
                    { label: "ルームが見つかりません", hideOnMobile: true },
                ]}
            />,
        );
        const wrapper = (text: string) => screen.getByText(text).closest("span.items-center");
        expect(wrapper("ラム将棋")?.className).toContain("hidden lg:flex");
        expect(wrapper("オンライン対局")?.className).toContain(" flex");
        expect(wrapper("オンライン対局")?.className).not.toContain("hidden lg:flex");
        expect(wrapper("ルームが見つかりません")?.className).toContain("hidden lg:flex");
        expect(screen.getByRole("link", { name: "オンライン対局" }).title).toBe("オンライン対局");
        expect(document.title).toBe("ルームが見つかりません | ラム将棋");
    });

    it("狭い幅では、現在地とその上の 2 段だけを出す", () => {
        render(
            <PageHeader
                items={[
                    { label: "ラム将棋", to: "/" },
                    { label: "観戦", to: "/rshogi-viewer" },
                    { label: "レーティング" },
                ]}
            />,
        );
        const wrapper = (text: string) => screen.getByText(text).closest("span.items-center");
        expect(wrapper("ラム将棋")?.className).toContain("hidden lg:flex");
        for (const text of ["観戦", "レーティング"]) {
            expect(wrapper(text)?.className).not.toContain("hidden lg:flex");
        }
    });

    it("トップではサイトの説明つきの名前にする", () => {
        render(<PageHeader items={[{ label: "ラム将棋" }]} />);
        expect(document.title).toBe("ラム将棋 - ブラウザで AI と指せる無料の将棋アプリ");
    });

    it("現在地が変わったらタブの名前も変える", () => {
        const { rerender } = render(<PageHeader items={[{ label: "研究ノート" }]} />);
        rerender(<PageHeader items={[{ label: "矢倉の研究" }]} />);
        expect(document.title).toBe("矢倉の研究 | ラム将棋");
    });

    it("現在地に操作があれば、押せるボタンにする", () => {
        const onClick = vi.fn();
        render(
            <PageHeader
                items={[
                    { label: "研究ノート", to: "/studies" },
                    { label: "矢倉の研究", action: { onClick, hint: "表題を変更" } },
                ]}
            />,
        );
        fireEvent.click(screen.getByRole("button", { name: "矢倉の研究（表題を変更）" }));
        expect(onClick).toHaveBeenCalledTimes(1);
    });
    it("現在地の表題を変えても操作のボタンを保つ", () => {
        const action = { onClick: vi.fn(), hint: "表題を変更" };
        const { rerender } = render(<PageHeader items={[{ label: "矢倉", action }]} />);
        const opener = screen.getByRole("button", { name: "矢倉（表題を変更）" });
        rerender(<PageHeader items={[{ label: "矢倉の終盤", action }]} />);
        expect(screen.getByRole("button", { name: "矢倉の終盤（表題を変更）" })).toBe(opener);
    });
});
