import { describe, expect, it } from "vitest";
import { walkLine } from "./positions";
import { isJustOpened, SAMPLE_OPENINGS, sampleLine, sampleView } from "./sample";
import { goTo } from "./view";

describe("見本の戦型", () => {
    it.each(SAMPLE_OPENINGS)("%s の手順は最後まで指せる", (opening) => {
        const line = sampleLine(opening);
        expect(walkLine(line)).toHaveLength(line.moves.length + 1);
    });

    it("後手の戦型だけ、後手を手前にする", () => {
        const flipped = SAMPLE_OPENINGS.filter((name) => sampleView(name).flipped);
        expect(flipped).toEqual(["nakabisha", "gangi"]);
    });

    it("手を進めるか戻すまでは、開いただけとみなす", () => {
        const view = sampleView("yagura");
        const { moves } = view.line;
        expect(isJustOpened(view)).toBe(true);
        expect(isJustOpened(goTo(view, view.ply - 1, moves).view)).toBe(false);
        expect(isJustOpened(goTo(view, view.ply + 1, [...moves, "3i4h"]).view)).toBe(false);
        expect(isJustOpened(sampleView(null))).toBe(false);
    });
});
