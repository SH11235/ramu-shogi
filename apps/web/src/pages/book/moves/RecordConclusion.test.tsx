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
const left = (ply: number, ends = false): Conclusion => ({
    kind: "left",
    ply,
    ends,
    strays: [],
    landing: ply - 1,
});

it("結論の高さは、引き終わる前も、結論が先の手に替わっても同じにする", () => {
    const { moveRow: height } = layout;
    expect(placeOf(null)).toEqual({ height, leavesHere: false });
    expect(placeOf(left(14))).toEqual({ height, leavesHere: true });
    expect(placeOf(left(15), false)).toEqual({ height, leavesHere: false });
    // 定跡の方が終わっているなら、次の手のことは言っていない。
    expect(placeOf(left(14, true)).leavesHere).toBe(false);
});
