import { expect, it } from "vitest";
import {
    canPromote,
    changeSide,
    EMPTY_PLACEMENT,
    HIRATE_PLACEMENT,
    type Placement,
    promote,
    put,
} from "./placement";

const pieces = (placement: Placement) => placement.filter(Boolean);

it("置く・動かす・置き換える・消す", () => {
    const placed = put(put(EMPTY_PLACEMENT, "5e", "P"), "4e", "g");
    const moved = put(placed, "5d", "P", "5e");
    expect(pieces(moved)).toEqual(["P", "g"]);
    expect(put(moved, "5e", "")).toBe(moved);
    expect(pieces(put(moved, "4e", "P", "5d"))).toEqual(["P"]);
    expect(pieces(put(moved, "5d", ""))).toEqual(["g"]);
});

it("変わらない操作では、同じ盤を返す", () => {
    const placed = put(EMPTY_PLACEMENT, "5e", "P");
    expect(put(placed, "5e", "P")).toBe(placed);
    expect(put(placed, "5e", "P", "5e")).toBe(placed);
    expect(put(placed, "1a", "")).toBe(placed);
});

it("玉は 1 枚ずつなので、置き直すと移る", () => {
    const placed = put(HIRATE_PLACEMENT, "5e", "K");
    expect(pieces(placed)).toHaveLength(40);
    expect(put(placed, "5i", "")).toBe(placed);
});

it("成りと先後は、それぞれだけが替わる", () => {
    expect(["P", "+p"].map(promote)).toEqual(["+P", "p"]);
    expect(["+P", "p"].map(changeSide)).toEqual(["+p", "P"]);
    expect(["P", "+r", "G", "k"].map(canPromote)).toEqual([true, true, false, false]);
});
