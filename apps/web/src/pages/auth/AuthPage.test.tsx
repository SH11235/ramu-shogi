import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

interface TestSession {
    authenticated: boolean;
    user: { id: string; displayName: string } | null;
}

let session: TestSession = { authenticated: false, user: null };
let isLoadingSession = false;
let sessionError: string | null = null;
const historyPush = vi.fn();
const invalidate = vi.fn(async () => undefined);
const refreshSession = vi.fn(async () => undefined);

vi.mock("@tanstack/react-router", () => ({
    Link: ({ to, children }: { to: string; children: ReactNode }) => <a href={to}>{children}</a>,
    useRouter: () => ({ history: { push: historyPush }, invalidate }),
}));
vi.mock("../../components/HeaderNav", () => ({ HeaderNav: () => null }));
vi.mock("../../components/PageHeader", () => ({
    PageHeader: ({ items }: { items: { label: string }[] }) => (
        <nav aria-label="現在地">{items.at(-1)?.label}</nav>
    ),
}));
vi.mock("../../hooks/useAuthSession", () => ({
    useAuthSession: () => ({
        session,
        sessionError,
        isLoadingSession,
        refreshSession,
    }),
    dispatchAuthSessionSyncEvent: vi.fn(),
    parseApiError: vi.fn(async () => "error"),
}));

const { default: AuthPage } = await import("./AuthPage");

/** ログインのボタンを押して、backend の開始エンドポイントへ渡した戻り先を返す。 */
const startLoginAndReadNext = (buttonName = "Google アカウントでログイン"): string | null => {
    const assign = vi.fn();
    vi.stubGlobal("location", {
        pathname: window.location.pathname,
        search: window.location.search,
        hash: window.location.hash,
        assign,
    });
    render(<AuthPage />);
    fireEvent.click(screen.getByRole("button", { name: buttonName }));

    expect(assign).toHaveBeenCalledTimes(1);
    const url = new URL(String(assign.mock.calls[0]?.[0]), "https://app.invalid");
    expect(url.pathname).toBe("/api/auth/google/start");
    return url.searchParams.get("next");
};

describe("AuthPage", () => {
    beforeEach(() => {
        session = { authenticated: false, user: null };
        isLoadingSession = false;
        sessionError = null;
        historyPush.mockClear();
        invalidate.mockClear();
        refreshSession.mockClear();
        window.history.replaceState(null, "", "/auth");
    });

    afterEach(() => {
        cleanup();
        vi.unstubAllGlobals();
    });

    it("戻り先つきで開くと、ログインの開始時にその戻り先（クエリとハッシュごと）を backend へ渡す", () => {
        window.history.replaceState(
            null,
            "",
            "/auth?next=%2Frshogi-viewer%3Fevent%3DWCSC36%26venue%3Dfloodgate%23list",
        );

        expect(startLoginAndReadNext()).toBe("/rshogi-viewer?event=WCSC36&venue=floodgate#list");
        expect(screen.getByText(/元のページに戻ります/)).toBeTruthy();
    });

    it("戻り先が無ければトップへ戻す。元のページに戻るとは書かない", () => {
        expect(startLoginAndReadNext()).toBe("/");
        expect(screen.getByText(/オンライン対局の棋譜がマイ棋譜に残ります/)).toBeTruthy();
        expect(screen.queryByText(/元のページ/)).toBeNull();
    });

    it.each([
        ["未ログイン", { authenticated: false, user: null }, "ログイン"],
        [
            "ログイン後",
            { authenticated: true, user: { id: "user-1", displayName: "ラム" } },
            "アカウント設定",
        ],
    ] satisfies [string, TestSession, string][])(
        "%sは、パンくず（タブの名前）と見出しを同じ言葉にする",
        (_state, nextSession, label) => {
            session = nextSession;
            render(<AuthPage />);
            expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(label);
            expect(screen.getByRole("navigation", { name: "現在地" }).textContent).toBe(label);
        },
    );

    it("ログインに失敗して戻されたら、理由を出して、同じ戻り先でやり直せる", () => {
        window.history.replaceState(null, "", "/auth?login_error=failed&next=%2Fgames");

        expect(startLoginAndReadNext("もう一度 Google でログイン")).toBe("/games");
        expect(screen.getByRole("alert").textContent).toContain("ログインを完了できませんでした");
    });

    it("Google でやめて戻されたら、中止したことを伝える", () => {
        window.history.replaceState(null, "", "/auth?login_error=cancelled");

        render(<AuthPage />);

        expect(screen.getByRole("alert").textContent).toBe("Google でのログインを中止しました。");
    });

    it.each(["unknown", "constructor"])("知らない login_error（%s）では何も出さない", (value) => {
        window.history.replaceState(null, "", `/auth?login_error=${value}`);

        render(<AuthPage />);

        expect(screen.queryByRole("alert")).toBeNull();
        expect(screen.getByRole("button", { name: "Google アカウントでログイン" })).toBeTruthy();
    });

    it("ログイン済みなら、失敗の表示は出さない", () => {
        window.history.replaceState(null, "", "/auth?login_error=failed");
        session = { authenticated: true, user: { id: "user-1", displayName: "ラム" } };

        render(<AuthPage />);

        expect(screen.queryByRole("alert")).toBeNull();
    });

    it.each([
        "https://evil.example/",
        "//evil.example",
        "/\\evil.example",
        "/auth",
        "/auth?next=%2Fauth",
        "/api/auth/logout",
        "javascript:alert(1)",
    ])("使えない戻り先 %s は捨てて、トップへ戻す", (next) => {
        window.history.replaceState(null, "", `/auth?next=${encodeURIComponent(next)}`);

        expect(startLoginAndReadNext()).toBe("/");
    });

    describe("初回ログイン後のユーザー名設定", () => {
        const saveDisplayName = async (): Promise<void> => {
            session = { authenticated: true, user: { id: "user-1", displayName: "" } };
            vi.stubGlobal(
                "fetch",
                vi.fn(async () => new Response(JSON.stringify({ user: {} }), { status: 200 })),
            );
            render(<AuthPage />);
            fireEvent.change(screen.getByRole("textbox", { name: "ユーザー名" }), {
                target: { value: "ラム" },
            });
            fireEvent.click(screen.getByRole("button", { name: "ユーザー名を保存" }));
            await waitFor(() => expect(historyPush).toHaveBeenCalledTimes(1));
        };

        it("保存すると、ログインを始めた画面（クエリとハッシュごと）へ戻る", async () => {
            window.history.replaceState(
                null,
                "",
                "/auth?setup=username&next=%2Fstudies%2Fabc%3Fview%3Dtree%23n1",
            );

            await saveDisplayName();

            expect(historyPush).toHaveBeenCalledWith("/studies/abc?view=tree#n1");
        });

        it("戻り先の表示言語がこの画面と違えば、その言語の URL を開き直す", async () => {
            const assign = vi.fn();
            vi.stubGlobal("location", {
                ...window.location,
                pathname: "/auth",
                search: "?setup=username&next=%2Fen%3Ffrom%3Dshare%23main",
                assign,
            });
            session = { authenticated: true, user: { id: "user-1", displayName: "" } };
            vi.stubGlobal(
                "fetch",
                vi.fn(async () => new Response(JSON.stringify({ user: {} }), { status: 200 })),
            );
            window.history.replaceState(
                null,
                "",
                "/auth?setup=username&next=%2Fzh-TW%2Fstudies%2Fabc",
            );
            render(<AuthPage />);
            fireEvent.change(screen.getByRole("textbox", { name: "ユーザー名" }), {
                target: { value: "ラム" },
            });
            fireEvent.click(screen.getByRole("button", { name: "ユーザー名を保存" }));
            await waitFor(() => expect(assign).toHaveBeenCalledWith("/en?from=share#main"));
            expect(historyPush).not.toHaveBeenCalled();
        });

        it("戻り先が無い・使えないときは、トップへ進む", async () => {
            window.history.replaceState(null, "", "/auth?setup=username&next=%2F%2Fevil.example");

            await saveDisplayName();

            expect(historyPush).toHaveBeenCalledWith("/");
        });
    });

    describe("セッションの取り直し", () => {
        const nameInput = () =>
            screen.getByRole<HTMLInputElement>("textbox", { name: "ユーザー名" });
        const signedInAs = (id: string, displayName: string): TestSession => ({
            authenticated: true,
            user: { id, displayName },
        });
        /** 名前を「編集中」に書き換えて、取り直しが始まったところまで進める */
        const editThenReload = () => {
            session = signedInAs("user-1", "ラム");
            const view = render(<AuthPage />);
            const reload = (next: TestSession, loading = false) => {
                session = next;
                isLoadingSession = loading;
                view.rerender(<AuthPage />);
            };
            nameInput().focus();
            fireEvent.change(nameInput(), { target: { value: "編集中" } });
            reload(session, true);
            return reload;
        };

        it("同じ利用者なら、取得中も後も編集中の名前と焦点を残し、取得中は保存しない", () => {
            const fetchMock = vi.fn();
            vi.stubGlobal("fetch", fetchMock);
            const reload = editThenReload();
            const input = nameInput();
            expect(input.value).toBe("編集中");
            fireEvent.click(screen.getByRole("button", { name: "ユーザー名を保存" }));
            expect(fetchMock).not.toHaveBeenCalled();

            reload(signedInAs("user-1", "別の端末で変えた名前"));
            expect(nameInput()).toBe(input);
            expect(document.activeElement).toBe(input);
            expect(input.value).toBe("編集中");

            reload(signedInAs("user-1", "編集中"));
            reload(signedInAs("user-1", "もう一度変えた名前"));
            expect(input.value).toBe("もう一度変えた名前");
        });

        it("取り直しに失敗したら、確かめられるまで保存もログアウトもせず、編集中の名前と再読み込みは残す", () => {
            const fetchMock = vi.fn(async () => Response.json({ user: {} }));
            vi.stubGlobal("fetch", fetchMock);
            const reload = editThenReload();
            sessionError = "セッションを確認できませんでした";
            reload(signedInAs("user-1", "ラム"));
            const input = nameInput();
            expect(input.value).toBe("編集中");
            fireEvent.click(screen.getByRole("button", { name: "ユーザー名を保存" }));
            fireEvent.submit(input);
            fireEvent.click(screen.getByRole("button", { name: "ログアウト" }));
            expect(fetchMock).not.toHaveBeenCalled();
            fireEvent.click(screen.getByRole("button", { name: "再読み込み" }));
            expect(refreshSession).toHaveBeenCalledTimes(1);

            sessionError = null;
            reload(signedInAs("user-1", "ラム"));
            fireEvent.click(screen.getByRole("button", { name: "ユーザー名を保存" }));
            expect(fetchMock).toHaveBeenCalledTimes(1);
        });

        it("前後の空白だけを足して保存すると、欄も保存される名前に揃い、その後に変わった名前を出す", async () => {
            vi.stubGlobal(
                "fetch",
                vi.fn(async () => Response.json({ user: {} })),
            );
            session = signedInAs("user-1", "ラム");
            const { rerender } = render(<AuthPage />);
            fireEvent.change(nameInput(), { target: { value: " ラム " } });
            fireEvent.click(screen.getByRole("button", { name: "ユーザー名を保存" }));

            expect(await screen.findByText("ユーザー名を更新しました。")).toBeTruthy();
            expect(nameInput().value).toBe("ラム");

            session = signedInAs("user-1", "別の端末で変えた名前");
            rerender(<AuthPage />);
            expect(nameInput().value).toBe("別の端末で変えた名前");
        });

        it("別の利用者に替わったら、前の利用者の編集中の名前を出さない", () => {
            editThenReload()(signedInAs("user-2", "ココ"));
            expect(nameInput().value).toBe("ココ");
        });

        it("ログアウトして入り直したら、前の編集中の名前を出さない", () => {
            const reload = editThenReload();
            reload({ authenticated: false, user: null });
            expect(screen.queryByRole("textbox")).toBeNull();
            reload(signedInAs("user-1", "ラム"));
            expect(nameInput().value).toBe("ラム");
        });
    });

    it("ユーザー名設定でない保存では、どこへも遷移しない", async () => {
        window.history.replaceState(null, "", "/auth?next=%2Fstudies%2Fabc");
        session = { authenticated: true, user: { id: "user-1", displayName: "ラム" } };
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response(JSON.stringify({ user: {} }), { status: 200 })),
        );
        render(<AuthPage />);

        fireEvent.click(screen.getByRole("button", { name: "ユーザー名を保存" }));

        expect(await screen.findByText("ユーザー名を更新しました。")).toBeTruthy();
        expect(historyPush).not.toHaveBeenCalled();
    });
});
