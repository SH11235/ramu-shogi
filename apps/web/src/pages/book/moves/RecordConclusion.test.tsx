import { renderHook } from "@testing-library/react";
import { expect, it } from "vitest";
import type { Conclusion } from "../give/conclusion";
import { bookLayout } from "../layout";
import { type BookViewer, BookViewerContext } from "../viewer/context";
import { useConclusionPlace } from "./RecordConclusion";

const layout = bookLayout(1280, 800);

/** 13 手目の局面で、次の棋譜の手が定跡に無いときの、結論の置き方。 */
function placeOf(conclusion: Conclusion | null, { reads = false, leaves = true, tree = false }) {
    const viewer = { layout, record: { conclusion, away: false, line: [] } };
    const table = { at: { ply: 13 }, leaves, reads } as Parameters<typeof useConclusionPlace>[0];
    return renderHook(() => useConclusionPlace(table, tree), {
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

it("検討の表に棋譜の手の行がある間は、その手を足して結論が替わっても出さない", () => {
    expect(placeOf(left(14), {})).toEqual({ height: layout.moveRow, leavesHere: true });
    expect(placeOf(left(14), { reads: true })).toEqual({ height: 0, leavesHere: true });
    // 定跡の方が終わっているなら、次の手のことは言っていない。
    expect(placeOf(left(14, true), {}).leavesHere).toBe(false);
    expect(placeOf(null, { reads: true })).toEqual({ height: 0, leavesHere: false });
    expect(placeOf(left(15), { reads: true })).toEqual({ height: 0, leavesHere: false });
    expect(placeOf(left(15), { reads: true, leaves: false }).height).toBe(layout.moveRow);
    expect(placeOf(left(15), { reads: true, tree: true }).height).toBe(layout.moveRow);
});
