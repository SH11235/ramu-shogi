import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

let mockPathname = "/";

vi.mock("@tanstack/react-router", () => ({
    Link: ({
        to,
        children,
        onClick,
        className,
        "aria-current": ariaCurrent,
    }: {
        to: string;
        children: ReactNode;
        onClick?: () => void;
        className?: string;
        "aria-current"?: "page";
    }) => (
        <a href={to} onClick={onClick} className={className} aria-current={ariaCurrent}>
            {children}
        </a>
    ),
    useLocation: () => ({ pathname: mockPathname }),
}));

const chooseLocale = vi.fn();
vi.mock("../platform/locale", () => ({ chooseLocale }));

vi.mock("../hooks/useAuthSession", () => ({
    useAuthSession: () => ({
        session: { authenticated: false, user: null },
        sessionError: null,
        isLoadingSession: false,
        refreshSession: vi.fn(),
    }),
}));

const { NavDrawer, buildNavSections } = await import("./NavDrawer");
const { SettingsSyncProvider } = await import("./SettingsSyncNotice");

describe("NavDrawer", () => {
    beforeEach(() => {
        mockPathname = "/";
    });

    it("言語は今の言語の 1 行だけを出し、押すと 4 言語を開いて選べる", () => {
        render(<NavDrawer />);
        fireEvent.click(screen.getByRole("button", { name: "メニュー" }));

        const toggle = screen.getByRole("button", { name: /言語 \/ Language/ });
        expect(toggle.getAttribute("aria-expanded")).toBe("false");
        expect(screen.queryByRole("button", { name: "English" })).toBeNull();

        fireEvent.click(toggle);
        expect(toggle.getAttribute("aria-expanded")).toBe("true");
        expect(screen.getByRole("button", { name: "日本語" }).getAttribute("aria-pressed")).toBe(
            "true",
        );
        fireEvent.click(screen.getByRole("button", { name: "繁體中文" }));
        expect(chooseLocale).toHaveBeenCalledWith("zh-TW");
    });

    it("言語の一覧を開いて Esc を押すと、一覧だけを閉じる", async () => {
        render(<NavDrawer />);
        const trigger = screen.getByRole("button", { name: "メニュー" });
        fireEvent.click(trigger);
        const toggle = screen.getByRole("button", { name: /言語 \/ Language/ });
        fireEvent.click(toggle);

        fireEvent.keyDown(screen.getByRole("button", { name: "English" }), { key: "Escape" });
        await waitFor(() => expect(toggle.getAttribute("aria-expanded")).toBe("false"));
        expect(trigger.getAttribute("aria-expanded")).toBe("true");
    });

    it("見出しを省く画面では、同期エラーをメニューの中に出す", () => {
        const menu = (login?: { href: string; onNavigate: () => void }) => (
            <SettingsSyncProvider
                syncError="同期を停止しました"
                isRechecking={false}
                retrySync={() => {}}
            >
                <NavDrawer login={login} />
            </SettingsSyncProvider>
        );
        const view = render(menu());
        fireEvent.click(screen.getByRole("button", { name: "メニュー" }));
        expect(screen.queryByRole("button", { name: "同期エラー" })).toBeNull();

        view.rerender(menu({ href: "/auth", onNavigate: () => {} }));
        fireEvent.click(screen.getByRole("button", { name: "同期エラー" }));
        expect(screen.getByRole("dialog", { name: "同期エラー" }).textContent).toContain(
            "同期を停止しました",
        );
    });

    it("メニューに公開棋譜へのリンクを出さない", () => {
        render(<NavDrawer />);
        fireEvent.click(screen.getByRole("button", { name: "メニュー" }));

        expect(screen.getByRole("link", { name: "マイ棋譜" })).toBeTruthy();
        expect(screen.queryByRole("link", { name: "公開棋譜" })).toBeNull();
    });

    it("観戦ページと棋譜ページは「観戦」を現在地にし、レーティングはメニューに出さない", () => {
        const findViewerItem = (pathname: string) =>
            buildNavSections(pathname)
                .flatMap((section) => section.items)
                .find((item) => item.to === "/rshogi-viewer");
        expect(findViewerItem("/rshogi-viewer")?.active).toBe(true);
        expect(findViewerItem("/rshogi-viewer/live/test")?.active).toBe(true);
        expect(findViewerItem("/rshogi-viewer/some-game")?.active).toBe(true);
        expect(findViewerItem("/rshogi-viewer/players")?.active).toBe(false);
        expect(findViewerItem("/rshogi-viewer-other")?.active).toBe(false);
        // 進行中一覧ページは廃止したので、ナビに専用の項目は無い。
        expect(
            buildNavSections("/rshogi-viewer")
                .flatMap((section) => section.items)
                .some((item) => (item.to as string) === "/rshogi-viewer/live"),
        ).toBe(false);

        mockPathname = "/rshogi-viewer/live/game-id";
        render(<NavDrawer />);
        fireEvent.click(screen.getByRole("button", { name: "メニュー" }));

        expect(screen.getByRole("link", { name: "観戦" }).getAttribute("aria-current")).toBe(
            "page",
        );
        // レーティングは運営者向けなので、メニューには出さない。
        expect(screen.queryByRole("link", { name: "レーティング" })).toBeNull();
    });

    it("リンククリックでドロワーを閉じる", async () => {
        render(<NavDrawer />);
        const trigger = screen.getByRole("button", { name: "メニュー" });

        fireEvent.click(trigger);
        expect(trigger.getAttribute("aria-expanded")).toBe("true");

        fireEvent.click(screen.getByRole("link", { name: "AI対局" }));

        await waitFor(() => {
            expect(trigger.getAttribute("aria-expanded")).toBe("false");
        });
    });

    it("進み先を渡すと、未ログインの「ログイン」はその進み先になり、押すとメニューを閉じて渡した処理を呼ぶ", async () => {
        const onNavigate = vi.fn();
        render(<NavDrawer login={{ href: "/auth?next=%2Fstudies%2Fabc", onNavigate }} />);
        const trigger = screen.getByRole("button", { name: "メニュー" });
        fireEvent.click(trigger);

        const link = screen.getByRole("link", { name: "ログイン" });
        expect(link.getAttribute("href")).toBe("/auth?next=%2Fstudies%2Fabc");
        fireEvent.click(link);
        expect(onNavigate).toHaveBeenCalledTimes(1);
        await waitFor(() => {
            expect(trigger.getAttribute("aria-expanded")).toBe("false");
        });
    });

    it("修飾キーを押したままの「ログイン」は、渡した処理を呼ばずにブラウザに任せる", () => {
        const onNavigate = vi.fn();
        render(<NavDrawer login={{ href: "/auth?next=%2Fstudies%2Fabc", onNavigate }} />);
        fireEvent.click(screen.getByRole("button", { name: "メニュー" }));

        const link = screen.getByRole("link", { name: "ログイン" });
        const event = new MouseEvent("click", { bubbles: true, cancelable: true, ctrlKey: true });
        link.dispatchEvent(event);
        expect(onNavigate).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(false);
    });
});
