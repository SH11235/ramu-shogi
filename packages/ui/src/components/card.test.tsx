import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Card } from "./card";

describe("Card", () => {
    it("className で地の色や影を上書きできる", () => {
        render(<Card data-testid="card" elevation="raised" className="bg-muted shadow-panel" />);
        const classes = screen.getByTestId("card").className.split(" ");
        expect(classes).toContain("bg-muted");
        expect(classes).not.toContain("bg-card");
        expect(classes).toContain("shadow-panel");
        expect(classes).not.toContain("shadow-sm");
    });

    it("asChild では子の要素にカードの見た目を付ける", () => {
        render(
            <Card asChild variant="washi" interactive>
                <section aria-label="棋譜">中身</section>
            </Card>,
        );
        const section = screen.getByRole("region", { name: "棋譜" });
        expect(section.tagName).toBe("SECTION");
        expect(section.className).toContain("bg-wafuu-washi-warm");
        expect(section.className).toContain("hover:bg-muted/20");
    });
});
