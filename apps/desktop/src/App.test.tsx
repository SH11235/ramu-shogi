import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";
import App from "./App";
import { createTestRuntime, testJob } from "./tools/testSupport";

it("終了の知らせを盤の配置から外し、一覧を読む間は準備中と示す", async () => {
    const { runtime } = createTestRuntime({
        descriptions: {},
        jobs: [
            {
                detail: testJob({
                    job_id: "done",
                    state: "finished",
                    outcome: "completed",
                    seen: false,
                }),
                stdout: "",
                stderr: "",
                speed: 0,
            },
        ],
    });
    runtime.client.listTools = () => new Promise(() => {});
    render(<App toolsRuntime={runtime} />);
    expect(
        (await screen.findByText(/アプリを閉じている間/)).closest(
            ".fixed.bottom-12.ml-auto.max-w-sm.z-notice",
        ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "ツール" }));
    expect(await screen.findByText("ツールを準備しています。")).toBeTruthy();
});

import { RshogiViewerListView } from "./components/rshogi-viewer/RshogiViewerListView";

vi.hoisted(() => vi.stubEnv("VITE_RSHOGI_API_BASE", ""));

vi.mock("@shogi/ui", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@shogi/ui")>()),
    NnueProvider: ({ children }: { children: ReactNode }) => children,
    EngineControlPanel: () => null,
    ShogiMatch: ({
        onOpenEngineManager,
    }: {
        onOpenEngineManager: (openLibrary: () => void) => void;
    }) => (
        <button type="button" onClick={() => onOpenEngineManager(vi.fn())}>
            エンジンの管理
        </button>
    ),
    StudyPositionEditor: ({ onCancel }: { onCancel: () => void }) => (
        <button type="button" onClick={onCancel}>
            編集をやめる
        </button>
    ),
    RshogiCsaViewer: () => null,
    RshogiCsaLiveViewer: () => null,
}));

vi.mock("@shogi/engine-tauri", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@shogi/engine-tauri")>()),
    createEngineRegistryService: () => ({ list: async () => [] }),
    getNativeBatchParallelism: async () => 1,
}));

it("棋譜の詳細から一覧へ戻ると適用した検索条件を復元し、すべて外すと全件に戻る", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "rshogi viewer" }));
    fireEvent.change(screen.getByRole("textbox", { name: "対局者名" }), {
        target: { value: "GreatBlue" },
    });
    fireEvent.submit(screen.getByRole("form", { name: "棋譜検索" }));
    const results = await screen.findByRole("region", { name: "検索結果" });
    fireEvent.click(await within(results).findByRole("button", { name: /GreatBlue/ }));
    fireEvent.click(await screen.findByRole("button", { name: /一覧へ戻る/ }));

    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "対局者名" }).value).toBe(
        "GreatBlue",
    );
    const restored = await screen.findByRole("region", { name: "検索結果" });
    const restoredRow = await within(restored).findByRole("button", { name: /GreatBlue/ });
    expect(document.activeElement).toBe(restoredRow);
    fireEvent.click(screen.getByRole("button", { name: "すべて外す" }));
    expect(await screen.findByRole("region", { name: "棋譜一覧" })).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "対局者名" }).value).toBe("");
});

it("進行中の対局から戻ると元の行に戻り、ローカル対局から開き直した場合は戻らない", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "rshogi viewer" }));
    fireEvent.click(await screen.findByRole("button", { name: /^進行中の対局 \d/ }));
    const liveRow = await screen.findByRole("button", { name: /Challenger-A/ });
    liveRow.focus();
    fireEvent.click(liveRow);
    expect(screen.getByText("rshogi viewer (live)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /一覧へ戻る/ }));
    const restoredRow = await screen.findByRole("button", { name: /Challenger-A/ });
    expect(document.activeElement).toBe(restoredRow);

    fireEvent.click(screen.getByRole("button", { name: /ローカル対局へ戻る/ }));
    fireEvent.click(screen.getByRole("button", { name: "rshogi viewer" }));
    fireEvent.click(await screen.findByRole("button", { name: /^進行中の対局 \d/ }));
    const freshRow = await screen.findByRole("button", { name: /Challenger-A/ });
    expect(document.activeElement).not.toBe(freshRow);
});

it("すでに別の操作に置かれたフォーカスを観戦一覧の行へ移さない", async () => {
    render(<button type="button">別の操作</button>);
    const other = screen.getByRole("button", { name: "別の操作" });
    other.focus();
    const noop = () => {};
    render(
        <RshogiViewerListView
            returnTo={{
                gameId: "live-lobby-cross-fischer-1777400000000",
                live: true,
                viewportTop: 0,
            }}
            search={{ live: 1 }}
            onSearchChange={noop}
            onBackToLocal={noop}
            onSelectGame={noop}
        />,
    );
    expect(await screen.findByRole("button", { name: /Challenger-A/ })).toBeTruthy();
    expect(document.activeElement).toBe(other);
});

it("外部エンジン管理をダイアログで開き、閉じると設定を開いたボタンに戻る", async () => {
    render(<App />);
    const open = screen.getByRole("button", { name: "エンジンの管理" });
    open.focus();
    fireEvent.click(open);
    const dialog = await screen.findByRole("dialog", { name: "エンジンの管理" });
    expect(within(dialog).getByRole("button", { name: "実行ファイルを登録…" })).toBeTruthy();
    await waitFor(() =>
        expect(document.activeElement).toBe(
            within(dialog).getByRole("heading", { name: "エンジンの管理" }),
        ),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "閉じる" }));
    await waitFor(() => expect(document.activeElement).toBe(open));
});

it("研究ノートの一覧から局面を並べる画面を開き、やめると一覧へ戻る", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "研究ノート" }));
    fireEvent.click(await screen.findByRole("button", { name: "局面を並べて作る" }));
    expect(screen.queryByRole("button", { name: "局面を並べて作る" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "編集をやめる" }));
    expect(await screen.findByRole("button", { name: "局面を並べて作る" })).toBeTruthy();
});
