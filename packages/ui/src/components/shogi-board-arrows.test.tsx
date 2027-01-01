import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type ShogiBoardArrow, ShogiBoardArrows, type ShogiBoardMark } from "./shogi-board-arrows";

const renderArrows = (
    arrows: readonly ShogiBoardMark[],
    flipBoard = false,
    pieces: readonly string[] = [],
) =>
    render(
        <ShogiBoardArrows arrows={arrows} flipBoard={flipBoard} pieceSquares={new Set(pieces)} />,
    ).container;

/** 1 マスの大きさを決めた盤にする。 */
const withCell = (px: number) =>
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(px * 9);

afterEach(() => {
    vi.restoreAllMocks();
});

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

    it.each(["sente", "gote"] as const)(
        "薦める手は %s の手でも同じ緑で、先後の色を使わない",
        (side) => {
            const container = renderArrows([
                { from: "7g", to: "7f", side, emphasis: "primary" },
                { from: "2g", to: "2f", side, emphasis: "secondary" },
                { from: "9g", to: "9f", side, emphasis: "faint" },
                { from: "5g", to: "5f", side, emphasis: "review" },
                { from: null, to: "5e", side, emphasis: "secondary", dropPiece: "B" },
            ]);
            const fills = [...container.querySelectorAll("path")].map((path) =>
                path.getAttribute("class"),
            );
            expect(fills).toEqual(Array(4).fill("fill-study-best"));
            expect(container.querySelector("circle")?.getAttribute("class")).toBe(
                "stroke-study-best",
            );
        },
    );

    it("実際に指した手と答えた手は、指した側の色のままにする", () => {
        const classes = (side: "sente" | "gote") =>
            [
                ...renderArrows([
                    { from: "7g", to: "7f", side, emphasis: "played", label: "実戦" },
                    { from: "2g", to: "2f", side, emphasis: "tried", label: "答えた手" },
                ]).querySelectorAll("path"),
            ].map((path) => path.getAttribute("class"));
        expect(classes("sente")).toEqual(["fill-wafuu-shu", "fill-wafuu-shu"]);
        expect(classes("gote")).toEqual(["fill-wafuu-ai", "fill-wafuu-ai"]);
    });

    it("第二候補を先に描いて第一候補を上に重ねる", () => {
        const container = renderArrows([
            { from: "7g", to: "7f", side: "gote", emphasis: "primary" },
            { from: "2g", to: "2f", side: "gote", emphasis: "secondary" },
        ]);
        const paths = [...container.querySelectorAll("path")];
        expect(paths.map((path) => path.dataset.arrow)).toEqual(["secondary", "primary"]);
        expect(paths.map((path) => path.getAttribute("fill-opacity"))).toEqual(["0.65", "0.85"]);
    });

    it("駒打ちは矢印にせず、行き先に輪と駒の影を描く", () => {
        const container = renderArrows([
            { from: null, to: "5e", side: "sente", emphasis: "primary", dropPiece: "B" },
        ]);
        expect(container.querySelector("path")).toBeNull();
        const circle = container.querySelector("circle");
        expect([circle?.getAttribute("cx"), circle?.getAttribute("cy")]).toEqual(["4.5", "4.5"]);
        expect(circle?.classList.contains("stroke-study-best")).toBe(true);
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
            { from: "3g", to: "6d", side: "sente", emphasis: "tried", label: "-362" },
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
            emphasis: "tried",
            label: "答えた手",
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
        expect(place([other, best], "tried")).not.toEqual(place([other], "tried"));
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
        const cell = 39;
        withCell(cell);
        const container = renderArrows([
            { from: "1c", to: "1a", side: "sente", emphasis: "primary", label: "最善" },
        ]);
        const label = container.querySelector<HTMLElement>("[data-arrow-label]");
        const center = (Number.parseFloat(label?.style.top ?? "") / 100) * 9 * cell;
        // 文字の下限 11px の 1 行と、上下の枠。
        expect(center * 2).toBeGreaterThanOrEqual(11 * 1.1 + 2 - 0.01);
    });

    it("行き先の近くに空きが無い札は、判定の印の付いた駒の下ではなく、矢印の軸の上に置く", () => {
        withCell(54);
        const container = renderArrows([
            { from: "5e", to: "9i", side: "gote", emphasis: "primary", label: "☖次の一手" },
            { square: "7h", verdict: "blunder" },
        ]);
        const [box] = labelBoxes(container);
        // 5e から 9i への軸は、x + y が 9 の線。
        expect(box.x + box.y).toBeCloseTo(9);
        expect(box.y).toBeLessThan(7);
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

    it.each([
        ["動かす手", { from: "7g", to: "7f" }],
        ["駒打ち", { from: null, to: "5e", dropPiece: "B" as const }],
    ])("言葉の札を出さない小さな盤では、実際に指した手の矢印も出さない（%s）", (_, move) => {
        const arrow: ShogiBoardArrow = {
            ...move,
            side: "sente",
            emphasis: "played",
            label: "実戦",
        };
        expect(renderArrows([arrow]).querySelectorAll("[data-arrow]")).toHaveLength(1);
        withCell(35);
        expect(renderArrows([arrow]).querySelectorAll("[data-arrow]")).toHaveLength(0);
    });

    describe("順位の番号", () => {
        const candidates: ShogiBoardArrow[] = [
            {
                from: "2g",
                to: "2f",
                side: "sente",
                emphasis: "primary",
                rank: 1,
                label: "☗次の一手",
            },
            { from: "7g", to: "7f", side: "sente", emphasis: "secondary", rank: 2 },
            { from: "9g", to: "9f", side: "sente", emphasis: "faint", rank: 3 },
        ];
        const numbers = (container: HTMLElement) => [
            ...container.querySelectorAll<HTMLElement>("[data-arrow-rank]"),
        ];
        const texts = (elements: readonly HTMLElement[]) =>
            elements.map((element) => element.textContent);

        it("大きな盤では 2 番手から番号だけを付け、離れた候補の番号も灰色にしない", () => {
            const container = renderArrows(candidates);
            expect(container.querySelector("[data-arrow-label]")?.textContent).toBe("☗次の一手");
            expect(texts(numbers(container))).toEqual(["2", "3"]);
            for (const number of numbers(container)) {
                expect(number.className).toContain("text-study-best");
                expect(number.className).toContain("bg-card");
            }
        });

        it("言葉の札を出さない小さな盤では、塗りつぶした 1 から番号を付ける", () => {
            withCell(35);
            const container = renderArrows(candidates);
            expect(container.querySelector("[data-arrow-label]")).toBeNull();
            expect(texts(numbers(container))).toEqual(["1", "2", "3"]);
            expect(
                numbers(container).map((number) => /bg-study-best/.test(number.className)),
            ).toEqual([true, false, false]);
        });

        it("最善だった手には、小さな盤でも番号を付けない", () => {
            withCell(35);
            const container = renderArrows([
                { from: "7g", to: "7f", side: "sente", emphasis: "review", label: "最善だった手" },
            ]);
            expect(container.querySelectorAll("[data-arrow]")).toHaveLength(1);
            expect(container.querySelector("[data-arrow-label], [data-arrow-rank]")).toBeNull();
        });

        /** 番号の中心（1 マスを 1 とする座標）と半径。 */
        const circles = (container: HTMLElement, cell: number) =>
            numbers(container).map((number) => ({
                x: (Number.parseFloat(number.style.left) / 100) * 9,
                y: (Number.parseFloat(number.style.top) / 100) * 9,
                r: (Math.min(15, Math.max(11, cell * 0.243)) * 0.75) / cell,
            }));

        it("空いた行き先では、矢印の先の前で、行き先のマスの中に収める", () => {
            withCell(35);
            const [circle] = circles(renderArrows([candidates[1]]), 35);
            expect(circle.x).toBeCloseTo(2.5);
            // 矢印の先は 7 筋 6 段目のマスの中心より 0.18 下。
            expect(circle.y + circle.r).toBeLessThan(5.68);
            expect(circle.y - circle.r).toBeGreaterThan(5);
        });

        const shared = (to: string): ShogiBoardArrow[] => {
            const file = Number(to[0]);
            const rank = to.charCodeAt(1);
            const from = (df: number, dr: number) => {
                const square = [file + df, rank + dr];
                const inside = (value: number, min: number) => value >= min && value < min + 9;
                return inside(square[0], 1) && inside(square[1], 97)
                    ? `${square[0]}${String.fromCharCode(square[1])}`
                    : null;
            };
            const origins = [from(0, 1), from(1, 1), from(0, -1), from(1, 0), from(-1, 0)];
            const [first, second] = origins.filter((square) => square !== null);
            return [
                { ...candidates[0], from: first, to },
                { ...candidates[1], from: second, to },
            ];
        };

        it.each(
            [26, 35, 39, 64].flatMap((cell) =>
                [false, true].flatMap((flip) =>
                    ["5e", "1a", "9i", "5a", "1e"].flatMap((to) =>
                        [false, true].map((capture) => ({ cell, flip, to, capture })),
                    ),
                ),
            ),
        )(
            "同じマスへ向かう 2 候補は、番号を重ねずに全部出す（$cell px、反転 $flip、$to、駒を取る $capture）",
            ({ cell, flip, to, capture }) => {
                withCell(cell);
                const arrows = shared(to);
                const mark = { square: to, verdict: "blunder" } as const;
                const container = renderArrows(
                    capture ? [...arrows, mark] : arrows,
                    flip,
                    capture ? [to] : [],
                );
                const placed = circles(container, cell);
                const worded = container.querySelectorAll("[data-arrow-label]").length;
                expect(placed.length + worded).toBe(2);
                expect(worded).toBe(cell < 38.2 ? 0 : 1);
                const verdict = container.querySelector("[data-verdict] circle");
                const at = (name: string) => Number(verdict?.getAttribute(name));
                const all = verdict
                    ? [...placed, { x: at("cx"), y: at("cy"), r: at("r") }]
                    : placed;
                for (const [index, a] of all.entries()) {
                    expect(Math.min(a.x, a.y, 9 - a.x, 9 - a.y)).toBeGreaterThan(a.r - 0.01);
                    for (const b of all.slice(index + 1)) {
                        const gap = Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r;
                        expect(gap).toBeGreaterThan(-0.01);
                    }
                }
            },
        );

        type Spot = readonly [number, number];
        const spotOf = (square: string, flip = false): Spot => {
            const x = 9 - Number(square[0]) + 0.5;
            const y = square.charCodeAt(1) - 97 + 0.5;
            return flip ? [9 - x, 9 - y] : [x, y];
        };
        const distance = ([ax, ay]: Spot, [bx, by]: Spot) => Math.hypot(ax - bx, ay - by);
        const toSegment = (point: Spot, from: Spot, to: Spot) => {
            const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
            const along =
                ((point[0] - from[0]) * dx + (point[1] - from[1]) * dy) / (dx * dx + dy * dy);
            const ratio = Math.min(1, Math.max(0, along));
            return distance(point, [from[0] + dx * ratio, from[1] + dy * ratio]);
        };
        /** 矢印の先（行き先の中心の 0.18 手前）。 */
        const tipOf = (from: Spot, to: Spot): Spot => {
            const length = distance(from, to);
            return [
                to[0] - ((to[0] - from[0]) / length) * 0.18,
                to[1] - ((to[1] - from[1]) / length) * 0.18,
            ];
        };
        const converging = (origins: readonly string[], to: string): ShogiBoardArrow[] =>
            origins.map((from, index) => ({ ...candidates[index], from, to }));

        it.each([24, 35, 39, 64].flatMap((cell) => [false, true].map((flip) => ({ cell, flip }))))(
            "3 候補が同じ空きマスへ向かうとき、番号は自分の矢印の近くで、ほかの矢じりに載せない（$cell px、反転 $flip）",
            ({ cell, flip }) => {
                withCell(cell);
                const origins = ["4i", "6i", "5i"];
                const container = renderArrows(converging(origins, "5h"), flip, origins);
                const to = spotOf("5h", flip);
                const shapes = origins.map((origin) => {
                    const from = spotOf(origin, flip);
                    return { from, tip: tipOf(from, to) };
                });
                const placed = circles(container, cell);
                const first = 3 - placed.length;
                for (const [index, { x, y, r }] of placed.entries()) {
                    const away = shapes.map(({ from, tip }) => toSegment([x, y], from, tip));
                    const [own] = away.splice(index + first, 1);
                    expect(own).toBeLessThan(Math.min(...away) + 0.1);
                    const rivals = shapes.filter((_, other) => other !== index + first);
                    for (const { tip } of rivals) {
                        expect(distance([x, y], tip)).toBeGreaterThan(r);
                    }
                }
            },
        );

        it.each(
            [24, 35].flatMap((cell) =>
                [false, true].flatMap((flip) =>
                    [
                        ["5e", "9i"],
                        ["5e", "1a"],
                        ["8g", "5d"],
                        ["4f", "5e"],
                    ].map(([from, to]) => ({ cell, flip, from, to })),
                ),
            ),
        )(
            "斜めに駒を取る手の番号は、矢じりと駒の字を覆わない（$cell px、反転 $flip、$from→$to）",
            ({ cell, flip, from, to }) => {
                withCell(cell);
                const container = renderArrows([{ ...candidates[0], from, to }], flip, [from, to]);
                const [{ x, y, r }] = circles(container, cell);
                expect(
                    distance([x, y], tipOf(spotOf(from, flip), spotOf(to, flip))),
                ).toBeGreaterThan(r);
                expect(distance([x, y], spotOf(to, flip))).toBeGreaterThan(r + 0.1);
            },
        );

        it("同じマスへの駒打ちがあれば、動かす手の番号も駒の影を避けて角に置く", () => {
            withCell(48);
            const container = renderArrows(
                [
                    { ...candidates[0], from: null, to: "5e", dropPiece: "B" },
                    { ...candidates[1], from: "5f", to: "5e" },
                ],
                false,
                ["5f"],
            );
            const [{ x, y, r }] = circles(container, 48);
            expect(distance([x, y], spotOf("5e"))).toBeGreaterThan(r + 0.27 - 0.01);
        });

        it.each(
            [24, 25].flatMap((cell) =>
                [false, true].flatMap((flip) =>
                    [false, true].map((capture) => ({ cell, flip, capture })),
                ),
            ),
        )(
            "小さな盤で隣から 3 候補が集まっても、番号と判定の印を重ねない（$cell px、反転 $flip、駒を取る $capture）",
            ({ cell, flip, capture }) => {
                withCell(cell);
                for (const to of ["9a", "5a", "1a", "9e", "5e", "1e", "9i", "5i", "1i"]) {
                    const near = [-1, 0, 1].flatMap((df) =>
                        [-1, 0, 1].flatMap((dr) => {
                            const file = Number(to[0]) + df;
                            const rank = String.fromCharCode(to.charCodeAt(1) + dr);
                            const inside = file >= 1 && file <= 9 && rank >= "a" && rank <= "i";
                            return inside && (df !== 0 || dr !== 0) ? [`${file}${rank}`] : [];
                        }),
                    );
                    const triples = near.flatMap((_, start) =>
                        near.length === 3 && start > 0
                            ? []
                            : [[0, 1, 2].map((step) => near[(start + step) % near.length])],
                    );
                    for (const origins of triples) {
                        const mark = { square: to, verdict: "blunder" } as const;
                        const { container, unmount } = render(
                            <ShogiBoardArrows
                                arrows={[...converging(origins, to), ...(capture ? [mark] : [])]}
                                flipBoard={flip}
                                pieceSquares={new Set(capture ? [...origins, to] : origins)}
                            />,
                        );
                        const verdict = container.querySelector("[data-verdict] circle");
                        const at = (name: string) => Number(verdict?.getAttribute(name));
                        const placed = circles(container, cell);
                        const all = verdict
                            ? [...placed, { x: at("cx"), y: at("cy"), r: at("r") }]
                            : placed;
                        const gaps = all.flatMap((a, index) =>
                            all
                                .slice(index + 1)
                                .map((b) => distance([a.x, a.y], [b.x, b.y]) - a.r - b.r),
                        );
                        unmount();
                        expect(placed, `${origins}→${to}`).toHaveLength(3);
                        expect(Math.min(...gaps), `${origins}→${to}`).toBeGreaterThan(-0.02);
                    }
                }
            },
        );

        it.each(
            [24, 32, 37].flatMap((cell) =>
                [
                    ["1b", "2b", "1a"],
                    ["2b", "1b", "1a"],
                    ["6a", "6b", "5a"],
                    // 成と不成。矢印は 1 番手の太さで 1 つだけ描かれる。
                    ["2b", "2b", "1a"],
                    ["2b", "2b", "3c"],
                ].map((squares) => ({ cell, squares })),
            ),
        )(
            "駒を取る 2 候補の番号は、自分の矢じりの縁に掛からない（$cell px、$squares）",
            ({ cell, squares: [first, second, to] }) => {
                withCell(cell);
                const origins = [first, second];
                const container = renderArrows(converging(origins, to), false, [...origins, to]);
                const placed = circles(container, cell);
                expect(placed).toHaveLength(2);
                for (const [index, { x, y, r }] of placed.entries()) {
                    const { emphasis } = candidates[first === second ? 0 : index];
                    const path = container.querySelector(`[data-arrow="${emphasis}"]`);
                    const points = [
                        ...(path?.getAttribute("d") ?? "").matchAll(/([\d.-]+) ([\d.-]+)/g),
                    ].map(([, px, py]): Spot => [Number(px), Number(py)]);
                    const head = points.slice(2, 5);
                    const edges = head.map((start, edge) =>
                        toSegment([x, y], start, head[(edge + 1) % 3]),
                    );
                    expect((r - Math.min(...edges)) * cell).toBeLessThan(1);
                }
            },
        );

        it.each([
            ["成と不成", { from: "2c", to: "2g" }, { from: "2c", to: "2g" }],
            [
                "別の駒打ち",
                { from: null, to: "5e", dropPiece: "B" as const },
                { from: null, to: "5e", dropPiece: "G" as const },
            ],
        ])("盤で同じ形になる%sは、形を 1 つだけ描き、番号は両方に付ける", (_name, top, other) => {
            withCell(35);
            const container = renderArrows([
                { ...candidates[0], ...top },
                { ...candidates[1], ...other },
            ]);
            expect(container.querySelectorAll("[data-arrow]")).toHaveLength(1);
            expect(container.querySelector("[data-arrow]")?.getAttribute("data-arrow")).toBe(
                "primary",
            );
            expect(texts(numbers(container))).toEqual(["1", "2"]);
            const [a, b] = circles(container, 35);
            expect(distance([a.x, a.y], [b.x, b.y])).toBeGreaterThan(a.r + b.r);
        });

        it("斜めに進む手でも、空いた行き先なら矢印の先の前に置く", () => {
            withCell(35);
            const [circle] = circles(renderArrows([{ ...candidates[1], from: "8g" }]), 35);
            expect(circle.x).toBeGreaterThan(2.5);
            expect(Math.hypot(circle.x - 2.5, circle.y - 5.5)).toBeLessThan(0.15);
        });

        it("悪手の駒を取り返す 2 候補の番号は、判定の印を避けて、取る駒のマスの中に残す", () => {
            withCell(35);
            const container = renderArrows(
                [
                    { ...candidates[0], from: "2b", to: "3c", side: "gote" },
                    { ...candidates[1], from: "2a", to: "3c", side: "gote" },
                    { square: "3c", verdict: "blunder" },
                ],
                false,
                ["3c"],
            );
            const squares = circles(container, 35).map(({ x, y }) => [
                Math.floor(x),
                Math.floor(y),
            ]);
            expect(squares).toEqual([
                [6, 2],
                [6, 2],
            ]);
        });

        it("駒のある行き先では、駒の字を避けてマスの角に置く", () => {
            withCell(35);
            const [circle] = circles(renderArrows([candidates[1]], false, ["7f"]), 35);
            expect(Math.hypot(circle.x - 2.5, circle.y - 5.5) - circle.r).toBeGreaterThan(0.25);
            expect([Math.floor(circle.x), Math.floor(circle.y)]).toEqual([2, 5]);
        });
    });

    it("判定の印は、盤の端の駒でも盤の中に収める", () => {
        const container = renderArrows([{ square: "1a", verdict: "blunder" }]);
        const circle = container.querySelector('[data-verdict="blunder"] circle');
        const at = (name: string) => Number(circle?.getAttribute(name));
        expect(at("cx") + at("r")).toBeLessThanOrEqual(9);
        expect(at("cy") - at("r")).toBeGreaterThanOrEqual(0);
    });
});
