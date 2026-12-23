import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { pvMoveText } from "../../../notation/moveDisplay";
import type { PlayPhase } from "../ShogiMatchContext";
import { PlayBarReading, PlayKifuReading, StatsText } from "./PlayEngineReading";

let phase: PlayPhase = "finished";
let currentPly = 0;

vi.mock("../ShogiMatchContext", () => ({ useShogiMatchConfig: () => ({ play: { phase } }) }));
vi.mock("../contexts/MatchStateContext", () => ({
    useMatchState: () => ({
        sides: { sente: { role: "human" }, gote: { role: "engine" } },
        displaySettings: { showKifuEval: true },
    }),
}));
vi.mock("../contexts/NavigationContext", () => ({
    useNavigation: () => ({
        kifMoves: [
            { ply: 1, displayText: "☗7六歩(77)", usiMove: "7g7f" },
            {
                ply: 2,
                displayText: "☖3四歩(33)",
                usiMove: "3c3d",
                engineSearch: { depth: 12, scoreCp: 45 },
            },
            { ply: 3, displayText: "☗2六歩(27)", usiMove: "2g2f" },
        ],
        navigationState: { currentPly },
        positionHistory: [],
    }),
}));

describe("PlayKifuReading", () => {
    beforeEach(() => {
        phase = "finished";
    });
    const textAt = (ply: number) => {
        currentPly = ply;
        const { container, unmount } = render(<PlayKifuReading />);
        const text = container.textContent ?? "";
        unmount();
        return text;
    };

    it("終局後は、人が指した手に前の AI の手の値を出さない", () => {
        expect(textAt(2)).toContain("+45");
        expect(textAt(3)).toContain("3手目 ☗2六歩");
        expect(textAt(3)).toContain("—");
        expect(textAt(3)).not.toContain("45");
        expect(textAt(0)).toContain("開始局面");
        expect(textAt(0)).not.toContain("45");
    });

    it("対局中は、AI が指した直前の手の値を残す", () => {
        phase = "playing";
        expect(textAt(3)).toContain("+45");
    });
});

describe("PlayBarReading", () => {
    const shownAt = (ply: number) => {
        currentPly = ply;
        const { container, unmount } = render(<PlayBarReading owner="gote" />);
        const shown = container.textContent?.includes("12") ?? false;
        unmount();
        return shown;
    };

    it("終局後は、AI が指した手の局面でだけ読みを開ける", () => {
        phase = "finished";
        expect(shownAt(2)).toBe(true);
        expect(shownAt(3)).toBe(false);
    });

    it("対局中は、AI の直前の手の読みを開ける", () => {
        phase = "playing";
        expect(shownAt(3)).toBe(true);
    });
});

describe("pvMoveText", () => {
    it("drops the origin square", () => {
        expect(pvMoveText("☗7六歩(77)")).toBe("☗7六歩");
    });

    it("closes the full-width gap after 同 so a move is not split across lines", () => {
        expect(pvMoveText("☖同　歩(23)")).toBe("☖同歩");
        expect(pvMoveText("☗同　飛成(28)")).toBe("☗同飛成");
    });

    it("leaves drops untouched", () => {
        expect(pvMoveText("☗5五角打")).toBe("☗5五角打");
    });
});

describe("StatsText", () => {
    it("keeps each separator at the head of the next part so no line ends with it", () => {
        const { container } = render(
            <p>
                <StatsText reading={{ depth: 18, nodes: 15_070_000, nps: 2_020_000 }} />
            </p>,
        );
        const parts = [...container.querySelectorAll("span")].map((span) => span.textContent);
        expect(parts).toEqual(["深さ 18", "・1507万局面", "・202万局面/秒"]);
        expect(container.querySelector("p")?.lastChild?.nodeName).toBe("SPAN");
    });
});

describe("StatsText の深さ", () => {
    it("「深さ 18」と「（最大 26）」の間では折り返せる", () => {
        const { container } = render(
            <p>
                <StatsText reading={{ depth: 18, seldepth: 26, nodes: 520_000 }} />
            </p>,
        );
        const parts = [...container.querySelectorAll("span")].map((span) => span.textContent);
        expect(parts).toEqual(["深さ 18", "（最大 26）", "・52万局面"]);
        expect(container.querySelectorAll("wbr")).toHaveLength(2);
    });
});
