import { expect, it } from "vitest";
import { HIRATE } from "./book-test-support";
import { walkLine } from "./positions";

it("手順の各局面を、画面の手数で並べる", () => {
    const points = walkLine({ start: HIRATE, startPly: 3, moves: ["2g2f", "8c8d"] });
    expect(points.map(({ ply, move }) => [ply, move])).toEqual([
        [3, null],
        [4, "2g2f"],
        [5, "8c8d"],
    ]);
    expect(points[1].sfen).toBe("lnsgkgsnl/1r5b1/ppppppppp/9/9/7P1/PPPPPPP1P/1B5R1/LNSGKGSNL w -");
});

it("指せない手があれば、その手前で止める", () => {
    const points = walkLine({ start: HIRATE, startPly: 0, moves: ["2g2f", "2f2e", "8c8d"] });
    expect(points).toHaveLength(2);
});
