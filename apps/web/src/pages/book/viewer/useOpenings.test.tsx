import { renderHook, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { createTestBook } from "../book-test-support";
import { SAMPLE_ID, SAMPLE_OPENINGS, sampleLine } from "../sample";
import { useOpenings } from "./useOpenings";

const AT_YAGURA = sampleLine("yagura").moves.join(" ");

it("手元の定跡では、載っている戦型だけを選ばせる", async () => {
    const { book } = createTestBook({ "": "2g2f:44", [AT_YAGURA]: "7g7f:10" });
    const { result } = renderHook(() => useOpenings({ ...book, id: "mine" }));
    expect(result.current).toEqual([]);
    await waitFor(() => expect(result.current).toEqual([null, "yagura"]));
});

it("付属の定跡では、調べずに全部の戦型を選ばせる", () => {
    const { book } = createTestBook({});
    const { result } = renderHook(() => useOpenings({ ...book, id: SAMPLE_ID }));
    expect(result.current).toEqual([null, ...SAMPLE_OPENINGS]);
});
