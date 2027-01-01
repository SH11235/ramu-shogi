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
    ])("小さな盤の帯は、盤の矢印と同じ色で次の一手だと言う（%s）", (_, secondaryLive) => {
        const { container } = render(
            <StudyPositionBand
                live={null}
                secondaryLive={secondaryLive}
                record={line("☗7六歩(77)", 50, 20)}
                reading={secondaryLive !== null}
                arrowSide="sente"
                compact
            />,
        );
        const labels = [...container.querySelectorAll("[data-study-band-source]")];
        expect(labels.map((label) => label.textContent)).toEqual(
            secondaryLive ? ["次の一手", "いま"] : ["次の一手"],
        );
        expect(labels.map((label) => label.classList.contains("text-wafuu-shu"))).toEqual(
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
                arrowSide="sente"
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

    it("PC の帯で記録と今の読みが並び、言葉の入らない幅では、記録の手に盤の矢印と同じ見本を添える", () => {
        const { container } = render(
            <StudyPositionBand
                live={null}
                secondaryLive={line("☗2六歩(27)", -30, 5)}
                record={line("☗7六歩(77)", 50, 20)}
                reading
                arrowSide="sente"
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
