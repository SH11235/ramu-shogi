import { createInitialPositionState, parseStudySfen } from "@shogi/app-core";
import { expect, it } from "vitest";
import { formatBookContinuation, formatBookMove, withTurnMark } from "./moveDisplay";

it("候補は升、手順は直前の升なら同と書く", () => {
    const p = createInitialPositionState();
    expect(formatBookMove(p, "6i7h")).toBe("7八金");
    expect(formatBookMove(p, "7g7f")).toBe("7六歩");
    expect(formatBookContinuation(p, "7g7f", "7f")).toBe("同歩");
    expect(withTurnMark(p.turn, "7八金")).toBe("☗7八金");
    expect(withTurnMark("gote", "同歩")).toBe("☖同歩");
});

it("同じ駒を相対表記で区別し、成と不成を残す", () => {
    const initial = createInitialPositionState();
    expect(formatBookMove(initial, "6i5h")).toBe("5八金左");
    expect(formatBookMove(initial, "4i5h")).toBe("5八金右");
    const p = parseStudySfen("4k4/1S7/9/SS7/9/9/9/9/4K4 b -");
    expect(formatBookMove(p, "8d9c+")).toBe("9三銀右上成");
    expect(formatBookMove(p, "9d9c")).toBe("9三銀直不成");
    expect(formatBookMove(p, "8b9c")).toBe("9三銀引不成");
    expect(formatBookMove(parseStudySfen("4k4/9/9/6S1S/9/9/9/9/4K4 b -"), "1d2c")).toBe(
        "2三銀右不成",
    );
    expect(formatBookMove(parseStudySfen("4k4/9/9/9/3G5/4G4/9/9/4K4 b -"), "6e5e")).toBe("5五金寄");
});

it("盤上の同種の駒も動けるときだけ打を付ける", () => {
    const p = parseStudySfen("4k4/9/9/9/9/3B5/9/9/4K4 b B");
    expect(formatBookMove(p, "B*5e")).toBe("5五角打");
    expect(formatBookMove(p, "B*5f")).toBe("5六角");
});
