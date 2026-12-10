import { render } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import type { EvalHistory } from "../utils/kifFormat";
import { EVAL_GRAPH_AXIS_MAX, EvalGraph, evalGraphPosition, evalGraphTicks } from "./EvalGraph";

const history = (values: (number | null)[]): EvalHistory[] =>
    values.map((evalCp, ply) => ({ ply, evalCp, evalMate: null }));

describe("evalGraphPosition", () => {
    it("0 付近を広げ、±200 が端までの 4 割を超える", () => {
        expect(evalGraphPosition(0, null)).toBe(0);
        expect(evalGraphPosition(200, null)).toBeGreaterThan(0.4);
        expect(evalGraphPosition(-200, null)).toBeLessThan(-0.4);
    });

    it("値が大きいほど上へ、1000 と 1600 も見分けられる", () => {
        const values = [100, 500, 1000, 1600, 3000].map((cp) => evalGraphPosition(cp, null) ?? 0);
        for (let i = 1; i < values.length; i++) {
            expect(values[i]).toBeGreaterThan(values[i - 1]);
        }
        expect(values[3] - values[2]).toBeGreaterThan(0.05);
    });

    it("縦軸の端を超える値 (31998 など) と詰みは端に張り付ける", () => {
        expect(evalGraphPosition(EVAL_GRAPH_AXIS_MAX, null)).toBe(1);
        expect(evalGraphPosition(31998, null)).toBe(1);
        expect(evalGraphPosition(-99999, null)).toBe(-1);
        expect(evalGraphPosition(null, 5)).toBe(1);
        expect(evalGraphPosition(null, -5)).toBe(-1);
    });

    it("値の無い局面は null", () => {
        expect(evalGraphPosition(null, null)).toBeNull();
        expect(evalGraphPosition(undefined, undefined)).toBeNull();
    });
});

describe("evalGraphTicks", () => {
    it("低いグラフでは文字が重ならない ±1000 だけを書く", () => {
        expect(evalGraphTicks(20)).toEqual([1000]);
    });

    it("高いグラフでは ±500・±3000 も書く", () => {
        expect(evalGraphTicks(80)).toEqual([1000, 3000]);
        expect(evalGraphTicks(120)).toEqual([500, 1000, 3000]);
    });
});

it("追加の色付きの実線を同じ縦軸で描き、欠測で区切る", () => {
    const { container, getByText } = render(
        createElement(EvalGraph, {
            compact: true,
            currentPly: 3,
            evalHistory: history([0, 30, 60, 45]),
            secondaryHistory: history([500, 600, 700, 800]),
            additionalHistories: [
                {
                    key: "comparison",
                    color: "currentColor",
                    history: history([1800, 1500, null, 200]),
                },
            ],
        }),
    );
    expect(getByText("+1000")).toBeTruthy();
    const group = container.querySelector('g[data-series="comparison"]');
    expect(group?.getAttribute("stroke")).toBe("currentColor");
    expect(group?.getAttribute("stroke-width")).toBe("2");
    expect(group?.querySelectorAll("polyline")).toHaveLength(1);
    const dot = container.querySelector('[data-isolated-point="comparison"]');
    expect(dot?.getAttribute("stroke")).toBe("currentColor");
    expect(dot?.getAttribute("stroke-width")).toBe("5");
    const marker = container.querySelector("[data-current-position]");
    expect(marker?.compareDocumentPosition(dot as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(
        container.querySelector('[data-series="secondary"]')?.getAttribute("stroke-dasharray"),
    ).toBe("4,3");
});

it("凡例には描いている線と印だけを出す", () => {
    const { getByRole, rerender } = render(
        createElement(EvalGraph, {
            compact: true,
            currentPly: 0,
            evalHistory: history([0, 30, 60, 45]),
        }),
    );
    const legendText = () => getByRole("list", { name: "グラフの凡例" }).textContent;
    expect(legendText()).toBe("先手の手後手の手");

    rerender(
        createElement(EvalGraph, {
            compact: true,
            currentPly: 0,
            evalHistory: history([0, 30, 60, 45]),
            secondaryHistory: history([0, 20, 50, 40]),
            secondaryLabel: "取込値",
            markers: [{ ply: 2, tone: "dubious", label: "2手目（疑問手）" }],
        }),
    );
    expect(legendText()).toBe("先手の手後手の手取込値疑問手");
});
