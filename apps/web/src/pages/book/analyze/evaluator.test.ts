import type { NnueMeta } from "@shogi/app-core";
import { expect, it } from "vitest";
import { bookEvaluator } from "./evaluator";

const preset = (presetKey: string) =>
    ({ id: `${presetKey}-id`, source: "preset", presetKey, fvScale: 16 }) as NnueMeta;
const MATERIAL = { presetKey: null, nnueId: null };

it.each([
    ["選んである評価関数を使う", { presetKey: "b", nnueId: null }, "b"],
    ["駒得を選んでいても、端末にある評価関数を使う", MATERIAL, "a"],
    ["選んだ評価関数が端末に無ければ、あるものを使う", { presetKey: "c", nnueId: null }, "a"],
])("%s", (_, selection, presetKey) => {
    const metas = [preset("a"), preset("b")];
    expect(bookEvaluator(selection, metas)).toEqual({ presetKey, nnueId: null });
});

it("端末に評価関数が無ければ、駒得にせず、無い評価関数を指す", () => {
    expect(bookEvaluator(MATERIAL, []).presetKey).not.toBeNull();
});
