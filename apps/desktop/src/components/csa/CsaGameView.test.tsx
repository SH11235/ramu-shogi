import { invoke } from "@tauri-apps/api/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { CsaGameView } from "./CsaGameView";

vi.mock("@tauri-apps/api/core", () => ({
    invoke: vi.fn(async (command: string) => {
        if (command === "csa_load_config")
            return {
                server: { host: "saved.example", user_id: "saved", password: "fixture" },
                engine: { type: "builtin" },
            };
        if (command === "usi_engine_list") return [];
        if (command === "csa_start") throw new Error("connection refused");
    }),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn(async () => () => {}) }));

it("認証失敗の再試行で直前の接続先を保持し、明示的な保存は行わない", async () => {
    render(<CsaGameView onBackToLocal={vi.fn()} />);
    const host = screen.getByLabelText<HTMLInputElement>("ホスト");
    await waitFor(() => expect(host.value).toBe("saved.example"));
    fireEvent.change(host, { target: { value: "retry.example" } });
    fireEvent.change(screen.getByLabelText("ユーザーID"), { target: { value: "retry-user" } });
    fireEvent.click(screen.getByRole("button", { name: "接続" }));
    fireEvent.click(await screen.findByRole("button", { name: "再試行" }));
    expect(screen.getByLabelText<HTMLInputElement>("ホスト").value).toBe("retry.example");
    expect(screen.getByLabelText<HTMLInputElement>("ユーザーID").value).toBe("retry-user");
    expect(vi.mocked(invoke).mock.calls.filter(([cmd]) => cmd === "csa_load_config")).toHaveLength(
        1,
    );
    expect(vi.mocked(invoke).mock.calls.some(([cmd]) => cmd === "csa_save_config")).toBe(false);
});
