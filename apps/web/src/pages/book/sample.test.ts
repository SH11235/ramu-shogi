import { describe, expect, it } from "vitest";
import { walkLine } from "./positions";
import { SAMPLE_ID, SAMPLE_OPENINGS, sampleLine, sampleView, searchFor } from "./sample";
import { choose, goTo, setPanel, startView } from "./view";

describe("見本の戦型", () => {
    it.each(SAMPLE_OPENINGS)("%s の手順は最後まで指せる", (opening) => {
        const line = sampleLine(opening);
        expect(walkLine(line)).toHaveLength(line.moves.length + 1);
    });

    it("後手の戦型だけ、後手を手前にする", () => {
        const flipped = SAMPLE_OPENINGS.filter((name) => sampleView(sampleLine(name), 0).flipped);
        expect(flipped).toEqual(["nakabisha", "gangi"]);
    });

    it("URL の戦型は、その手順の続きにいる間だけ付く", () => {
        const line = sampleLine("yagura");
        const view = startView(line, Infinity);
        const shown = [...line.moves, "4i5h"];
        const ply = line.moves.length + 1;
        const ahead = goTo(view, ply, shown).view;
        expect(searchFor(ahead, SAMPLE_ID)).toEqual({ book: "sample", opening: "yagura", ply });
        const branched = choose(ahead, "1g1f", shown, 2).view;
        expect(searchFor(branched, SAMPLE_ID)).toEqual({ book: "sample", ply: 3 });
        expect(searchFor(ahead, "0f3c")).toEqual({ book: "0f3c", ply });
    });

    it("欄を開いている間は、その名前を付ける", () => {
        const view = setPanel(startView(sampleLine("gangi")), "cut").view;
        expect(searchFor(view, "0f3c").view).toBe("cut");
    });
});
