import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { BookNavigation } from "./BookNavigation";

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});
const labels = {
    first: "最初へ",
    prev: "前の手",
    next: "次の手",
    last: "最後へ",
    ply: (n: number) => `${n}手目`,
    outside: "定跡に無い",
    noValue: "値なし",
    analyze: "検討する",
    analyzeShort: "検討",
    stop: "止める",
};
const props = {
    labels,
    ply: 124,
    total: 200,
    move: "☖3三桂不成",
    value: -32000,
    known: true,
    analyzing: false,
    onFlip: vi.fn(),
    onPlySelect: vi.fn(),
    onAnalysis: vi.fn(),
};
it.each([
    ["1 段", false],
    ["2 段", true],
])("%sで長い手の手数を縮め、指し手と値を残す", (_name, compact) => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100);
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function (
        this: HTMLElement,
    ) {
        return this.textContent?.includes("/") || this.textContent?.includes("手目") ? 200 : 90;
    });
    const v = render(<BookNavigation {...props} compact={compact} />);
    const texts = v.container.querySelectorAll(".w-max");
    expect(texts[0].classList.contains("invisible")).toBe(true);
    expect(texts[0].textContent).toContain(compact ? "手目" : "/ 200");
    expect(texts[1].textContent).toContain("124☖3三桂不成");
    expect(texts[1].parentElement?.parentElement?.className).toContain("text-xs");
    expect(v.container.textContent).toContain("-32000");
    expect(!!v.queryByText("反転")).toBe(!compact);
});
it("先頭と末尾の移動を無効にする", () => {
    const v = render(<BookNavigation {...props} ply={0} value={null} known={false} />);
    expect(
        v.getAllByText(labels.outside).filter((node) => !node.closest(".invisible")),
    ).toHaveLength(1);
    fireEvent.click(v.getByLabelText(labels.prev));
    expect(props.onPlySelect).not.toHaveBeenCalled();
    fireEvent.click(v.getByLabelText(labels.next));
    expect(props.onPlySelect).toHaveBeenCalledWith(1);
    v.rerender(<BookNavigation {...props} ply={200} analyzing />);
    expect(v.getByLabelText(labels.last).getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(v.getByText(labels.stop));
    expect(props.onAnalysis).toHaveBeenCalledOnce();
});

it("途中図から始めたときはその局面が最初になる", () => {
    const select = vi.fn();
    const v = render(<BookNavigation {...props} startPly={24} onPlySelect={select} />);
    fireEvent.click(v.getByLabelText(labels.first));
    expect(select).toHaveBeenCalledWith(24);
    v.rerender(<BookNavigation {...props} startPly={24} ply={24} onPlySelect={select} />);
    expect(v.getByLabelText(labels.prev).getAttribute("aria-disabled")).toBe("true");
    expect(v.getByLabelText(labels.first).getAttribute("aria-disabled")).toBe("true");
});

it("端まで送っても、押したボタンにフォーカスが残る", () => {
    const v = render(<BookNavigation {...props} ply={199} />);
    v.getByLabelText(labels.next).focus();
    v.rerender(<BookNavigation {...props} ply={200} />);
    expect(document.activeElement).toBe(v.getByLabelText(labels.next));
});

it("検討のボタンを目立たせるのは、頼まれたときだけ", () => {
    const v = render(<BookNavigation {...props} known={false} value={null} />);
    const className = () => v.getByText(labels.analyze).className;
    expect(className()).not.toContain("bg-wafuu-shu");
    v.rerender(<BookNavigation {...props} known={false} value={null} analysisFirst />);
    expect(className()).toContain("bg-wafuu-shu");
});

it("定跡にある値未確定の局面を区別する", () => {
    const v = render(<BookNavigation {...props} known value={null} />);
    expect(v.container.textContent).toContain(`—${labels.noValue}`);
    expect(v.container.textContent).not.toContain(labels.outside);
});
