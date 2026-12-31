import { configure, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

// 開始局面の選択欄は本物を使い、欄の誤りが作成ボタンまで伝わるかを確かめる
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
    syncProfileDisplayNameIfNeeded: () => Promise.resolve(),
}));

vi.mock("../../components/HeaderNav", () => ({ HeaderNav: () => null }));

const { default: CreateRoomPage } = await import("./CreateRoomPage");

const VALID_SFEN = "4k4/9/9/9/9/9/9/9/4K4 b - 1";

configure({ defaultIgnore: "script, style, [aria-hidden='true']" });

afterEach(() => {
    vi.unstubAllGlobals();
});

function chooseCustomSfen(): void {
    fireEvent.click(screen.getByRole("combobox", { name: "開始局面を選択" }));
    fireEvent.keyDown(screen.getByRole("option", { name: "SFEN 直接入力" }), { key: "Enter" });
}

describe("CreateRoomPage の SFEN 直接入力", () => {
    it("正しい局面を入れたあとで誤りにしたら、直前の局面では作らず、押すと平手に戻して作る", async () => {
        const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
            Response.json({ error: "RATE_LIMITED" }, { status: 429 }),
        );
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        fireEvent.change(screen.getByPlaceholderText("プレイヤー名"), {
            target: { value: "Alice" },
        });
        chooseCustomSfen();
        const sfen = screen.getByRole("textbox", { name: "開始局面の SFEN" });
        fireEvent.change(sfen, { target: { value: VALID_SFEN } });
        expect(screen.getByRole("button", { name: "ルームを作る" })).toBeTruthy();

        fireEvent.change(sfen, { target: { value: "4k4/9/9 x" } });

        expect(screen.queryByRole("button", { name: "ルームを作る" })).toBeNull();
        fireEvent.click(
            screen.getByRole("button", {
                name: "平手に戻して作る",
                description: "正しい SFEN を入れると、その局面で作れます",
            }),
        );
        await screen.findByRole("alert");
        expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body)).settings.startSfen).toBe(
            "startpos",
        );
        expect(screen.getByRole("combobox", { name: "開始局面を選択" }).textContent).toBe("平手");
        expect(screen.getByRole("button", { name: "ルームを作る" })).toBeTruthy();
    });

    it("断られたあとで SFEN を誤りに直したら、前の理由ではなく今の入力の理由を出す", async () => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => Response.json({ error: "RATE_LIMITED" }, { status: 429 })),
        );
        render(<CreateRoomPage />);
        fireEvent.change(screen.getByPlaceholderText("プレイヤー名"), {
            target: { value: "Alice" },
        });
        chooseCustomSfen();
        const sfen = screen.getByRole("textbox", { name: "開始局面の SFEN" });
        fireEvent.change(sfen, { target: { value: VALID_SFEN } });
        fireEvent.click(screen.getByRole("button", { name: "ルームを作る" }));
        expect((await screen.findByRole("alert")).textContent).toMatch(/操作が多すぎます/);

        fireEvent.change(sfen, { target: { value: "4k4/9/9 x" } });

        expect(screen.queryByRole("alert")).toBeNull();
        expect(screen.getByText("正しい SFEN を入れると、その局面で作れます")).toBeTruthy();
    });

    it("SFEN の欄は説明と誤りの枠に結ばれている", () => {
        render(<CreateRoomPage />);
        chooseCustomSfen();
        const sfen = screen.getByRole("textbox", { name: "開始局面の SFEN" });
        const message = document.getElementById(sfen.getAttribute("aria-describedby") ?? "");
        expect(message?.textContent).toMatch(/盤面・手番・持ち駒・手数/);

        fireEvent.change(sfen, { target: { value: `sfen ${VALID_SFEN} moves 7g7f` } });
        expect(message?.textContent).toMatch(/先頭の sfen や後ろの moves は外してください/);
    });
});
