import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "./tooltip";

/** `:focus-visible` に当てはまるかだけを決め、ほかの問い合わせは実物に任せる。 */
function stubFocusVisible(visible: boolean): void {
    const matches = Element.prototype.matches;
    vi.spyOn(Element.prototype, "matches").mockImplementation(function (
        this: Element,
        selector: string,
    ) {
        return selector === ":focus-visible" ? visible : matches.call(this, selector);
    });
}

function renderTooltip(onFocus = vi.fn()) {
    render(
        <TooltipProvider>
            <Tooltip>
                <TooltipTrigger onFocus={onFocus}>再生</TooltipTrigger>
                <TooltipContent>読み筋を再生</TooltipContent>
            </Tooltip>
        </TooltipProvider>,
    );
    return { trigger: screen.getByRole("button", { name: "再生" }), onFocus };
}

describe("Tooltip", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("指やマウスの操作の後に戻ったフォーカスでは出さない", () => {
        stubFocusVisible(false);
        const { trigger, onFocus } = renderTooltip();

        act(() => trigger.focus());

        expect(onFocus).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole("tooltip")).toBeNull();
    });

    it("キーボードで移ったフォーカスでは出す", () => {
        stubFocusVisible(true);
        const { trigger } = renderTooltip();

        act(() => trigger.focus());

        expect(screen.getByRole("tooltip").textContent).toBe("読み筋を再生");
    });
});
