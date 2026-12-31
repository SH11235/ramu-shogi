import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FittedName } from "./FittedName";

describe("FittedName", () => {
    afterEach(() => {
        vi.restoreAllMocks();
        Reflect.deleteProperty(document, "fonts");
    });

    it("字の幅の違うフォントが後から届いたら、末尾が切れないように省き直す", () => {
        const fonts = new EventTarget();
        Object.defineProperty(document, "fonts", { configurable: true, value: fonts });
        let charactersInTwoLines = 20;
        vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(100);
        vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(40);
        vi.spyOn(HTMLElement.prototype, "scrollHeight", "get").mockImplementation(function (
            this: HTMLElement,
        ) {
            return (this.textContent ?? "").length <= charactersInTwoLines ? 40 : 60;
        });
        const name = "abcdefghijklmnopqrst";
        render(<FittedName name={name} />);
        expect(screen.getByText(name).hasAttribute("aria-hidden")).toBe(false);

        charactersInTwoLines = 10;
        act(() => void fonts.dispatchEvent(new Event("loadingdone")));
        const shown = screen.getByText(/^a.*t$/, { selector: "[aria-hidden]" });
        expect(shown.textContent?.length).toBeLessThanOrEqual(10);
    });
});
