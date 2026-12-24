import { act, configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RATE_LIMITED_MESSAGE } from "../../lib/rateLimitMessage";

vi.mock("@tanstack/react-router", () => ({
    Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
    useNavigate: () => vi.fn(),
    useLocation: () => ({ pathname: "/online/create" }),
}));

vi.mock("../../hooks/useAuthSession", () => ({
    useAuthSession: () => ({
        session: null,
        sessionError: null,
        isLoadingSession: false,
        refreshSession: vi.fn(),
    }),
    syncProfileDisplayNameIfNeeded: vi.fn(() => Promise.resolve()),
}));

const KINGLESS_SFEN = "9/9/9/9/9/9/9/9/4K4 b G 1";
const CUSTOM_SFEN = "4k4/9/9/9/9/9/9/9/4K4 b - 1";

// 本物の選択欄が SFEN 直接入力へ切り替えて入力欄が空のときに通知する "" を、選択肢として出す
vi.mock("@shogi/ui", async (importOriginal) => ({
    formatRshogiTimeControl: (await importOriginal<typeof import("@shogi/ui")>())
        .formatRshogiTimeControl,
    onlineStartSfenProblem: (value: string) =>
        value === KINGLESS_SFEN ? "使えない局面のわけ" : null,
    PositionPresetSelector: ({
        value,
        onChange,
        problem,
    }: {
        value: string;
        onChange: (v: string) => void;
        problem?: string | null;
    }) => (
        <>
            <select
                data-testid="position-preset"
                value={value}
                onChange={(e) => onChange(e.target.value)}
            >
                <option value="startpos">平手</option>
                <option value="">SFEN 直接入力</option>
                <option value={KINGLESS_SFEN}>玉の無い局面</option>
                <option value={CUSTOM_SFEN}>玉だけの局面</option>
            </select>
            {problem && <p>{problem}</p>}
        </>
    ),
    Sheet: ({ children }: { children: ReactNode }) => <>{children}</>,
    SheetTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
    SheetContent: ({ children }: { children: ReactNode }) => <>{children}</>,
    SheetTitle: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

const { default: CreateRoomPage } = await import("./CreateRoomPage");
const { syncProfileDisplayNameIfNeeded } = await import("../../hooks/useAuthSession");

// ボタンの上の枠は、高さを取るために出しうる文を見えない形で重ねている
configure({ defaultIgnore: "script, style, [aria-hidden='true']" });

function enterName(): void {
    fireEvent.change(screen.getByPlaceholderText("プレイヤー名"), {
        target: { value: "Alice" },
    });
}

const SEARCH_TIME_MESSAGE = "考える時間は 1〜10 秒で入れてください（1.5 秒のような小数も使えます）";

function describedIds(name: string): string[] {
    return (screen.getByRole("spinbutton", { name }).getAttribute("aria-describedby") ?? "").split(
        " ",
    );
}

/** 単位は別に確かめるので、単位を除いた説明・理由の文を返す */
function describedText(name: string): string | undefined {
    return describedIds(name)
        .filter((id) => !id.endsWith("-unit"))
        .map((id) => document.getElementById(id)?.textContent ?? "")
        .join(" ");
}

function timeDetails(): HTMLButtonElement {
    return screen.getByRole("button", { name: /^詳細設定/ }) as HTMLButtonElement;
}

function submitButton(): HTMLButtonElement {
    return screen.getByRole("button", { name: "ルームを作る" }) as HTMLButtonElement;
}

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    delete window.turnstile;
});

// 枠の高さを取るために見えないまま重ねた AI サポートの理由（疑似要素の文字として持つ）
function reservedAiMessages(container: HTMLElement): string[] {
    return [...container.querySelectorAll<HTMLElement>("[aria-hidden='true'] [data-text]")].map(
        (el) => el.dataset.text ?? "",
    );
}

describe("CreateRoomPage", () => {
    it("SFEN 直接入力が空のあいだは部屋を作らず、平手として送らない", () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        fireEvent.change(screen.getByPlaceholderText("プレイヤー名"), {
            target: { value: "Alice" },
        });
        const submit = screen.getByRole("button", { name: "ルームを作る" }) as HTMLButtonElement;
        expect(submit.disabled).toBe(false);

        fireEvent.change(screen.getByTestId("position-preset"), { target: { value: "" } });

        expect(submit.disabled).toBe(true);
        expect(screen.getByRole("button", { description: "正しい SFEN を入れると作れます" })).toBe(
            submit,
        );
        fireEvent.click(submit);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("オンライン対局で使えない局面では部屋を作らず、そのわけを出す", () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        fireEvent.change(screen.getByPlaceholderText("プレイヤー名"), {
            target: { value: "Alice" },
        });

        fireEvent.change(screen.getByTestId("position-preset"), {
            target: { value: KINGLESS_SFEN },
        });

        const submit = screen.getByRole("button", { name: "ルームを作る" }) as HTMLButtonElement;
        expect(submit.disabled).toBe(true);
        expect(screen.getByText("使えない局面のわけ")).toBeTruthy();
        fireEvent.click(submit);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each(["15", "0", "1.5", ""])("パス権の回数 %s は部屋を作らず、欄に理由を結ぶ", (value) => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(screen.getByRole("radio", { name: "あり" }));
        const count = screen.getByRole("spinbutton", { name: "パス権の回数" }) as HTMLInputElement;

        fireEvent.change(count, { target: { value } });

        expect(count.getAttribute("aria-invalid")).toBe("true");
        const hint = document.getElementById(count.getAttribute("aria-describedby") ?? "");
        expect(hint?.textContent).toBe("パス権の回数は 1〜10 回の整数で入れてください");
        expect(submitButton().disabled).toBe(true);
        fireEvent.click(submitButton());
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("部屋の作成がレート制限で拒まれたら、本文の英語ではなく日本語の文言を出す", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () =>
                Response.json(
                    {
                        error: "RATE_LIMITED",
                        message: "Too many room creation requests. Please try again later.",
                    },
                    { status: 429 },
                ),
            ),
        );
        render(<CreateRoomPage />);
        fireEvent.change(screen.getByPlaceholderText("プレイヤー名"), {
            target: { value: "Alice" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ルームを作る" }));

        expect((await screen.findByRole("alert")).textContent).toMatch(RATE_LIMITED_MESSAGE);
    });

    it("zone のレート制限で本文が HTML の 429 でも、日本語の文言を出す", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(
                async () =>
                    new Response("<!DOCTYPE html><title>Error 1015</title>", {
                        status: 429,
                        headers: { "Content-Type": "text/html" },
                    }),
            ),
        );
        render(<CreateRoomPage />);
        fireEvent.change(screen.getByPlaceholderText("プレイヤー名"), {
            target: { value: "Alice" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ルームを作る" }));

        expect((await screen.findByRole("alert")).textContent).toMatch(RATE_LIMITED_MESSAGE);
    });

    it("本文が JSON でない失敗でも、JSON の読み取りエラーの英語を出さない", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => new Response("<html>Bad Gateway</html>", { status: 502 })),
        );
        render(<CreateRoomPage />);
        fireEvent.change(screen.getByPlaceholderText("プレイヤー名"), {
            target: { value: "Alice" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ルームを作る" }));

        expect((await screen.findByRole("alert")).textContent).toMatch(
            "ルームを作れませんでした。時間をおいてもう一度お試しください",
        );
    });

    it("設定を拒まれた 400 は、本文の英語ではなく設定の見直しを促す", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () =>
                Response.json(
                    { error: "INVALID_REQUEST", message: "Invalid room settings" },
                    { status: 400 },
                ),
            ),
        );
        render(<CreateRoomPage />);
        fireEvent.change(screen.getByPlaceholderText("プレイヤー名"), {
            target: { value: "Alice" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ルームを作る" }));

        expect((await screen.findByRole("alert")).textContent).toMatch(
            "この設定ではルームを作れません。持ち時間・パス権・AI サポートの設定を見直してください",
        );
    });

    it("429 以外で本文に message が無い失敗は、エラーコードではなくルームを作れなかったと伝える", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => Response.json({ error: "CREATE_FAILED" }, { status: 500 })),
        );
        render(<CreateRoomPage />);
        fireEvent.change(screen.getByPlaceholderText("プレイヤー名"), {
            target: { value: "Alice" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ルームを作る" }));

        expect((await screen.findByRole("alert")).textContent).toMatch(
            "ルームを作れませんでした。時間をおいてもう一度お試しください",
        );
    });

    it("sitekey があれば Turnstile のトークンを付けて送る", async () => {
        vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "sitekey-1");
        window.turnstile = {
            render: (_container, options) => {
                options.callback?.("token-1");
                return "widget-1";
            },
            reset: () => undefined,
            remove: () => undefined,
        };
        const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
            Response.json({ error: "RATE_LIMITED" }, { status: 429 }),
        );
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        fireEvent.change(screen.getByPlaceholderText("プレイヤー名"), {
            target: { value: "Alice" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ルームを作る" }));

        await waitFor(() => expect(fetchMock).toHaveBeenCalled());
        const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
        expect(body.turnstileToken).toBe("token-1");
    });

    it("sitekey が無ければトークンを付けずに送る", async () => {
        const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
            Response.json({ error: "RATE_LIMITED" }, { status: 429 }),
        );
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        fireEvent.change(screen.getByPlaceholderText("プレイヤー名"), {
            target: { value: "Alice" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ルームを作る" }));

        await waitFor(() => expect(fetchMock).toHaveBeenCalled());
        const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
        expect(body).not.toHaveProperty("turnstileToken");
    });

    it("Turnstile で拒まれた 403 は、本文の英語ではなくやり直しを促す", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () =>
                Response.json(
                    { error: "TURNSTILE_FAILED", message: "Turnstile verification failed" },
                    { status: 403 },
                ),
            ),
        );
        render(<CreateRoomPage />);
        fireEvent.change(screen.getByPlaceholderText("プレイヤー名"), {
            target: { value: "Alice" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ルームを作る" }));

        expect((await screen.findByRole("alert")).textContent).toBe(
            "アクセスの確認に失敗しました。もう一度お試しください",
        );
    });

    it.each([
        ["TURNSTILE_REQUIRED", 403, /アクセスの確認に失敗しました/],
        [
            "TURNSTILE_NOT_CONFIGURED",
            500,
            /^ルームを作れませんでした。時間をおいてもう一度お試しください$/,
        ],
    ] as const)("%s は本文の英語ではなく日本語で伝える", async (error, status, expected) => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => Response.json({ error, message: "English reason" }, { status })),
        );
        render(<CreateRoomPage />);
        fireEvent.change(screen.getByPlaceholderText("プレイヤー名"), {
            target: { value: "Alice" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ルームを作る" }));

        expect((await screen.findByRole("alert")).textContent).toMatch(expected);
    });

    it("確認を待つあいだに画面を離れたら、部屋を作らない", async () => {
        vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "sitekey-1");
        let rendered = false;
        let widgetRemoved!: (id: string) => void;
        const removed = new Promise<string>((resolve) => {
            widgetRemoved = resolve;
        });
        const remove = vi.fn(widgetRemoved);
        window.turnstile = {
            render: () => {
                rendered = true;
                return "widget-1";
            },
            reset: () => undefined,
            remove,
        };
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        const { unmount } = render(<CreateRoomPage />);
        fireEvent.change(screen.getByPlaceholderText("プレイヤー名"), {
            target: { value: "Alice" },
        });
        fireEvent.click(screen.getByRole("button", { name: "ルームを作る" }));
        await waitFor(() => expect(rendered).toBe(true));

        await act(async () => {
            unmount();
            await removed;
        });

        expect(remove).toHaveBeenCalledWith("widget-1");
        expect(remove).toHaveBeenCalledTimes(1);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("SFEN 直接入力の局面を 400 で断られたら、開始局面を確かめるよう伝える", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => Response.json({ error: "INVALID_REQUEST" }, { status: 400 })),
        );
        render(<CreateRoomPage />);
        enterName();
        fireEvent.change(screen.getByTestId("position-preset"), {
            target: { value: CUSTOM_SFEN },
        });
        fireEvent.click(submitButton());

        expect((await screen.findByRole("alert")).textContent).toMatch(
            /この開始局面ではルームを作れません/,
        );
    });

    it("断られたあとで設定を変えたら、前の理由を消す", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => Response.json({ error: "RATE_LIMITED" }, { status: 429 })),
        );
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(timeDetails());
        fireEvent.click(submitButton());
        expect((await screen.findByRole("alert")).textContent).toMatch(RATE_LIMITED_MESSAGE);

        fireEvent.click(screen.getByRole("radio", { name: "フィッシャー" }));

        expect(screen.queryByRole("alert")).toBeNull();
    });

    it("「無制限」は持ち時間と秒読みを 0 にした秒読みとして送る", async () => {
        const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
            Response.json({ error: "RATE_LIMITED" }, { status: 429 }),
        );
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(screen.getByRole("radio", { name: "無制限" }));
        expect(screen.queryByRole("spinbutton", { name: "持ち時間" })).toBeNull();
        fireEvent.click(submitButton());

        await waitFor(() => expect(fetchMock).toHaveBeenCalled());
        const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
        expect(body.settings.timeControl).toEqual({ type: "byoyomi", initialMs: 0, byoyomiMs: 0 });
    });

    it.each([
        ["10分 + 秒読み30秒", { type: "byoyomi", initialMs: 600_000, byoyomiMs: 30_000 }],
        ["5分 + 秒読み30秒", { type: "byoyomi", initialMs: 300_000, byoyomiMs: 30_000 }],
        ["3分 + 1手2秒加算", { type: "fischer", initialMs: 180_000, fischerIncrementMs: 2_000 }],
    ] as const)("詳細を開かずに %s を選んで送れる", async (label, expected) => {
        const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
            Response.json({ error: "RATE_LIMITED" }, { status: 429 }),
        );
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        enterName();
        const clocks = within(screen.getByRole("group", { name: "持ち時間（先手・後手で同じ）" }));
        expect(
            clocks.getByRole("radio", { name: "10分 + 秒読み30秒", checked: true }),
        ).toBeTruthy();
        expect(timeDetails().getAttribute("aria-expanded")).toBe("false");
        expect(clocks.queryByRole("spinbutton")).toBeNull();
        fireEvent.click(clocks.getByRole("radio", { name: label }));
        expect(clocks.getByRole("radio", { name: label, checked: true })).toBeTruthy();
        expect(timeDetails().getAttribute("aria-expanded")).toBe("false");
        fireEvent.click(submitButton());
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).settings.timeControl).toEqual(
            expected,
        );
    });

    it("詳細を閉じても手入力の時間を示し、その値をミリ秒で送る", async () => {
        const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
            Response.json({ error: "RATE_LIMITED" }, { status: 429 }),
        );
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(screen.getByRole("radio", { name: "3分 + 1手2秒加算" }));
        fireEvent.click(timeDetails());
        const minutes = screen.getByRole("spinbutton", { name: "持ち時間" }) as HTMLInputElement;
        const increment = screen.getByRole("spinbutton", {
            name: "1 手ごとに加算",
        }) as HTMLInputElement;
        expect([minutes.value, increment.value]).toEqual(["3", "2"]);
        fireEvent.change(minutes, { target: { value: "180" } });
        fireEvent.change(increment, { target: { value: "300" } });
        fireEvent.click(timeDetails());
        expect(timeDetails().getAttribute("aria-expanded")).toBe("false");
        expect(timeDetails().textContent).toContain("180分 + 1手300秒加算");
        expect(screen.queryByRole("spinbutton", { name: "持ち時間" })).toBeNull();
        expect(screen.queryByRole("radio", { checked: true, name: /分 \+|^無制限$/ })).toBeNull();
        fireEvent.click(submitButton());
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
        expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).settings.timeControl).toEqual({
            type: "fischer",
            initialMs: 10_800_000,
            fischerIncrementMs: 300_000,
        });
    });

    it("詳細を閉じても不正な時計を送らず、理由が残る", () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(timeDetails());
        fireEvent.change(screen.getByRole("spinbutton", { name: "持ち時間" }), {
            target: { value: "" },
        });
        fireEvent.click(timeDetails());
        expect(timeDetails().getAttribute("aria-expanded")).toBe("false");
        expect(screen.getByText(/^持ち時間は 0 以上の数で入れてください/)).toBeTruthy();
        expect(submitButton().disabled).toBe(true);
        fireEvent.click(submitButton());
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each([
        ["持ち時間が空", "byoyomi", "持ち時間", "", /持ち時間は 0 以上の数で入れてください/],
        ["持ち時間が負", "byoyomi", "持ち時間", "-1", /持ち時間は 0 以上の数/],
        ["秒読みが負", "byoyomi", "秒読みの秒数", "-1", /秒読みは 0 以上の数/],
        ["秒読みで両方 0", "byoyomi", "秒読みの秒数", "0", null],
        ["フィッシャーで持ち時間 0", "fischer", "持ち時間", "0", /「無制限」を選んでください/],
        ["加算が空", "fischer", "1 手ごとに加算", "", /加算は 0 以上の数/],
    ] as const)("%s のときは部屋を作らず、理由を出す", (_case, type, field, value, expected) => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(timeDetails());
        fireEvent.click(
            screen.getByRole("radio", { name: type === "fischer" ? "フィッシャー" : "秒読み" }),
        );
        if (expected === null) {
            fireEvent.change(screen.getByRole("spinbutton", { name: "持ち時間" }), {
                target: { value: "0" },
            });
        }
        fireEvent.change(screen.getByRole("spinbutton", { name: field }), { target: { value } });

        expect(
            screen.getByText(expected ?? /持ち時間と秒読みを両方 0 にはできません/),
        ).toBeTruthy();
        expect(screen.getByText("持ち時間を直すと作れます")).toBeTruthy();
        const submit = submitButton();
        expect(submit.disabled).toBe(true);
        fireEvent.click(submit);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("AI に聞ける回数は 0 回や 21 回も先後それぞれ送れ、考える時間 1.5 秒は 1500 ミリ秒で送る", async () => {
        const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
            Response.json({ error: "RATE_LIMITED" }, { status: 429 }),
        );
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(screen.getByRole("checkbox", { name: "AI サポート" }));
        for (const [side, value] of [
            ["先手（▲）", "0"],
            ["後手（△）", "21"],
        ] as const) {
            const group = screen.getByRole("group", { name: `${side}が AI に聞ける回数` });
            fireEvent.click(within(group).getByRole("radio", { name: "回数を決める" }));
            fireEvent.change(
                screen.getByRole("spinbutton", { name: `${side}が AI に聞ける回数` }),
                { target: { value } },
            );
        }
        fireEvent.change(screen.getByRole("spinbutton", { name: "1 回に考える時間" }), {
            target: { value: "1.5" },
        });
        fireEvent.click(submitButton());

        await waitFor(() => expect(fetchMock).toHaveBeenCalled());
        const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
        expect(body.settings.aiSupport.b).toEqual({ mode: "limited", limitCount: 0 });
        expect(body.settings.aiSupport.w).toEqual({ mode: "limited", limitCount: 21 });
        expect(body.settings.aiSupport.searchTimeMs).toBe(1500);
    });

    it.each([
        ["先手（▲）が AI に聞ける回数", "-1", "先手の回数は 0 以上の整数を入力してください"],
        ["先手（▲）が AI に聞ける回数", "2.5", "先手の回数は 0 以上の整数を入力してください"],
        ["1 回に考える時間", "11", SEARCH_TIME_MESSAGE],
    ])("%s に %s は部屋を作らず、理由を出す", (field, value, message) => {
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(screen.getByRole("checkbox", { name: "AI サポート" }));
        const group = screen.getByRole("group", { name: "先手（▲）が AI に聞ける回数" });
        fireEvent.click(within(group).getByRole("radio", { name: "回数を決める" }));
        fireEvent.change(screen.getByRole("spinbutton", { name: field }), { target: { value } });

        expect(screen.getByText(message)).toBeTruthy();
        expect(screen.getByText("AI サポートの設定を直すと作れます")).toBeTruthy();
        expect(submitButton().disabled).toBe(true);
    });

    it("AI の欄が同時にいくつも誤りなら、欄ごとの理由をその欄に結ぶ", () => {
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(screen.getByRole("checkbox", { name: "AI サポート" }));
        for (const side of ["先手（▲）", "後手（△）"]) {
            const group = screen.getByRole("group", { name: `${side}が AI に聞ける回数` });
            fireEvent.click(within(group).getByRole("radio", { name: "回数を決める" }));
        }
        const fields = [
            ["先手（▲）が AI に聞ける回数", "2.5", "先手の回数は 0 以上の整数を入力してください"],
            ["後手（△）が AI に聞ける回数", "-1", "後手の回数は 0 以上の整数を入力してください"],
            ["1 回に考える時間", "0", SEARCH_TIME_MESSAGE],
        ] as const;
        for (const [name, value] of fields) {
            fireEvent.change(screen.getByRole("spinbutton", { name }), { target: { value } });
        }

        for (const [name, , message] of fields) {
            const field = screen.getByRole("spinbutton", { name });
            expect(field.getAttribute("aria-invalid")).toBe("true");
            expect(describedText(name)).toBe(message);
        }
    });

    it.each([
        ["フィッシャーで持ち時間 0", "フィッシャー", [["持ち時間", "0"]], ["持ち時間"]],
        [
            "秒読みで両方 0",
            "秒読み",
            [
                ["持ち時間", "0"],
                ["秒読みの秒数", "0"],
            ],
            ["持ち時間", "秒読みの秒数"],
        ],
    ] as const)("%s は、止める欄に誤りの印を付ける", (_case, type, inputs, invalid) => {
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(timeDetails());
        fireEvent.click(screen.getByRole("radio", { name: type }));
        for (const [name, value] of inputs) {
            fireEvent.change(screen.getByRole("spinbutton", { name }), { target: { value } });
        }
        for (const name of invalid) {
            expect(screen.getByRole("spinbutton", { name }).getAttribute("aria-invalid")).toBe(
                "true",
            );
        }
        expect(submitButton().disabled).toBe(true);
    });

    it("持ち時間と秒読みが同時に誤りなら、それぞれの欄にその欄の理由を結ぶ", () => {
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(timeDetails());
        fireEvent.change(screen.getByRole("spinbutton", { name: "持ち時間" }), {
            target: { value: "-1" },
        });
        fireEvent.change(screen.getByRole("spinbutton", { name: "秒読みの秒数" }), {
            target: { value: "-1" },
        });

        expect(describedText("持ち時間")).toMatch(/^持ち時間は 0 以上の数で入れてください/);
        expect(describedText("秒読みの秒数")).toMatch(/^秒読みは 0 以上の数で入れてください/);
        expect(submitButton().disabled).toBe(true);
    });

    it("持ち時間だけが誤りなら、秒読みの欄は誤りにせず方式の説明に結ぶ", () => {
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(timeDetails());
        fireEvent.change(screen.getByRole("spinbutton", { name: "持ち時間" }), {
            target: { value: "-1" },
        });

        const byoyomi = screen.getByRole("spinbutton", { name: "秒読みの秒数" });
        expect(byoyomi.getAttribute("aria-invalid")).toBe("false");
        expect(describedText("秒読みの秒数")).toMatch(/秒読みの時間内で指します/);
    });

    it("秒読みで両方 0 は、共通の理由を両方の欄に結ぶ", () => {
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(timeDetails());
        for (const name of ["持ち時間", "秒読みの秒数"]) {
            fireEvent.change(screen.getByRole("spinbutton", { name }), { target: { value: "0" } });
        }
        for (const name of ["持ち時間", "秒読みの秒数"]) {
            expect(describedText(name)).toMatch(/両方 0 にはできません/);
        }
    });

    it("AI の欄に正しい欄と誤りの欄が混ざっても、正しい欄は共通の説明に結んだまま", () => {
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(screen.getByRole("checkbox", { name: "AI サポート" }));
        const group = screen.getByRole("group", { name: "先手（▲）が AI に聞ける回数" });
        fireEvent.click(within(group).getByRole("radio", { name: "回数を決める" }));
        fireEvent.change(screen.getByRole("spinbutton", { name: "先手（▲）が AI に聞ける回数" }), {
            target: { value: "-1" },
        });

        expect(describedText("先手（▲）が AI に聞ける回数")).toBe(
            "先手の回数は 0 以上の整数を入力してください",
        );
        const searchTime = screen.getByRole("spinbutton", { name: "1 回に考える時間" });
        expect(searchTime.getAttribute("aria-invalid")).toBe("false");
        expect(describedText("1 回に考える時間")).toMatch(/考える時間は 1〜10 秒/);
    });

    it("Turnstile が操作を求めたら、確認欄に高さが付いてから見える位置に寄せ、確認が必要と伝える", async () => {
        vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "sitekey-1");
        const scrollIntoView = vi.fn();
        Element.prototype.scrollIntoView = scrollIntoView;
        let height = 0;
        vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
            () => ({ height }) as DOMRect,
        );
        let resized: (() => void) | undefined;
        vi.stubGlobal(
            "ResizeObserver",
            class {
                constructor(callback: () => void) {
                    resized = callback;
                }
                observe() {}
                disconnect() {}
            },
        );
        const turnstile = stubWaitingTurnstile();
        vi.stubGlobal("fetch", vi.fn());
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(submitButton());
        await screen.findByRole("button", { name: "確認しています" });

        turnstile.ask();

        expect(screen.getByText("上の確認を済ませてください")).toBeTruthy();
        expect(screen.getByRole("status").textContent).toMatch(/確認が必要です/);
        expect(scrollIntoView).not.toHaveBeenCalled();

        height = 65;
        resized?.();

        expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    });

    it("押す前に操作を求められたら、画面を動かさずに理由を出し、済むまで押せない", async () => {
        const scrollIntoView = vi.fn();
        Element.prototype.scrollIntoView = scrollIntoView;
        const turnstile = stubWaitingTurnstile();
        render(<CreateRoomPage />);
        enterName();
        await act(async () => undefined);

        turnstile.ask();

        expect(submitButton().disabled).toBe(true);
        expect(screen.getByRole("button", { description: "上の確認を済ませてください" })).toBe(
            submitButton(),
        );
        expect(scrollIntoView).not.toHaveBeenCalled();

        turnstile.pass("token-1");

        expect(submitButton().disabled).toBe(false);
        expect(screen.queryByText("上の確認を済ませてください")).toBeNull();
    });

    it("名前を保存している間に操作を求められても、確認欄へ寄せる", async () => {
        const scrollIntoView = vi.fn();
        Element.prototype.scrollIntoView = scrollIntoView;
        vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
            () => ({ height: 65 }) as DOMRect,
        );
        vi.mocked(syncProfileDisplayNameIfNeeded).mockReturnValueOnce(new Promise(() => undefined));
        const turnstile = stubWaitingTurnstile();
        render(<CreateRoomPage />);
        enterName();
        await act(async () => undefined);
        fireEvent.click(submitButton());

        turnstile.ask();

        expect(screen.getByRole("button", { name: "確認しています" })).toBeTruthy();
        expect(scrollIntoView).toHaveBeenCalledWith({ block: "nearest" });
    });

    it("送った後に操作を求められても案内せず、済んだ分は次の送信に使う", async () => {
        const scrollIntoView = vi.fn();
        Element.prototype.scrollIntoView = scrollIntoView;
        const turnstile = stubWaitingTurnstile();
        const responses: ((response: Response) => void)[] = [];
        const fetchMock = vi.fn(
            (_url: string, _init?: RequestInit) =>
                new Promise<Response>((resolve) => {
                    responses.push(resolve);
                }),
        );
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(submitButton());
        await screen.findByRole("button", { name: "確認しています" });
        turnstile.fail();
        await screen.findByRole("button", { name: "作成中..." });

        turnstile.ask();

        expect(screen.getByRole("button", { name: "作成中..." })).toBeTruthy();
        expect(screen.queryByText("上の確認を済ませてください")).toBeNull();
        expect(scrollIntoView).not.toHaveBeenCalled();

        turnstile.pass("late-token");
        responses[0]?.(Response.json({ error: "TURNSTILE_REQUIRED" }, { status: 403 }));
        await screen.findByRole("alert");
        fireEvent.click(submitButton());
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

        expect(
            fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).turnstileToken),
        ).toEqual([undefined, "late-token"]);
    });

    it("断られたら確認をやり直し、次は新しいトークンを送る", async () => {
        vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "sitekey-1");
        let callback: ((token: string) => void) | undefined;
        window.turnstile = {
            render: (_container, options) => {
                callback = options.callback;
                callback?.("token-1");
                return "widget-1";
            },
            reset: () => callback?.("token-2"),
            remove: () => undefined,
        };
        const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
            Response.json({ error: "RATE_LIMITED" }, { status: 429 }),
        );
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(submitButton());
        await screen.findByRole("alert");
        fireEvent.click(submitButton());
        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

        expect(
            fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).turnstileToken),
        ).toEqual(["token-1", "token-2"]);
    });

    it("フィッシャーは 0.5 分のような小数の持ち時間でも作れる", async () => {
        const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
            Response.json({ error: "RATE_LIMITED" }, { status: 429 }),
        );
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(timeDetails());
        fireEvent.click(screen.getByRole("radio", { name: "フィッシャー" }));
        fireEvent.change(screen.getByRole("spinbutton", { name: "持ち時間" }), {
            target: { value: "0.5" },
        });
        fireEvent.change(screen.getByRole("spinbutton", { name: "1 手ごとに加算" }), {
            target: { value: "1" },
        });
        fireEvent.click(submitButton());

        await waitFor(() => expect(fetchMock).toHaveBeenCalled());
        const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
        expect(body.settings.timeControl).toEqual({
            type: "fischer",
            initialMs: 30_000,
            fischerIncrementMs: 1000,
        });
    });

    it("持ち時間の長さに上限は設けず、240 分もミリ秒にして送る", async () => {
        const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
            Response.json({ error: "RATE_LIMITED" }, { status: 429 }),
        );
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(timeDetails());
        fireEvent.change(screen.getByRole("spinbutton", { name: "持ち時間" }), {
            target: { value: "240" },
        });
        fireEvent.click(submitButton());

        await waitFor(() => expect(fetchMock).toHaveBeenCalled());
        const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
        expect(body.settings.timeControl).toEqual({
            type: "byoyomi",
            initialMs: 14_400_000,
            byoyomiMs: 30_000,
        });
    });

    function enableLimitedAi(side: "先手（▲）" | "後手（△）"): void {
        fireEvent.click(screen.getByRole("checkbox", { name: "AI サポート" }));
        const group = screen.getByRole("group", { name: `${side}が AI に聞ける回数` });
        fireEvent.click(within(group).getByRole("radio", { name: "回数を決める" }));
    }

    it("AI の回数は安全な整数の上限ちょうどまで送れる", async () => {
        const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
            Response.json({ error: "RATE_LIMITED" }, { status: 429 }),
        );
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        enterName();
        enableLimitedAi("先手（▲）");
        fireEvent.change(screen.getByRole("spinbutton", { name: "先手（▲）が AI に聞ける回数" }), {
            target: { value: String(Number.MAX_SAFE_INTEGER) },
        });
        fireEvent.click(submitButton());

        await waitFor(() => expect(fetchMock).toHaveBeenCalled());
        const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
        expect(body.settings.aiSupport.b.limitCount).toBe(Number.MAX_SAFE_INTEGER);
    });

    it("AI の回数が安全な整数の上限を超えたら、その欄に理由を出して作らない", () => {
        render(<CreateRoomPage />);
        enterName();
        enableLimitedAi("先手（▲）");
        fireEvent.change(screen.getByRole("spinbutton", { name: "先手（▲）が AI に聞ける回数" }), {
            target: { value: String(Number.MAX_SAFE_INTEGER + 1) },
        });

        expect(describedText("先手（▲）が AI に聞ける回数")).toBe(
            "先手の回数が大きすぎます。もっと小さい数で入れてください",
        );
        expect(submitButton().disabled).toBe(true);
    });

    // 9007199254740 秒は 9007199254740000 ミリ秒で安全な整数に収まり、1 秒増やすと上限を超える
    it.each([
        ["9007199254740", null],
        ["9007199254741", "秒読みが大きすぎます。もっと小さい数で入れてください"],
    ])("秒読み %s 秒はミリ秒にした値で上限を調べる", (value, expected) => {
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(timeDetails());
        const field = screen.getByRole("spinbutton", { name: "秒読みの秒数" });
        fireEvent.change(field, { target: { value } });

        if (expected === null) {
            expect(field.getAttribute("aria-invalid")).toBe("false");
            expect(submitButton().disabled).toBe(false);
        } else {
            expect(describedText("秒読みの秒数")).toBe(expected);
            expect(submitButton().disabled).toBe(true);
        }
    });

    it.each([
        ["持ち時間", "0.00001", "持ち時間の小数は 0.001 分単位までにしてください"],
        ["秒読みの秒数", "1.2345", "秒読みの小数は 0.001 秒単位までにしてください"],
        ["1 回に考える時間", "1.2345", "考える時間の小数は 0.001 秒単位までにしてください"],
    ])("%s に %s のようにミリ秒で端数が出る値は、桁の理由を出す", (name, value, expected) => {
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(timeDetails());
        if (name === "1 回に考える時間") enableLimitedAi("先手（▲）");
        fireEvent.change(screen.getByRole("spinbutton", { name }), { target: { value } });

        expect(describedText(name)).toBe(expected);
        expect(submitButton().disabled).toBe(true);
    });

    it.each([
        ["0.9999999999", "考える時間の小数は 0.001 秒単位までにしてください"],
        ["0.999", SEARCH_TIME_MESSAGE],
    ])("考える時間 %s 秒は 1 秒に丸めず、理由を出す", (value, expected) => {
        render(<CreateRoomPage />);
        enterName();
        enableLimitedAi("先手（▲）");
        fireEvent.change(screen.getByRole("spinbutton", { name: "1 回に考える時間" }), {
            target: { value },
        });

        expect(describedText("1 回に考える時間")).toBe(expected);
        expect(submitButton().disabled).toBe(true);
    });

    it("考える時間ちょうど 1 秒は 1000 ミリ秒で送る", async () => {
        const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
            Response.json({ error: "RATE_LIMITED" }, { status: 429 }),
        );
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(screen.getByRole("checkbox", { name: "AI サポート" }));
        fireEvent.change(screen.getByRole("spinbutton", { name: "1 回に考える時間" }), {
            target: { value: "1" },
        });
        fireEvent.click(submitButton());

        await waitFor(() => expect(fetchMock).toHaveBeenCalled());
        const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
        expect(body.settings.aiSupport.searchTimeMs).toBe(1000);
    });

    it.each([
        ["持ち時間", "分"],
        ["秒読みの秒数", "秒"],
        ["1 回に考える時間", "秒"],
    ])("%s の欄は、誤りがあっても単位「%s」を説明に結ぶ", (name, unit) => {
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(timeDetails());
        if (name === "1 回に考える時間") {
            fireEvent.click(screen.getByRole("checkbox", { name: "AI サポート" }));
        }
        fireEvent.change(screen.getByRole("spinbutton", { name }), { target: { value: "-1" } });

        const texts = describedIds(name).map((id) => document.getElementById(id)?.textContent);
        expect(texts).toHaveLength(2);
        expect(texts[0]).toMatch(/0 以上|1〜10 秒/);
        expect(texts[1]).toBe(unit);
    });

    it("名前の保存がログイン切れで断られたら、ログインし直すよう案内し、入れた設定は残す", async () => {
        vi.mocked(syncProfileDisplayNameIfNeeded).mockRejectedValueOnce(
            Object.assign(new Error("認証が必要です"), { status: 401 }),
        );
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(timeDetails());
        const minutes = screen.getByRole("spinbutton", { name: "持ち時間" }) as HTMLInputElement;
        fireEvent.change(minutes, { target: { value: "15" } });
        fireEvent.click(submitButton());

        expect((await screen.findByRole("alert")).textContent).toBe(
            "ログインの有効期限が切れました。ページを読み込み直して、ログインし直してください",
        );
        expect(fetchMock).not.toHaveBeenCalled();
        expect((screen.getByPlaceholderText("プレイヤー名") as HTMLInputElement).value).toBe(
            "Alice",
        );
        expect(minutes.value).toBe("15");
    });

    it("フィッシャーの加算も 0.5 秒のような小数をミリ秒にして送る", async () => {
        const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
            Response.json({ error: "RATE_LIMITED" }, { status: 429 }),
        );
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(timeDetails());
        fireEvent.click(screen.getByRole("radio", { name: "フィッシャー" }));
        fireEvent.change(screen.getByRole("spinbutton", { name: "持ち時間" }), {
            target: { value: "0.5" },
        });
        fireEvent.change(screen.getByRole("spinbutton", { name: "1 手ごとに加算" }), {
            target: { value: "0.5" },
        });
        fireEvent.click(submitButton());

        await waitFor(() => expect(fetchMock).toHaveBeenCalled());
        const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
        expect(body.settings.timeControl).toEqual({
            type: "fischer",
            initialMs: 30_000,
            fischerIncrementMs: 500,
        });
    });

    it.each([
        ["秒読み", "1e-11", /0\.001 分単位まで/],
        ["フィッシャー", "1e-11", /0\.001 分単位まで/],
        ["秒読み", "0", /両方 0 にはできません/],
        ["フィッシャー", "0", /「無制限」を選んでください/],
    ] as const)("%s で持ち時間 %s 分では作らず、理由を出す", (type, minutes, expected) => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(timeDetails());
        fireEvent.click(screen.getByRole("radio", { name: type }));
        fireEvent.change(screen.getByRole("spinbutton", { name: "持ち時間" }), {
            target: { value: minutes },
        });
        if (type === "秒読み") {
            fireEvent.change(screen.getByRole("spinbutton", { name: "秒読みの秒数" }), {
                target: { value: "0" },
            });
        }

        expect(describedText("持ち時間")).toMatch(expected);
        expect(submitButton().disabled).toBe(true);
        fireEvent.click(submitButton());
        expect(fetchMock).not.toHaveBeenCalled();
    });

    // inert は中の欄の属性に出ないので、包む fieldset で確かめる
    function isLocked(field: HTMLElement): boolean {
        return field.closest("fieldset[inert]") !== null;
    }

    function stubWaitingTurnstile(): {
        ask: () => void;
        pass: (token: string) => void;
        fail: () => void;
    } {
        vi.stubEnv("VITE_TURNSTILE_SITE_KEY", "sitekey-1");
        let callback: ((token: string) => void) | undefined;
        let interactive: (() => void) | undefined;
        let error: ((code: string) => void) | undefined;
        window.turnstile = {
            render: (_container, options) => {
                callback = options.callback;
                interactive = options["before-interactive-callback"];
                error = options["error-callback"];
                return "widget-1";
            },
            reset: () => undefined,
            remove: () => undefined,
        };
        return {
            ask: () => act(() => interactive?.()),
            pass: (token) => act(() => callback?.(token)),
            fail: () => act(() => error?.("300010")),
        };
    }

    it("確認を待つ間は設定を変えられず、断られたらまた変えられる", async () => {
        const turnstile = stubWaitingTurnstile();
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => Response.json({ error: "RATE_LIMITED" }, { status: 429 })),
        );
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(timeDetails());
        fireEvent.click(submitButton());
        await screen.findByRole("button", { name: "確認しています" });

        const fields = [
            screen.getByRole("spinbutton", { name: "持ち時間" }),
            screen.getByRole("radio", { name: "フィッシャー" }),
            screen.getByPlaceholderText("プレイヤー名"),
        ];
        expect(fields.map(isLocked)).toEqual([true, true, true]);

        turnstile.pass("token-1");
        await screen.findByRole("alert");

        expect(fields.map(isLocked)).toEqual([false, false, false]);
    });

    it("確認を済ませたあとに送る設定は、画面に出ている設定と同じ", async () => {
        const turnstile = stubWaitingTurnstile();
        const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
            Response.json({ error: "RATE_LIMITED" }, { status: 429 }),
        );
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(timeDetails());
        const minutes = screen.getByRole("spinbutton", { name: "持ち時間" }) as HTMLInputElement;
        fireEvent.change(minutes, { target: { value: "15" } });
        fireEvent.click(submitButton());
        await screen.findByRole("button", { name: "確認しています" });

        expect(isLocked(screen.getByRole("radio", { name: "フィッシャー" }))).toBe(true);
        expect(isLocked(minutes)).toBe(true);
        turnstile.pass("token-1");
        await waitFor(() => expect(fetchMock).toHaveBeenCalled());

        const body = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body));
        expect(screen.getByRole("radio", { name: "秒読み" })).toHaveProperty("checked", true);
        expect(minutes.value).toBe("15");
        expect(body.settings.timeControl).toMatchObject({ type: "byoyomi", initialMs: 900_000 });
        expect(body.turnstileToken).toBe("token-1");
    });

    it("サーバーの英語の理由はそのまま出さない", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () =>
                Response.json(
                    { error: "CREATE_FAILED", message: "Durable object exploded" },
                    { status: 500 },
                ),
            ),
        );
        render(<CreateRoomPage />);
        enterName();
        fireEvent.click(submitButton());

        expect((await screen.findByRole("alert")).textContent).toMatch(
            "ルームを作れませんでした。時間をおいてもう一度お試しください",
        );
        expect(screen.queryByText(/Durable object/)).toBeNull();
    });

    it("AI サポートの子の設定は、使わないときも出したまま無効にし、チェックで使えるようにする", () => {
        render(<CreateRoomPage />);
        const searchTime = screen.getByRole("spinbutton", { name: "1 回に考える時間" });
        expect(searchTime.closest("fieldset[disabled]")).not.toBeNull();

        fireEvent.click(screen.getByRole("checkbox", { name: "AI サポート" }));

        expect(searchTime.closest("fieldset[disabled]")).toBeNull();
    });

    it("待ったと AI サポートのチェックボックスは、機能の名前と、下の説明を説明として持つ", () => {
        render(<CreateRoomPage />);
        expect(
            screen.getByRole("checkbox", {
                name: "待った",
                description: "相手が認めると、直前の手を取り消せます",
            }),
        ).toBeTruthy();
        expect(
            screen.getByRole("checkbox", {
                name: "AI サポート",
                description: /^対局中に、AI ?へ候補手と評価値を聞けます。/,
            }),
        ).toBeTruthy();
    });

    it("パス権を「なし」にしても回数の欄は場所を取ったまま、隠して無効にする", () => {
        const { container } = render(<CreateRoomPage />);
        const hidden = container.querySelector<HTMLInputElement>("#pass-rights-count");
        expect(hidden?.disabled).toBe(true);
        expect(hidden?.value).toBe("");
        expect(hidden?.closest("[aria-hidden='true']")).not.toBeNull();

        fireEvent.click(screen.getByRole("radio", { name: "あり" }));

        const count = screen.getByRole("spinbutton", { name: "パス権の回数" }) as HTMLInputElement;
        expect(count.disabled).toBe(false);
        expect(count.value).toBe("1");
    });

    it("AI サポートを外すと理由は出さないが、使うときに出る理由で枠の高さを取っておく", () => {
        const { container } = render(<CreateRoomPage />);
        fireEvent.click(screen.getByRole("checkbox", { name: "AI サポート" }));
        fireEvent.change(screen.getByRole("spinbutton", { name: "1 回に考える時間" }), {
            target: { value: "0" },
        });
        const message = /考える時間は 1〜/;
        expect(screen.getByText(message, { selector: "p.text-destructive" })).toBeTruthy();

        fireEvent.click(screen.getByRole("checkbox", { name: "AI サポート" }));

        expect(screen.queryByText(message, { selector: "p.text-destructive" })).toBeNull();
        expect(reservedAiMessages(container).some((text) => message.test(text))).toBe(true);
    });

    it("回数を「何回でも」に戻しても、入れてある回数で出うる理由の分だけ枠の高さを取っておく", () => {
        const { container } = render(<CreateRoomPage />);
        enableLimitedAi("先手（▲）");
        fireEvent.change(screen.getByRole("spinbutton", { name: "先手（▲）が AI に聞ける回数" }), {
            target: { value: "-1" },
        });
        const message = "先手の回数は 0 以上の整数を入力してください";
        expect(screen.getByText(message, { selector: "p.text-destructive" })).toBeTruthy();

        const group = screen.getByRole("group", { name: "先手（▲）が AI に聞ける回数" });
        fireEvent.click(within(group).getByRole("radio", { name: "何回でも" }));

        expect(screen.queryByText(message, { selector: "p.text-destructive" })).toBeNull();
        expect(reservedAiMessages(container)).toContain(message);
    });
});
