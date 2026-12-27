import { describe, expect, it } from "vitest";
import { walkLine } from "./positions";
import { isJustOpened, SAMPLE_OPENINGS, sampleLine, sampleView } from "./sample";
import { choose, goTo } from "./view";

describe("見本の戦型", () => {
    it.each(SAMPLE_OPENINGS)("%s の手順は最後まで指せる", (opening) => {
        const line = sampleLine(opening);
        expect(walkLine(line)).toHaveLength(line.moves.length + 1);
    });

    it("後手の戦型でも、先手を手前にする", () => {
        expect(SAMPLE_OPENINGS.filter((name) => sampleView(name).flipped)).toEqual([]);
    });

    it("手を進めるか戻すまでは、開いただけとみなす", () => {
        const view = sampleView("yagura");
        const { moves } = view.line;
        expect(isJustOpened(view)).toBe(true);
        expect(isJustOpened(goTo(view, view.ply - 1, moves).view)).toBe(false);
        expect(isJustOpened(goTo(view, view.ply + 1, [...moves, "3i4h"]).view)).toBe(false);
        // 1 手戻して別の手を選ぶと、手の数は開いたときと同じになる。
        const back = goTo(view, view.ply - 1, moves).view;
        expect(isJustOpened(choose(back, "8b8d", moves).view)).toBe(false);
        expect(isJustOpened(sampleView(null))).toBe(false);
    });
});
