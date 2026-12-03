import { fireEvent, render, screen } from "@testing-library/react";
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

afterEach(() => {
    vi.unstubAllGlobals();
});

function chooseCustomSfen(): void {
    fireEvent.click(screen.getByRole("combobox", { name: "開始局面を選択" }));
    fireEvent.keyDown(screen.getByRole("option", { name: "SFEN 直接入力" }), { key: "Enter" });
}

describe("CreateRoomPage の SFEN 直接入力", () => {
    it("正しい局面を入れたあとで誤りにしたら、直前の局面で部屋を作らない", () => {
        const fetchMock = vi.fn();
        vi.stubGlobal("fetch", fetchMock);
        render(<CreateRoomPage />);
        fireEvent.change(screen.getByPlaceholderText("プレイヤー名"), {
            target: { value: "Alice" },
        });
        chooseCustomSfen();
        const sfen = screen.getByRole("textbox", { name: "開始局面の SFEN" });
        const submit = screen.getByRole("button", { name: "部屋を作る" }) as HTMLButtonElement;

        fireEvent.change(sfen, { target: { value: VALID_SFEN } });
        expect(submit.disabled).toBe(false);

        fireEvent.change(sfen, { target: { value: "4k4/9/9 x" } });

        expect(submit.disabled).toBe(true);
        expect(screen.getByText("開始局面の SFEN を正しく入れると部屋を作れます")).toBeTruthy();
        fireEvent.click(submit);
        expect(fetchMock).not.toHaveBeenCalled();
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
