import { describe, expect, it } from "vitest";
import { pvMoveText } from "./PlayEngineReading";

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
