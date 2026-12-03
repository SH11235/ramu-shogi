import type { PresetConfig } from "@shogi/app-core";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MatchNnueDownloadDialog } from "./MatchNnueDownloadDialog";

const RAMU: PresetConfig = {
    presetKey: "ramu",
    displayName: "RAMU",
    description: "",
    url: "https://example.com/ramu.bin",
    size: 1024 * 1024,
    sha256: "hash",
    license: "MIT",
    releasedAt: "2026-11-01",
    recommendedFvScale: 14,
};

const state = (overrides: { busy?: boolean; error?: string | null }) => ({
    presets: [RAMU],
    busy: false,
    progress: null,
    completedBytes: 0,
    error: null,
    cancel: vi.fn(),
    download: vi.fn(async () => {}),
    stop: vi.fn(),
    ...overrides,
});

afterEach(cleanup);

describe("MatchNnueDownloadDialog", () => {
    it("どの状態でもボタンは 2 つで、状態が変わると次に押すボタンへフォーカスを移す", () => {
        const { rerender } = render(<MatchNnueDownloadDialog state={state({})} />);
        const buttonCount = () => screen.getAllByRole("button").filter((b) => b.textContent).length;
        const before = buttonCount();

        rerender(<MatchNnueDownloadDialog state={state({ busy: true })} />);
        const stop = screen.getByRole("button", { name: "ダウンロードをやめる" });
        expect(document.activeElement).toBe(stop);
        expect(buttonCount()).toBe(before);

        rerender(
            <MatchNnueDownloadDialog
                state={state({ error: "通信が止まったため、中断しました" })}
            />,
        );
        expect(document.activeElement).toBe(screen.getByRole("button", { name: "再試行" }));
        expect(buttonCount()).toBe(before);
        expect(screen.getByRole("alert").textContent).toContain("通信が止まった");
    });

    it("別の確認を開いている間は出さず、閉じたら出す", () => {
        const held = state({});
        const { rerender } = render(<MatchNnueDownloadDialog state={held} hold />);
        expect(screen.queryByRole("dialog")).toBeNull();
        rerender(<MatchNnueDownloadDialog state={held} hold={false} />);
        expect(screen.getByRole("dialog")).toBeTruthy();
        expect(held.cancel).not.toHaveBeenCalled();
    });
});
