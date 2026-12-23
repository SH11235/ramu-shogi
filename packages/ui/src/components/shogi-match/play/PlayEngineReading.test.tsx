import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { pvMoveText } from "../../../notation/moveDisplay";
import { StatsText } from "./PlayEngineReading";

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
