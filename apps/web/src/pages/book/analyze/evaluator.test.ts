import type { NnueMeta, PresetConfig } from "@shogi/app-core";
import { expect, it } from "vitest";
import { bookEvaluator, lightestPreset } from "./evaluator";

const preset = (presetKey: string) =>
    ({ id: `${presetKey}-id`, source: "preset", presetKey, fvScale: 16 }) as NnueMeta;
const MATERIAL = { presetKey: null, nnueId: null };
const of = (presetKey: string) => ({ presetKey, nnueId: null });

it.each([
    ["選んである評価関数を使う", of("b"), "b"],
    ["駒得を選んでいても、端末にある評価関数を使う", MATERIAL, "a"],
    ["選んだ評価関数が端末に無ければ、あるものを使う", of("c"), "a"],
])("%s", (_, selection, presetKey) => {
    expect(bookEvaluator(selection, [preset("a"), preset("b")])).toEqual(of(presetKey));
});

it("端末に評価関数が無ければ、自分で選んだ配布 AI だけを指す", () => {
    expect(bookEvaluator(of("c"), [])).toEqual(of("c"));
    for (const selection of [
        { ...of("c"), auto: true as const },
        { presetKey: null, nnueId: "gone" },
        MATERIAL,
    ]) {
        expect(bookEvaluator(selection, [])).toBeNull();
    }
});

it("まだ選んでいない人には、係数も合わせていちばん軽い配布 AI を勧める", () => {
    const presets = [
        { presetKey: "heavy", size: 90 },
        { presetKey: "coefficients", size: 50, progressCoefficients: { size: 20 } },
        { presetKey: "light", size: 60 },
    ] as PresetConfig[];
    expect(lightestPreset(presets)).toEqual(of("light"));
    expect(lightestPreset([])).toBeNull();
});
