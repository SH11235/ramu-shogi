import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { type StudyBandArrow, StudyBandVerdict } from "./StudyPlayedVerdict";
import { cp } from "./study-test-support";
import type { StudyMoveVerdict } from "./studyMoveVerdict";

const verdict: StudyMoveVerdict = {
    kind: "blunder",
    moveLabel: "☖9八馬(99)",
    score: cp(-312),
    best: {
        nodeId: "parent",
        label: "☖8九馬(99)",
        usi: "9i8i",
        pv: ["9i8i"],
        score: cp(-1436),
        arrow: null,
    },
};
const next: Extract<StudyBandArrow, { kind: "candidates" }> = {
    kind: "candidates",
    showsArrow: true,
    move: "☗8八金(78)",
    detail: "深さ 13",
    status: "読み中…",
};
const show = (arrow: StudyBandArrow, mateStatus: string | null = null) =>
    render(<StudyBandVerdict verdict={verdict} arrow={arrow} mateStatus={mateStatus} />).container;

describe("StudyBandVerdict", () => {
    it("盤に最善だった手の矢印があれば、その手を同じ色の言葉で出す", () => {
        const band = show({ kind: "verdict" });
        expect(band.querySelector(".text-study-best")?.textContent).toContain("最善だった手");
        expect(band.textContent).toContain("8九馬");
        expect(band.textContent).not.toContain("次の最善手");
        expect(band.querySelector('[data-arrow-swatch="review"]')).not.toBeNull();
    });

    it("盤に次の手の矢印があれば、最善だった手ではなく次の手を、同じ薦める手の色で出す", () => {
        const band = show(next);
        expect(band.querySelector(".text-study-best")?.textContent).toContain("次の最善手");
        expect(band.textContent).toMatch(/悪手.*9八馬.*-312.*次の最善手.*8八金.*深さ 13/);
        expect(band.textContent).not.toContain("8九馬");
        expect(band.querySelector('[data-arrow-swatch="primary"]')).not.toBeNull();
    });

    it("次の手の矢印が盤に無ければ、次の手に矢印の色と見本を付けない", () => {
        const band = show({ ...next, showsArrow: false });
        expect(band.textContent).toMatch(/次の最善手.*8八金/);
        const row = band.querySelector("[data-study-band-verdict]")?.lastElementChild;
        expect(row?.textContent).toContain("次の最善手");
        expect(row?.querySelector(".text-study-best, [data-arrow-swatch]")).toBeNull();
    });

    it("狭い帯では、詰みを符号と手数だけで出せる", () => {
        const mate: StudyMoveVerdict = {
            ...verdict,
            kind: "best",
            score: { kind: "mate", winner: "sente", plies: 12 },
        };
        const { container } = render(<StudyBandVerdict verdict={mate} arrow={next} />);
        expect(container.textContent).toContain("+詰12");
    });

    it("次の手がまだ分からなければ、読みの状態を出す", () => {
        const band = show({ ...next, move: null });
        expect(band.textContent).toContain("読み中…");
        expect(band.textContent).not.toContain("最善だった手");
    });

    it("盤に矢印が無ければ、最善だった手に矢印の色と見本を付けない", () => {
        const band = show(null);
        expect(band.textContent).toContain("最善だった手");
        expect(band.querySelector(".text-study-best, [data-arrow-swatch]")).toBeNull();
    });

    it("詰みを調べた答えは、指した手の代わりに出し、盤の矢印の手を残す", () => {
        const band = show({ kind: "verdict" }, "詰みなし");
        expect(band.textContent).toMatch(/^詰みなし最善だった手/);
    });
});
