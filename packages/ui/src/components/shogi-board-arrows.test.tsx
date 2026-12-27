import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { type ShogiBoardArrow, ShogiBoardArrows } from "./shogi-board-arrows";

const renderArrows = (arrows: ShogiBoardArrow[], flipBoard = false) =>
    render(<ShogiBoardArrows arrows={arrows} flipBoard={flipBoard} />).container;

describe("ShogiBoardArrows", () => {
    it("矢印の先は行き先のマスの中心で、盤を反転すると反対側のマスを指す", () => {
        const arrow: ShogiBoardArrow = {
            from: "7g",
            to: "7f",
            side: "sente",
            emphasis: "primary",
        };
        // 7 筋は左から 3 列目、f は上から 6 段目。
        expect(renderArrows([arrow]).querySelector("path")?.getAttribute("d")).toContain(
            "2.500 5.500",
        );
        expect(renderArrows([arrow], true).querySelector("path")?.getAttribute("d")).toContain(
            "6.500 3.500",
        );
    });

    it("色は指す側、第二候補を先に描いて第一候補を上に重ねる", () => {
        const container = renderArrows([
            { from: "7g", to: "7f", side: "gote", emphasis: "primary" },
            { from: "2g", to: "2f", side: "gote", emphasis: "secondary" },
        ]);
        const paths = [...container.querySelectorAll("path")];
        expect(paths.map((path) => path.dataset.arrow)).toEqual(["secondary", "primary"]);
        expect(paths.every((path) => path.classList.contains("fill-wafuu-ai"))).toBe(true);
        expect(paths.map((path) => path.getAttribute("fill-opacity"))).toEqual(["0.45", "0.8"]);
    });

    it("駒打ちは矢印にせず、行き先に輪と駒の影を描く", () => {
        const container = renderArrows([
            { from: null, to: "5e", side: "sente", emphasis: "primary", dropPiece: "B" },
        ]);
        expect(container.querySelector("path")).toBeNull();
        const circle = container.querySelector("circle");
        expect([circle?.getAttribute("cx"), circle?.getAttribute("cy")]).toEqual(["4.5", "4.5"]);
        expect(circle?.classList.contains("stroke-wafuu-shu")).toBe(true);
        expect(container.querySelector("image")).not.toBeNull();
    });

    it("駒台の位置を渡すと、駒打ちもそこからの矢印で描く", () => {
        const container = renderArrows([
            {
                from: null,
                to: "5e",
                side: "sente",
                emphasis: "primary",
                dropPiece: "B",
                dropFrom: [9.6, 8],
            },
        ]);
        expect(container.querySelector("path")?.getAttribute("d")).toContain("4.500 4.500");
        expect(container.querySelector("circle")).toBeNull();
        expect(container.querySelector("image")).not.toBeNull();
    });

    it("中を抜いた矢印は縁だけを描き、塗った矢印の上に重ねる", () => {
        const container = renderArrows([
            { from: "2g", to: "2f", side: "gote", emphasis: "primary", outline: true },
            { from: "7g", to: "7f", side: "gote", emphasis: "primary" },
        ]);
        const paths = [...container.querySelectorAll("path")];
        expect(paths.map((path) => path.dataset.arrow)).toEqual(["primary", "outline"]);
        expect(paths[1].getAttribute("fill")).toBe("none");
        expect(paths[1].classList).toContain("stroke-wafuu-ai");
    });

    it("読めないマスの手は描かない", () => {
        const container = renderArrows([
            { from: "7x", to: "7f", side: "sente", emphasis: "primary" },
            { from: "7g", to: "7g", side: "sente", emphasis: "secondary" },
        ]);
        expect(container.querySelectorAll("path, circle")).toHaveLength(0);
    });

    it("札は行き先のマスの辺に置き、同じマスへの 2 本目とは重ねない", () => {
        const container = renderArrows([
            { from: "8f", to: "6d", side: "sente", emphasis: "primary", label: "最善" },
            { from: "3g", to: "6d", side: "sente", emphasis: "faint", label: "-362" },
        ]);
        const labels = [...container.querySelectorAll<HTMLElement>("[data-arrow-label]")];
        expect(labels.map((label) => label.textContent)).toEqual(["最善", "-362"]);
        const [best, second] = labels.map((label) => ({
            left: (Number.parseFloat(label.style.left) / 100) * 9,
            top: (Number.parseFloat(label.style.top) / 100) * 9,
        }));
        expect(best.top).toBeCloseTo(3);
        expect(second.top).toBeCloseTo(3);
        expect(best.left - second.left).toBeGreaterThan(0.6);
    });

    it("判定の印は、盤の端の駒でも盤の中に収める", () => {
        const container = render(
            <ShogiBoardArrows arrows={[{ square: "1a", verdict: "blunder" }]} flipBoard={false} />,
        ).container;
        const circle = container.querySelector('[data-verdict="blunder"] circle');
        const at = (name: string) => Number(circle?.getAttribute(name));
        expect(at("cx") + at("r")).toBeLessThanOrEqual(9);
        expect(at("cy") - at("r")).toBeGreaterThanOrEqual(0);
    });
});
