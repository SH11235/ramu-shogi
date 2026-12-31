import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
    BackTenIcon,
    FirstIcon,
    ForwardTenIcon,
    LastIcon,
    NextIcon,
    PrevIcon,
} from "./kifu-navigation-icons";

const glyphs = [
    [FirstIcon, "M6 5v14M19 5l-9 7 9 7V5z"],
    [PrevIcon, "m15 5-8 7 8 7"],
    [NextIcon, "m9 5 8 7-8 7"],
    [LastIcon, "M18 5v14M5 5l9 7-9 7V5z"],
] as const;

describe("kifu navigation icons", () => {
    it.each(glyphs)("keeps the decorative SVG and custom sizing for %s", (Icon, expected) => {
        const { container, rerender } = render(<Icon />);
        const icon = () => container.querySelector("svg")?.outerHTML;
        const base = `<svg class="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${expected}"></path></svg>`;
        expect(icon()).toBe(base);
        rerender(<Icon className="h-5 w-5" />);
        expect(icon()).toBe(base.replace("h-4 w-4 shrink-0", "shrink-0 h-5 w-5"));
    });

    it("shows the number of moves on the ten-move icons without adding it to the button name", () => {
        for (const Icon of [BackTenIcon, ForwardTenIcon]) {
            const { container } = render(<Icon />);
            expect(container.textContent).toBe("10");
            expect(container.firstElementChild?.getAttribute("aria-hidden")).toBe("true");
        }
    });
});
