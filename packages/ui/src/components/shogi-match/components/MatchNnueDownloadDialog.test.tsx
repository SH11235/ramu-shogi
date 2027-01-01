import type { NnueDownloadProgress, PresetConfig } from "@shogi/app-core";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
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

const COCO: PresetConfig = { ...RAMU, presetKey: "coco", displayName: "COCO" };

const state = (
    overrides: {
        busy?: boolean;
        error?: string | null;
        presets?: PresetConfig[];
        requested?: PresetConfig[];
        ready?: boolean;
        progress?: NnueDownloadProgress | null;
    } = {},
) => ({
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
    it("進み具合の棒は、共通の部品で 0〜100 の値を出す", () => {
        const mb = 1024 * 1024;
        render(
            <MatchNnueDownloadDialog
                state={state({
                    busy: true,
                    progress: {
                        loaded: mb / 4,
                        total: mb,
                        phase: "downloading",
                        targetKey: "ramu",
                    },
                })}
            />,
        );
        const bar = screen.getByRole("progressbar", { name: "AIのダウンロード進捗" });
        expect(bar.tagName).toBe("DIV");
        expect(bar.getAttribute("aria-valuenow")).toBe("25");
        expect(bar.firstElementChild?.className).toContain("bg-wafuu-shu");
    });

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

    it("保存中も「ダウンロードをやめる」にフォーカスを保ち、押しても止めない", () => {
        const both = { presets: [COCO, RAMU], requested: [COCO, RAMU] };
        const { rerender } = render(<MatchNnueDownloadDialog state={state(both)} />);
        rerender(<MatchNnueDownloadDialog state={state({ ...both, busy: true })} />);
        const stop = screen.getByRole("button", { name: "ダウンロードをやめる" });
        expect(document.activeElement).toBe(stop);

        const saving = state({
            ...both,
            busy: true,
            progress: { loaded: 1, total: 1, phase: "saving", targetKey: "coco" },
        });
        rerender(<MatchNnueDownloadDialog state={saving} />);
        expect(stop.getAttribute("aria-disabled")).toBe("true");
        expect(document.activeElement).toBe(stop);
        fireEvent.click(stop);
        expect(saving.stop).not.toHaveBeenCalled();

        const next = state({
            ...both,
            busy: true,
            progress: { loaded: 0, total: 1, phase: "downloading", targetKey: "ramu" },
        });
        rerender(<MatchNnueDownloadDialog state={next} />);
        expect(document.activeElement).toBe(stop);
        fireEvent.click(stop);
        expect(next.stop).toHaveBeenCalledOnce();
    });

    it("一部を保存しても明細の行は残し、保存した AI は「保存済み」と出す", () => {
        render(
            <MatchNnueDownloadDialog state={state({ presets: [RAMU], requested: [COCO, RAMU] })} />,
        );
        const rows = screen.getAllByRole("listitem").map((row) => row.textContent);
        expect(rows).toEqual(["COCO保存済み", "RAMU1 MB"]);
    });

    it("すべてそろった確認では、ダウンロードせずに始めるボタンを出す", () => {
        render(<MatchNnueDownloadDialog state={state({ ready: true })} />);
        expect(screen.getByRole("heading", { name: "AIの準備ができました" })).toBeTruthy();
        expect(screen.getByRole("button", { name: "対局開始" })).toBeTruthy();
    });

    it("準備完了のあとに失敗したら、見出しも失敗と同じ段階（ダウンロードの確認）から出す", () => {
        render(
            <MatchNnueDownloadDialog
                state={state({ ready: true, error: "読み取りに失敗しました" })}
            />,
        );
        expect(screen.getByRole("heading", { name: "RAMUをダウンロードしますか？" })).toBeTruthy();
        expect(screen.getByRole("button", { name: "再試行" })).toBeTruthy();
        expect(screen.getByRole("alert").textContent).toBe("読み取りに失敗しました");
    });

    it("進み具合と失敗の知らせは説明と同じ場所に重ね、説明の高さは残す（ボタンが動かない）", () => {
        const { rerender } = render(<MatchNnueDownloadDialog state={state()} />);
        const description = screen.getByText(/のダウンロードが必要です/).closest("p");
        const isHidden = () => description?.classList.contains("invisible");
        expect(isHidden()).toBe(false);

        rerender(<MatchNnueDownloadDialog state={state({ busy: true })} />);
        expect(isHidden()).toBe(true);
        expect(description?.parentElement?.contains(screen.getByRole("progressbar"))).toBe(true);

        rerender(<MatchNnueDownloadDialog state={state({ error: "通信が止まりました" })} />);
        expect(isHidden()).toBe(true);
        expect(description?.parentElement?.contains(screen.getByRole("alert"))).toBe(true);
    });
});
