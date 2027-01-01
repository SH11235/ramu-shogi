import type { StudyScore } from "@shogi/app-core";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { StudyPositionBand } from "./StudyPositionBand";

const line = (bestMove: string, value: number, depth: number) => ({
    bestMove,
    score: { kind: "cp", value } satisfies StudyScore,
    depth,
});

afterEach(cleanup);

describe("StudyPositionBand", () => {
    it.each([
        ["記録だけのとき", null],
        ["今の読みと並ぶとき", line("☗2六歩(27)", -30, 5)],
    ])("小さな盤の帯は、盤の矢印と同じ色で最善手だと言う（%s）", (_, secondaryLive) => {
        const { container } = render(
            <StudyPositionBand
                live={null}
                secondaryLive={secondaryLive}
                record={line("☗7六歩(77)", 50, 20)}
                reading={secondaryLive !== null}
                showsArrow
                compact
            />,
        );
        const labels = [...container.querySelectorAll("[data-study-band-source]")];
        expect(labels.map((label) => label.textContent)).toEqual(
            secondaryLive ? ["最善手", "いま"] : ["最善手"],
        );
        expect(labels.map((label) => label.classList.contains("text-study-best"))).toEqual(
            secondaryLive ? [true, false] : [true],
        );
    });

    it("名前の入らない幅では、代わりに盤の矢印と同じ見本を出す", () => {
        const { container } = render(
            <StudyPositionBand
                live={null}
                secondaryLive={null}
                record={line("☗ P-76", 50, 20)}
                reading={false}
                showsArrow
                compact
            />,
        );
        const width = (element: Element | null | undefined, utility: string) =>
            [...(element?.classList ?? [])]
                .find((name) => name.endsWith(`:${utility}`))
                ?.replace(`:${utility}`, "");
        const swatch = container.querySelector('[data-arrow-swatch="primary"]')?.parentElement;
        const hidden = width(container.querySelector("[data-study-band-source]"), "sr-only");
        expect(hidden).toMatch(/^@max-/);
        expect(width(swatch, "inline-flex")).toBe(hidden);
        expect(swatch?.classList.contains("hidden")).toBe(true);
    });

    it("矢印の見本と並べて入らない長い手は、移動先と移動元でも示す", () => {
        const { container } = render(
            <StudyPositionBand
                live={null}
                secondaryLive={null}
                record={line("☗9三銀右上成(84)", 1200, 20)}
                reading={false}
                showsArrow
                compact
            />,
        );
        expect(container.textContent).toContain("9三(84)成");
    });

    it("移動元の無い英語の手は、狭くても駒名を省かない", () => {
        const { container } = render(
            <StudyPositionBand
                live={null}
                secondaryLive={null}
                record={line("☗ Bx22+", 1200, 20)}
                reading={false}
                showsArrow
                compact
            />,
        );
        expect(container.textContent?.match(/x22\+/g)).toEqual(
            container.textContent?.match(/Bx22\+/g)?.map(() => "x22+"),
        );
    });

    it("PC の帯で記録と今の読みが並び、言葉の入らない幅では、記録の手に盤の矢印と同じ見本を添える", () => {
        const { container } = render(
            <StudyPositionBand
                live={null}
                secondaryLive={line("☗2六歩(27)", -30, 5)}
                record={line("☗7六歩(77)", 50, 20)}
                reading
                showsArrow
            />,
        );
        const [record, live] = container.querySelectorAll("[data-study-band-row]");
        const words = record.querySelector("[data-study-next-move]");
        const swatch = [...record.querySelectorAll('[data-arrow-swatch="primary"]')].find(
            (element) => !words?.contains(element),
        )?.parentElement;
        expect(words?.classList.contains("@max-[24rem]:hidden")).toBe(true);
        expect(swatch?.classList.contains("@max-[24rem]:inline-flex")).toBe(true);
        expect(live.querySelector("[data-arrow-swatch]")).toBeNull();
    });
});
