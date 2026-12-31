import { createInitialPositionState } from "@shogi/app-core";
import { expect, it } from "vitest";
import { convertPvToDisplay } from "./moveDisplay";

it("読み筋を、棋譜と同じ書き方にする", () => {
    const pv = ["7g7f", "3c3d", "8h2b+"];
    const texts = (notation?: "japanese" | "western") =>
        convertPvToDisplay(pv, createInitialPositionState(), notation).map(
            (move) => move.displayText,
        );
    expect(texts()).toEqual(["☗7六歩(77)", "☖3四歩(33)", "☗2二角成(88)"]);
    expect(texts("western")).toEqual(["☗ P-76", "☖ P-34", "☗ Bx22+"]);
});

it("直前の手と同じマスへの手を、読み筋の最初でも「同」と書く", () => {
    const start = createInitialPositionState();
    const [first] = convertPvToDisplay(["7g7f"], start, "japanese", "8f7f");
    expect(first.displayText).toBe("☗同　歩(77)");
    expect(convertPvToDisplay(["7g7f"], start)[0].displayText).toBe("☗7六歩(77)");
});

it("盤に当てはめられない手があれば、その手前までを読み筋にする", () => {
    const start = createInitialPositionState();
    const texts = (pv: string[], notation?: "japanese" | "western") =>
        convertPvToDisplay(pv, start, notation).map((move) => move.displayText);
    expect(texts(["7g7f", "5e5d", "2g2f"])).toEqual(["☗7六歩(77)"]);
    expect(texts(["7g7f", "P*5e"], "western")).toEqual(["☗ P-76"]);
    expect(texts(["5e5d"])).toEqual([]);
});
