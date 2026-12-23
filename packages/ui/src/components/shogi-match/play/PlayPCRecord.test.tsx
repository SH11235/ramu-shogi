import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_DISPLAY_SETTINGS } from "../types";
import { PlayPCRecord } from "./PlayPCRecord";

vi.mock("../contexts/NavigationContext", () => ({
    useNavigation: () => ({
        kifMoves: [
            {
                ply: 1,
                displayText: "☗7六歩",
                elapsedMs: 3200,
                engineSearch: { depth: 18, nodes: 416000 },
            },
            { ply: 2, displayText: "☖3四歩" },
        ],
        navigationState: { currentPly: 1 },
        handlePlySelect: vi.fn(),
    }),
}));

let initial = DEFAULT_DISPLAY_SETTINGS;
vi.mock("../contexts/MatchStateContext", () => ({
    useMatchState: () => {
        const [displaySettings, onDisplaySettingsChange] = useState(initial);
        return { displaySettings, onDisplaySettingsChange };
    },
}));
vi.mock("./PlayEngineReading", () => ({ PlayKifuReading: () => <div>上部の読み</div> }));

afterEach(() => {
    cleanup();
    initial = DEFAULT_DISPLAY_SETTINGS;
});

describe("PlayPCRecord", () => {
    it("棋譜の列だけを切り替え、上部の読みと現在の手を変えない", () => {
        render(<PlayPCRecord phase="playing" hasEngine />);
        const toggle = screen.getByRole("checkbox", { name: /深さ.*局面/ });
        const current = screen.getByRole("listitem");
        expect(current.textContent).toBe("1☗7六歩3.2秒");
        fireEvent.click(toggle);
        expect(current.textContent).toBe("1☗7六歩3.2秒1841.6万");
        expect(current.querySelector('[aria-current="true"]')).not.toBeNull();
        expect(screen.getByText("上部の読み")).toBeTruthy();
        fireEvent.click(toggle);
        expect(current.textContent).toBe("1☗7六歩3.2秒");
    });

    it("上部を隠していても保存済みの列を終局後に表示する", () => {
        initial = { ...initial, showEngineReading: false, showKifuSearch: true };
        render(<PlayPCRecord phase="finished" hasEngine />);
        expect(screen.queryByText("上部の読み")).toBeNull();
        expect(screen.getByText("41.6万")).toBeTruthy();
        expect(screen.getAllByRole("button")).toHaveLength(2);
    });

    it("人同士の対局では設定がオンでも探索列と切り替えを出さない", () => {
        initial = { ...initial, showKifuSearch: true };
        render(<PlayPCRecord phase="paused" hasEngine={false} />);
        expect(screen.queryByRole("checkbox")).toBeNull();
        expect(screen.queryByText("41.6万")).toBeNull();
    });
});
