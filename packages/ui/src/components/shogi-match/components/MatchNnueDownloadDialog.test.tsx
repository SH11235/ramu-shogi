import type { PresetConfig } from "@shogi/app-core";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MatchNnueDownloadDialog } from "./MatchNnueDownloadDialog";

const state = {
    presets: [{ presetKey: "ramu", displayName: "RAMU", size: 1_000_000 } as PresetConfig],
    busy: false,
    progress: null,
    completedBytes: 0,
    error: null,
    cancel: vi.fn(),
    download: vi.fn(async () => {}),
};

describe("MatchNnueDownloadDialog", () => {
    it("別の確認を開いている間は出さず、閉じたら出す", () => {
        const { rerender } = render(<MatchNnueDownloadDialog state={state} hold />);
        expect(screen.queryByRole("dialog")).toBeNull();
        rerender(<MatchNnueDownloadDialog state={state} hold={false} />);
        expect(screen.getByRole("dialog")).toBeTruthy();
        expect(state.cancel).not.toHaveBeenCalled();
    });
});
