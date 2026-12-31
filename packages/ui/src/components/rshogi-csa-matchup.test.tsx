import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RshogiMatchup, truncatedNameWidth } from "./rshogi-csa-matchup";

/** 全角 16、半角 8、省略記号 16 の幅で測る。 */
const measure = (text: string) =>
    Array.from(text).reduce((sum, character) => sum + (character.charCodeAt(0) < 0x80 ? 8 : 16), 0);

describe("truncatedNameWidth", () => {
    it("最後まで入る文字と省略記号の幅まで縮める", () => {
        // 全角 5 文字 + 省略記号で 96。6 文字目は 112 で入らない。
        expect(truncatedNameWidth("二番絞りビール工房", 107, measure)).toBe(96);
        expect(truncatedNameWidth("二番絞りビール工房", 96, measure)).toBe(96);
    });

    it("端数があっても、入る文字を減らさず欄の幅も超えない", () => {
        const fractional = (text: string) => measure(text) - 0.5;
        expect(truncatedNameWidth("二番絞りビール工房", 95.75, fractional)).toBe(95.75);
    });

    it("サロゲートペアの途中で切らない", () => {
        expect(truncatedNameWidth("𠮷野家𠮷野家", 40, measure)).toBe(32);
    });

    it("1 文字も入らないときは欄の幅のまま", () => {
        expect(truncatedNameWidth("二番絞り", 20, measure)).toBe(20);
    });
});

describe("RshogiMatchup", () => {
    afterEach(() => {
        cleanup();
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    const senteOf = (container: HTMLElement) =>
        container.querySelector<HTMLElement>("span > span") as HTMLElement;

    const layout = (scrollWidth: number, clientWidth: number) => {
        vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(scrollWidth);
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(clientWidth);
        vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
            width: clientWidth,
        } as DOMRect);
        vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
            measureText: (text: string) => ({ width: measure(text) }),
        } as unknown as null);
    };

    it("省略した名前の欄だけを縮め、どちらかの名前が変われば測り直す", () => {
        layout(144, 107);
        const { container, rerender } = render(
            <RshogiMatchup senteName="二番絞りビール工房" goteName="水匠" />,
        );
        expect(senteOf(container).style.width).toBe("96px");

        // 後手名が短くなると、先手名の欄が広がる。
        layout(144, 130);
        rerender(<RshogiMatchup senteName="二番絞りビール工房" goteName="水" />);
        expect(senteOf(container).style.width).toBe("128px");

        layout(32, 107);
        rerender(<RshogiMatchup senteName="水匠" goteName="水匠" />);
        expect(senteOf(container).style.width).toBe("");
    });

    it("幅が変わると測り直し、省略しない幅では戻す", () => {
        let resize = () => {};
        vi.stubGlobal(
            "ResizeObserver",
            class {
                constructor(callback: () => void) {
                    resize = callback;
                }
                observe() {}
                disconnect() {}
            },
        );
        layout(144, 107);
        const { container } = render(
            <RshogiMatchup senteName="二番絞りビール工房" goteName="水匠" />,
        );
        layout(144, 70);
        resize();
        expect(senteOf(container).style.width).toBe("64px");

        // 折り返す幅では欄がインライン要素になり、どちらの幅も 0 になる。
        layout(0, 0);
        resize();
        expect(senteOf(container).style.width).toBe("");
        expect(senteOf(container).style.flex).toBe("");
    });

    it("1 行で省略する幅では、「_」の折り返し位置を効かせない", () => {
        const { container } = render(<RshogiMatchup senteName="rs_long_name" goteName="水匠" />);
        expect(container.querySelectorAll("wbr")).toHaveLength(2);
        expect(senteOf(container).classList.contains("max-sm:[&_wbr]:hidden")).toBe(true);
    });
});
