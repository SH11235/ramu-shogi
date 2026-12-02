import { invoke } from "@tauri-apps/api/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CsaSettingsPanel } from "./CsaSettingsPanel";

vi.mock("@tauri-apps/api/core", () => ({
    invoke: vi.fn(async (command: string) => (command === "usi_engine_list" ? [] : null)),
}));

describe("CSA対局の設定", () => {
    it("表示された項目名で接続先とエンジン設定を操作できる", async () => {
        render(<CsaSettingsPanel onStart={vi.fn()} />);
        await waitFor(() =>
            expect(
                screen.getByRole<HTMLFieldSetElement>("group", { name: "CSA接続設定" }).disabled,
            ).toBe(false),
        );
        for (const label of [
            "ホスト",
            "ポート",
            "ユーザーID",
            "パスワード",
            "マージン (ms)",
            "連続対局数",
            "保存先ディレクトリ",
        ]) {
            expect(screen.getByLabelText(label).tagName).toBe("INPUT");
        }
        expect(screen.getByRole("combobox", { name: "エンジン種別" })).toBeTruthy();
        expect(screen.getByRole("combobox", { name: "外部エンジン" })).toBeTruthy();
        expect(screen.getByRole("switch", { name: "Ponder（先読み）" })).toBeTruthy();
        const floodgate = screen.getByRole("switch", { name: "Floodgate モード" });
        fireEvent.click(screen.getByText("Floodgate モード"));
        expect(floodgate.getAttribute("aria-checked")).toBe("true");
    });
});

it("保存設定の取得中は入力を保護し、取得失敗後も手入力で接続先を指定できる", async () => {
    let fail = (_reason: Error) => {};
    vi.mocked(invoke).mockImplementationOnce(
        () =>
            new Promise<never>((_resolve, reject) => {
                fail = reject;
            }),
    );
    render(<CsaSettingsPanel onStart={vi.fn()} />);
    const fields = screen.getByRole<HTMLFieldSetElement>("group", { name: "CSA接続設定" });
    expect(fields.disabled).toBe(true);
    expect(screen.getByRole("status").textContent).toContain("読み込み中");
    fail(new Error("could not read config"));
    await waitFor(() => expect(fields.disabled).toBe(false));
    expect(screen.getByRole("status").textContent).toContain("手入力で接続できます");
    const host = screen.getByLabelText<HTMLInputElement>("ホスト");
    fireEvent.change(host, { target: { value: "retry.example" } });
    expect(host.value).toBe("retry.example");
});
