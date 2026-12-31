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
});
