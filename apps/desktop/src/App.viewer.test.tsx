import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import App from "./App";

vi.hoisted(() => vi.stubEnv("VITE_RSHOGI_API_BASE", "https://viewer.test"));

vi.mock("@shogi/ui", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@shogi/ui")>()),
    NnueProvider: ({ children }: { children: ReactNode }) => children,
    EngineControlPanel: () => null,
    ShogiMatch: () => null,
    RshogiCsaViewer: () => null,
    RshogiCsaLiveViewer: () => null,
}));

vi.mock("@shogi/engine-tauri", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@shogi/engine-tauri")>()),
    createEngineRegistryService: () => ({ list: async () => [] }),
    getNativeBatchParallelism: async () => 1,
}));

const rows = (prefix: string, start: number) =>
    Array.from({ length: 5 }, (_, index) => ({
        game_id: `${prefix}-${start + index}`,
        black_handle: `${prefix}-${start + index}`,
        white_handle: "RAMU",
    }));

beforeEach(() => {
    vi.stubGlobal("fetch", async (input: string) => {
        const url = new URL(input);
        const cursor = Number(url.searchParams.get("cursor") ?? 0);
        const next_cursor = cursor === 0 ? "5" : undefined;
        if (url.pathname.endsWith("/events")) return Response.json({ events: [] });
        return Response.json(
            url.pathname.endsWith("/live")
                ? { live_games: rows("live", cursor), next_cursor }
                : { games: rows("done", cursor), next_cursor },
        );
    });
});

afterEach(() => vi.unstubAllGlobals());

it.each([
    { list: "終局済み", row: "done-7", opensLive: false },
    { list: "進行中", row: "live-7", opensLive: true },
])("続きまで読んだ $list の一覧から棋譜を開いて戻ると、その行に戻る", async (c) => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "rshogi viewer" }));
    if (c.opensLive) {
        fireEvent.click(await screen.findByRole("button", { name: /^進行中の対局 \d/ }));
    }
    await waitFor(() =>
        expect(
            screen.getByRole("button", { name: "もっと見る" }).getAttribute("aria-disabled"),
        ).toBeNull(),
    );
    fireEvent.click(screen.getByRole("button", { name: "もっと見る" }));
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(c.row) }));
    fireEvent.click(await screen.findByRole("button", { name: /一覧へ戻る/ }));
    const row = await screen.findByRole("button", { name: new RegExp(c.row) });
    expect(document.activeElement).toBe(row);

    fireEvent.click(screen.getByRole("button", { name: /ローカル対局へ戻る/ }));
    fireEvent.click(screen.getByRole("button", { name: "rshogi viewer" }));
    await screen.findByRole("button", { name: /done-0 / });
    expect(screen.queryByRole("button", { name: new RegExp(c.row) })).toBeNull();
});

it("検索に使えない日付は、棋譜を開いて戻っても残る", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "rshogi viewer" }));
    fireEvent.change(screen.getByLabelText("終局した日（この日から）"), {
        target: { value: "0020-12-20" },
    });
    fireEvent.click(await screen.findByRole("button", { name: /done-0 / }));
    fireEvent.click(await screen.findByRole("button", { name: /一覧へ戻る/ }));
    expect(screen.getByLabelText<HTMLInputElement>("終局した日（この日から）").value).toBe(
        "0020-12-20",
    );
});
