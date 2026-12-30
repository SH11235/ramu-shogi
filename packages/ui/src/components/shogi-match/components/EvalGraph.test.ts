import { render } from "@testing-library/react";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import type { EvalHistory } from "../utils/kifFormat";
import {
    computeEvalGraphScale,
    EVAL_GRAPH_AXIS_MAX,
    EvalGraph,
    evalGraphPosition,
    evalGraphTicks,
} from "./EvalGraph";

const history = (values: (number | null)[]): EvalHistory[] =>
    values.map((evalCp, ply) => ({ ply, evalCp, evalMate: null }));

describe("computeEvalGraphScale", () => {
    it("描いている評価値の幅に合わせて、縦軸の端を伸び縮みさせる", () => {
        expect(computeEvalGraphScale([history([0, 30, -120, 80])])).toBe(300);
        expect(computeEvalGraphScale([history([0, 200, -180])])).toBe(300);
        expect(computeEvalGraphScale([history([0, 300, -400])])).toBe(500);
        expect(computeEvalGraphScale([history([0, 300, -1618])])).toBe(2000);
    });

    it("すべての線の値を見る", () => {
        expect(computeEvalGraphScale([history([0, 100]), history([0, -900])])).toBe(1000);
    });

    it("詰みと縦軸の端を超える値は、端までに留める", () => {
        expect(computeEvalGraphScale([history([0, 120, 31998])])).toBe(EVAL_GRAPH_AXIS_MAX);
        const withMate: EvalHistory[] = [
            ...history([0, 120, -150]),
            { ply: 3, evalCp: null, evalMate: 5 },
        ];
        expect(computeEvalGraphScale([withMate])).toBe(300);
    });

    it("値が無ければいちばん狭い縦軸", () => {
        expect(computeEvalGraphScale([history([null, null])])).toBe(300);
        expect(computeEvalGraphScale([[]])).toBe(300);
    });
});

describe("evalGraphPosition", () => {
    it("縦軸の端を ±1 とする線形で、超える値と詰みは端に張り付ける", () => {
        expect(evalGraphPosition(0, null, 300)).toBe(0);
        expect(evalGraphPosition(150, null, 300)).toBe(0.5);
        expect(evalGraphPosition(-31998, null, 3000)).toBe(-1);
        expect(evalGraphPosition(null, 5, 300)).toBe(1);
        expect(evalGraphPosition(null, -5, 300)).toBe(-1);
        expect(evalGraphPosition(null, null, 300)).toBeNull();
    });
});

describe("evalGraphTicks", () => {
    it("低いグラフでは端の値だけ、高いグラフでは半分の値も書く", () => {
        expect(evalGraphTicks(500, 20)).toEqual([500]);
        expect(evalGraphTicks(500, 40)).toEqual([250, 500]);
    });
});

it("追加の色付きの実線を全系列に合わせた縦軸で描き、欠測で区切る", () => {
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
    expect(getByText("+2000")).toBeTruthy();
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

it("評価値だけの更新では凡例を測り直さず、目盛り・文言の変化には追従する", () => {
    const observe = vi.spyOn(ResizeObserver.prototype, "observe");
    const plot = (scores: number[], label: string) =>
        createElement(EvalGraph, {
            compact: true,
            currentPly: 0,
            evalHistory: history(scores),
            secondaryLabel: label,
            secondaryHistory: history(scores),
        });
    try {
        const { rerender } = render(plot([0, 30, 60, 45], "取込値"));
        expect(observe).toHaveBeenCalled();
        observe.mockClear();
        rerender(plot([0, 30, 60, 46], "取込値"));
        expect(observe).not.toHaveBeenCalled();
        rerender(plot([0, 30, 60, 46], "比較用の解析"));
        expect(observe).toHaveBeenCalled();
        observe.mockClear();
        rerender(plot([0, 30, 60, 46, 10], "比較用の解析"));
        expect(observe).toHaveBeenCalled();
    } finally {
        observe.mockRestore();
    }
});

it("値・尺度・高さ・手数が変わった後も初めから描いた折れ線と一致する", () => {
    const graph = (values: (number | null)[], height: number) =>
        createElement(EvalGraph, { evalHistory: history(values), height, currentPly: 0 });
    const view = render(graph([0, 50, -50, 100], 80));
    const points = (container: HTMLElement) =>
        Array.from(container.querySelectorAll("polyline"), (line) => line.getAttribute("points"));
    expect(points(view.container).length).toBeGreaterThan(0);
    for (const next of [
        graph([0, 80, -50, 100], 80),
        graph([0, 80, -50, 900], 80),
        graph([0, 80, -50, 900], 60),
        graph([0, 80, -50, 900, null, 30], 60),
    ]) {
        view.rerender(next);
        const fresh = render(next);
        expect(points(view.container)).toEqual(points(fresh.container));
        fresh.unmount();
    }
});
