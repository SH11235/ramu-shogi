import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import type { Conclusion } from "../give/conclusion";
import { bookLayout } from "../layout";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { useConclusionPlace } from "./RecordConclusion";

const layout = bookLayout(1280, 800);

/** 13 手目の局面で、次の棋譜の手が定跡に無いときの、結論の置き方。 */
function placeOf(conclusion: Conclusion | null, leaves = true) {
    const viewer = { layout, record: { conclusion, away: false, line: [] } };
    const table = { at: { ply: 13 }, leaves } as Parameters<typeof useConclusionPlace>[0];
    return renderHook(() => useConclusionPlace(table), {
        wrapper: ({ children }) => (
            <BookViewerContext value={viewer as unknown as BookViewer}>
                {children}
            </BookViewerContext>
        ),
    }).result.current;
}
const left = (...plies: number[]): Conclusion => ({
    kind: "left",
    departures: plies.map((ply) => ({ ply, ends: false, until: null })),
});

it("結論の高さは、引き終わる前も、結論が先の手に替わっても同じにする", () => {
    const { moveRow: height } = layout;
    expect(placeOf(null)).toEqual({ height, leavesHere: false });
    expect(placeOf(left(14))).toEqual({ height, leavesHere: true });
    expect(placeOf(left(15), false)).toEqual({ height, leavesHere: false });
    // 定跡の方が終わっていても、次の棋譜の手の名前で言う。
    const ends: Conclusion = { kind: "left", departures: [{ ply: 14, ends: true, until: null }] };
    expect(placeOf(ends)).toEqual({ height, leavesHere: true });
});

it("外れた所が 2 つ以上なら、並べる札の題の分だけ高くし、次の手の行は表に残す", () => {
    const one = placeOf(left(14));
    const two = placeOf(left(14, 20));
    expect(two.height).toBeGreaterThan(one.height);
    expect(two.leavesHere).toBe(false);
});
