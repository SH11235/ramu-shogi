import type { Square } from "@shogi/app-core";
import { expect, it } from "vitest";
import { type Draft, draftFrom } from "../image/reading";
import { put, turnOver } from "./placement";

const pieces = (draft: Draft) => draft.cells.map(({ piece }) => piece).filter(Boolean);
const at = (draft: Draft, square: Square) => put(draft, square, "").cells !== draft.cells;

it("置く・動かす・置き換える・消す", () => {
    const placed = put(put(draftFrom(), "5e", "P"), "4e", "g");
    const moved = put(placed, "5d", "P", "5e");
    expect(pieces(moved)).toEqual(["P", "g"]);
    expect(at(moved, "5e")).toBe(false);
    expect(pieces(put(moved, "4e", "P", "5d"))).toEqual(["P"]);
    expect(pieces(put(moved, "5d", ""))).toEqual(["g"]);
});

it("変わらない操作では、同じ盤を返す", () => {
    const placed = put(draftFrom(), "5e", "P");
    expect(put(placed, "5e", "P")).toBe(placed);
    expect(put(placed, "5e", "P", "5e")).toBe(placed);
    expect(put(placed, "1a", "")).toBe(placed);
});

it("玉は 1 枚ずつなので、置き直すと移る", () => {
    const placed = put(put(draftFrom(), "5i", "K"), "5h", "K");
    expect(pieces(placed)).toEqual(["K"]);
    expect(at(placed, "5h")).toBe(true);
});

it("成り・相手の駒と順に替わり、元の駒に戻る", () => {
    const cycle = (piece: string, times: number) => {
        let draft = put(draftFrom(), "5e", piece);
        return Array.from({ length: times }, () => {
            draft = turnOver(draft, "5e");
            return pieces(draft)[0];
        });
    };
    expect(cycle("P", 4)).toEqual(["+P", "p", "+p", "P"]);
    expect(cycle("G", 2)).toEqual(["g", "G"]);
});
