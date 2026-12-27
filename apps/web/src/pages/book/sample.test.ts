import { describe, expect, it } from "vitest";
import { walkLine } from "./positions";
import { SAMPLE_OPENINGS, sampleLine, sampleView } from "./sample";

describe("見本の戦型", () => {
    it.each(SAMPLE_OPENINGS)("%s の手順は最後まで指せる", (opening) => {
        const line = sampleLine(opening);
        expect(walkLine(line)).toHaveLength(line.moves.length + 1);
    });

    it("後手の戦型だけ、後手を手前にする", () => {
        const flipped = SAMPLE_OPENINGS.filter((name) => sampleView(name).flipped);
        expect(flipped).toEqual(["nakabisha", "gangi"]);
    });
});
