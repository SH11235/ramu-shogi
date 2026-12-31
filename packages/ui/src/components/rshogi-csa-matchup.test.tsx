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

    it("省略した名前の欄だけを縮め、名前が変わって収まれば戻す", () => {
        layout(144, 107);
        const { container, rerender } = render(
            <RshogiMatchup senteName="二番絞りビール工房" goteName="水匠" />,
        );
        expect(senteOf(container).style.width).toBe("96px");

        layout(32, 107);
        rerender(<RshogiMatchup senteName="水匠" goteName="水匠" />);
        expect(senteOf(container).style.width).toBe("");
    });
});
