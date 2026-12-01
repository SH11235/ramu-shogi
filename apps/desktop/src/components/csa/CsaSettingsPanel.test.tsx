import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CsaSettingsPanel } from "./CsaSettingsPanel";

vi.mock("@tauri-apps/api/core", () => ({
    invoke: vi.fn(async (command: string) => (command === "usi_engine_list" ? [] : null)),
}));

describe("CSA対局の設定", () => {
    it("表示された項目名で接続先とエンジン設定を操作できる", () => {
        render(<CsaSettingsPanel onStart={vi.fn()} />);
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
