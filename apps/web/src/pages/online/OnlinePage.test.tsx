import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

// @tanstack/react-router のモック
const mockNavigate = vi.fn();
vi.mock("@tanstack/react-router", () => ({
    Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
    useNavigate: () => mockNavigate,
    useLocation: () => ({ pathname: "/online" }),
}));

vi.mock("../../hooks/useAuthSession", () => ({
    useAuthSession: () => ({
        session: null,
        sessionError: null,
        isLoadingSession: false,
        refreshSession: vi.fn(),
    }),
}));

// @shogi/ui のモック（PositionPresetSelector と、PageHeader が使う Sheet 系）
vi.mock("@shogi/ui", () => ({
    PositionPresetSelector: ({
        value,
        onChange,
    }: {
        value: string;
        onChange: (v: string) => void;
    }) => (
        <select
            data-testid="position-preset"
            value={value}
            onChange={(e) => onChange(e.target.value)}
        >
            <option value="startpos">平手</option>
        </select>
    ),
    Sheet: ({ children }: { children: ReactNode }) => <>{children}</>,
    SheetTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
    SheetContent: ({ children }: { children: ReactNode }) => <>{children}</>,
    SheetTitle: ({ children }: { children: ReactNode }) => <>{children}</>,
}));

// import はモック設定後
const { default: OnlinePage } = await import("./OnlinePage");

describe("OnlinePage", () => {
    beforeEach(() => {
        mockNavigate.mockClear();
    });

    it("「ルームを作る」クリックで作成ページへ遷移する", () => {
        render(<OnlinePage />);
        fireEvent.click(screen.getByRole("button", { name: "ルームを作る" }));
        expect(mockNavigate).toHaveBeenCalledWith({ to: "/online/create" });
    });

    it("ルーム ID を入力して参加ボタンが有効になる", () => {
        render(<OnlinePage />);
        const input = screen.getByRole("textbox", { name: "招待リンクまたはルーム ID で参加" });
        const joinButton = screen.getByRole("button", { name: "参加する" }) as HTMLButtonElement;
        expect(joinButton.disabled).toBe(true);
        expect(
            screen.getByRole("button", { description: /英数字 6 文字の ID（例: Ab12Cd）/ }),
        ).toBe(joinButton);
        fireEvent.change(input, { target: { value: "abc123" } });
        expect(joinButton.disabled).toBe(false);
        expect(joinButton.hasAttribute("aria-describedby")).toBe(false);
    });

    it("招待リンクを貼ると、そこからルーム ID を取り出して遷移する", async () => {
        render(<OnlinePage />);
        fireEvent.change(
            screen.getByRole("textbox", { name: "招待リンクまたはルーム ID で参加" }),
            {
                target: { value: "https://example.com/online/Ab12Cd?seat=w" },
            },
        );
        expect(screen.getByText("ルーム Ab12Cd に参加します")).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: "参加する" }));
        await waitFor(() => {
            expect(mockNavigate).toHaveBeenCalledWith({
                to: "/online/$roomId",
                params: { roomId: "Ab12Cd" },
                search: { name: undefined, seat: undefined, mode: undefined },
            });
        });
    });

    it("ID の形でない値は参加させず、説明の枠に理由を出す", () => {
        render(<OnlinePage />);
        const input = screen.getByRole("textbox", { name: "招待リンクまたはルーム ID で参加" });
        fireEvent.change(input, { target: { value: "room-enter" } });
        fireEvent.keyDown(input, { key: "Enter" });

        expect(screen.getByText("英数字 6 文字を入れると参加できます")).toBeTruthy();
        expect(input.getAttribute("aria-invalid")).toBe("true");
        expect(mockNavigate).not.toHaveBeenCalled();
    });

    it("Enter キーでも参加できる", async () => {
        render(<OnlinePage />);
        const input = screen.getByRole("textbox", { name: "招待リンクまたはルーム ID で参加" });
        fireEvent.change(input, { target: { value: "abc123" } });
        fireEvent.keyDown(input, { key: "Enter" });

        await waitFor(() => {
            expect(mockNavigate).toHaveBeenCalledWith({
                to: "/online/$roomId",
                params: { roomId: "abc123" },
                search: { name: undefined, seat: undefined, mode: undefined },
            });
        });
    });
});
