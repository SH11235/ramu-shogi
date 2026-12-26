import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BookEvalGraph, bookScale } from "./BookEvalGraph";

afterEach(cleanup);
it("値のある点の9割を含む最小の目盛りを使う", () => {
    expect(bookScale([null, null])).toBeNull();
    expect(bookScale([null, ...Array(9).fill(-50), 32000])).toBe(50);
    expect(bookScale([null, ...Array(8).fill(50), -101])).toBe(200);
    expect([0, 51, -101, 201, -501, 1001, 30000].map((n) => bookScale([n]))).toEqual([
        50, 100, 200, 500, 1000, 3000, 3000,
    ]);
});

it("空白の前後と定跡へ戻った区間をつながず、範囲外は三角にする", () => {
    const onPlySelect = vi.fn();
    const props = {
        currentPly: 2,
        currentText: "2手目, 値なし",
        values: [3, 4, null, -5, -5000],
        width: 320,
        height: 40,
        onPlySelect,
        emptyLabel: "評価値が無い",
    };
    const v = render(<BookEvalGraph {...props} bookPlies={new Set([1, 4])} />);
    const paths = v.container.querySelectorAll("path");
    expect(paths[1].getAttribute("d")?.match(/M/g)).toHaveLength(2);
    expect(v.container.querySelector("path[transform]")?.getAttribute("transform")).toContain(
        "scale(1 -1)",
    );
    expect(paths[paths.length - 1].getAttribute("d")?.match(/v4/g)).toHaveLength(2);
    expect(v.container.querySelector("circle")).toBeNull();
    fireEvent.change(v.getByRole("slider"), { target: { value: "4" } });
    expect(onPlySelect).toHaveBeenCalledWith(4);
    expect(v.getByRole("slider").getAttribute("aria-valuetext")).toBe(props.currentText);
    v.rerender(<BookEvalGraph {...props} values={[null, null, null]} />);
    expect(v.getByText(props.emptyLabel)).toBeTruthy();
    expect(v.queryByRole("slider")).toBeNull();
});

it("いまの手の縦線が右端の言葉に重なるときは、言葉をよける", () => {
    const props = {
        values: Array.from({ length: 21 }, () => 30),
        bookLabel: "定跡は9手目まで",
        currentText: "",
        width: 320,
        height: 72,
        emptyLabel: "",
        onPlySelect: vi.fn(),
    };
    const v = render(<BookEvalGraph {...props} currentPly={0} />);
    const end = () => Number(v.getByText(props.bookLabel).getAttribute("x"));
    const right = end();
    v.rerender(<BookEvalGraph {...props} currentPly={20} />);
    expect(end()).toBeLessThan(right - 5);
    v.rerender(<BookEvalGraph {...props} currentPly={10} />);
    expect(end()).toBe(right);
});

it("途中図からの手数で選び、最初の値を開始手数に対応させる", () => {
    const onPlySelect = vi.fn();
    const v = render(
        <BookEvalGraph
            startPly={24}
            currentPly={24}
            values={[30, 40, 50]}
            bookPlies={new Set([25])}
            bookLabel="定跡は25手目まで"
            currentText="24手目, 評価値 +30"
            width={320}
            height={80}
            emptyLabel=""
            onPlySelect={onPlySelect}
        />,
    );
    expect(v.getByText("定跡は25手目まで")).toBeTruthy();
    const slider = v.getByRole("slider");
    expect(slider.getAttribute("min")).toBe("24");
    expect(slider.getAttribute("max")).toBe("26");
    expect(v.container.querySelector("circle")).toBeTruthy();
    expect(v.container.querySelector("path:last-child")?.getAttribute("d")).toContain("v4");
    fireEvent.change(slider, { target: { value: "25" } });
    expect(onPlySelect).toHaveBeenCalledWith(25);
});

it("文字に合わせて拡大されていても、押した所の手数を選ぶ", () => {
    const onPlySelect = vi.fn();
    const v = render(
        <BookEvalGraph
            currentPly={0}
            currentText=""
            values={Array.from({ length: 11 }, () => 0)}
            width={310}
            height={40}
            compact
            emptyLabel=""
            onPlySelect={onPlySelect}
        />,
    );
    const slider = v.getByRole("slider");
    slider.setPointerCapture = vi.fn();
    vi.spyOn(slider, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 0, 465, 60));
    fireEvent.pointerDown(slider, {
        button: 0,
        isPrimary: true,
        clientX: 100 + 1.5 * (5 + 30 * 7),
    });
    expect(onPlySelect).toHaveBeenCalledWith(7);
});
