import { fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import App from "./App";

vi.mock("@shogi/ui", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@shogi/ui")>()),
    NnueProvider: ({ children }: { children: ReactNode }) => children,
    EngineControlPanel: () => null,
    ShogiMatch: () => null,
    RshogiCsaViewer: () => null,
}));

vi.mock("@shogi/engine-tauri", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@shogi/engine-tauri")>()),
    createEngineRegistryService: () => ({ list: async () => [] }),
    getNativeBatchParallelism: async () => 1,
}));

it("棋譜の詳細から一覧へ戻ると適用した検索条件を復元し、クリアで全件に戻る", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "rshogi viewer" }));
    fireEvent.change(screen.getByRole("textbox", { name: "名前" }), {
        target: { value: "GreatBlue" },
    });
    fireEvent.click(screen.getByRole("button", { name: "検索" }));
    const results = await screen.findByRole("group", { name: "検索結果" });
    fireEvent.click(await within(results).findByRole("button", { name: /GreatBlue/ }));
    fireEvent.click(await screen.findByRole("button", { name: /一覧へ戻る/ }));

    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "名前" }).value).toBe("GreatBlue");
    const restored = await screen.findByRole("group", { name: "検索結果" });
    expect(await within(restored).findByRole("button", { name: /GreatBlue/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "クリア" }));
    expect(await screen.findByRole("group", { name: "棋譜一覧" })).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "名前" }).value).toBe("");
});
