import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { type ShogiBoardArrow, ShogiBoardArrows } from "./shogi-board-arrows";

const renderArrows = (arrows: ShogiBoardArrow[], flipBoard = false) =>
    render(<ShogiBoardArrows arrows={arrows} flipBoard={flipBoard} />).container;

describe("ShogiBoardArrows", () => {
    it("矢印の先は行き先の駒の字の手前で、盤を反転すると反対側のマスを指す", () => {
        const arrow: ShogiBoardArrow = {
            from: "7g",
            to: "7f",
            side: "sente",
            emphasis: "primary",
        };
        // 7 筋は左から 3 列目、f は上から 6 段目。
        expect(renderArrows([arrow]).querySelector("path")?.getAttribute("d")).toContain(
            "2.500 5.680",
        );
        expect(renderArrows([arrow], true).querySelector("path")?.getAttribute("d")).toContain(
            "6.500 3.320",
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

    it("同じマスへ向かう札は、描く順によらず、強い矢印の札を先に置く", () => {
        const best: ShogiBoardArrow = {
            from: "8f",
            to: "6d",
            side: "sente",
            emphasis: "primary",
            label: "☗次の一手",
        };
        const other: ShogiBoardArrow = {
            from: "3g",
            to: "6d",
            side: "sente",
            emphasis: "faint",
            label: "2位 -362",
        };
        const place = (arrows: ShogiBoardArrow[], emphasis: string) => {
            const label = renderArrows(arrows).querySelector<HTMLElement>(
                `[data-arrow-label="${emphasis}"]`,
            );
            return [label?.style.left, label?.style.top];
        };
        const alone = place([best], "primary");
        expect(alone[0]).toBeTruthy();
        expect(place([other, best], "primary")).toEqual(alone);
        expect(place([other, best], "faint")).not.toEqual(place([other], "faint"));
    });

    it("同じ段の隣り合う 3 マスへ向かう札は、重ならない", () => {
        const container = renderArrows([
            { from: "6h", to: "6g", side: "sente", emphasis: "primary", label: "最善" },
            { from: "5h", to: "5g", side: "sente", emphasis: "secondary", label: "2位 -61" },
            { from: "4h", to: "4g", side: "sente", emphasis: "faint", label: "3位 -1234" },
        ]);
        const boxes = [...container.querySelectorAll<HTMLElement>("[data-arrow-label]")].map(
            (label) => ({
                left: (Number.parseFloat(label.style.left) / 100) * 9,
                top: (Number.parseFloat(label.style.top) / 100) * 9,
                // 全角 1 字と半角 0.6 字、内側の余白と枠。
                width:
                    [...(label.textContent ?? "")].reduce(
                        (sum, char) => sum + (/[位最善]/.test(char) ? 1 : 0.6),
                        0.5,
                    ) * 0.243,
            }),
        );
        expect(boxes).toHaveLength(3);
        for (const [index, a] of boxes.entries()) {
            for (const b of boxes.slice(index + 1)) {
                const apart =
                    Math.abs(a.top - b.top) >= 0.32 - 1e-6 ||
                    Math.abs(a.left - b.left) >= (a.width + b.width) / 2;
                expect(apart).toBe(true);
            }
        }
    });

    it("札を出すいちばん小さい盤でも、盤の上の端へ向かう手の札を盤の中に収める", () => {
        const cell = 38;
        const size = vi
            .spyOn(HTMLElement.prototype, "clientWidth", "get")
            .mockReturnValue(cell * 9);
        const observe = vi.spyOn(ResizeObserver.prototype, "observe").mockImplementation(function (
            this: ResizeObserver,
        ) {
            notify(this);
        });
        const callbacks = new Map<ResizeObserver, ResizeObserverCallback>();
        const notify = (observer: ResizeObserver) => callbacks.get(observer)?.([], observer);
        const Original = globalThis.ResizeObserver;
        vi.stubGlobal(
            "ResizeObserver",
            class extends Original {
                constructor(callback: ResizeObserverCallback) {
                    super(callback);
                    callbacks.set(this, callback);
                }
            },
        );
        try {
            const container = renderArrows([
                { from: "1c", to: "1a", side: "sente", emphasis: "primary", label: "最善" },
            ]);
            const label = container.querySelector<HTMLElement>("[data-arrow-label]");
            const center = (Number.parseFloat(label?.style.top ?? "") / 100) * 9 * cell;
            // 文字の下限 11px の 1 行と、上下の枠。
            expect(center * 2).toBeGreaterThanOrEqual(11 * 1.1 + 2 - 0.01);
        } finally {
            size.mockRestore();
            observe.mockRestore();
            vi.unstubAllGlobals();
        }
    });

    const labelBoxes = (container: HTMLElement) =>
        [...container.querySelectorAll<HTMLElement>("[data-arrow-label]")].map((label) => ({
            x: (Number.parseFloat(label.style.left) / 100) * 9,
            y: (Number.parseFloat(label.style.top) / 100) * 9,
        }));

    it.each([
        ["いちばん下の段へ真下に進む手", "8g", "8i", false],
        ["いちばん下の段へ斜めに進む手", "9h", "8i", false],
        ["いちばん下の段の隅へ進む手", "8h", "9i", false],
        ["いちばん上の段へ真上に進む手", "1c", "1a", false],
        ["反転した盤で、いちばん上の段へ進む手", "9h", "8i", true],
        ["途中の段へ進む手", "7g", "7f", false],
    ])("%sの札は、マスの境の線の上に置いて駒の字と矢印に重ねない", (_, from, to, flip) => {
        const container = renderArrows(
            [{ from, to, side: "sente", emphasis: "review", label: "最善だった手" }],
            flip,
        );
        const [box] = labelBoxes(container);
        expect(box.y).toBeCloseTo(Math.round(box.y));
        expect(Math.min(box.y, 9 - box.y)).toBeGreaterThanOrEqual(1);
        const halfWidth = (6.5 * 0.243) / 2;
        expect(Math.min(box.x, 9 - box.x)).toBeGreaterThanOrEqual(halfWidth);
        const points = [
            ...(container.querySelector("path")?.getAttribute("d") ?? "").matchAll(
                /([\d.]+) ([\d.]+)/g,
            ),
        ].map(([, x, y]) => [Number(x), Number(y)]);
        const crossing = points.filter(
            ([x, y]) => Math.abs(x - box.x) < halfWidth && Math.abs(y - box.y) < 0.16,
        );
        expect(crossing).toEqual([]);
    });

    it("札が無いと意味の取れない矢印は、札を出さない小さな盤では矢印も出さない", () => {
        const arrow: ShogiBoardArrow = {
            from: "7g",
            to: "7f",
            side: "sente",
            emphasis: "faint",
            label: "実戦",
            needsLabel: true,
        };
        const container = renderArrows([arrow]);
        const label = container.querySelector("[data-arrow-label]");
        const path = container.querySelector("path");
        expect(label?.classList.contains("@min-[21.5rem]:flex")).toBe(true);
        expect(path?.classList.contains("hidden")).toBe(true);
        expect(path?.classList.contains("@min-[21.5rem]:inline")).toBe(true);
    });

    it("札が無いと意味の取れない駒打ちは、札を出さない小さな盤では駒の影も輪も出さない", () => {
        const container = renderArrows([
            {
                from: null,
                to: "5e",
                side: "sente",
                emphasis: "faint",
                dropPiece: "B",
                label: "実戦",
                needsLabel: true,
            },
        ]);
        const drop = container.querySelector("[data-drop]");
        expect(drop?.querySelectorAll("image, circle")).toHaveLength(2);
        expect(drop?.classList.contains("hidden")).toBe(true);
        expect(drop?.classList.contains("@min-[21.5rem]:inline")).toBe(true);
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
