import { describe, expect, it } from "vitest";
import { createTestBook, HIRATE, testReading } from "../book-test-support";
import { walkLine } from "../positions";
import { type HeldOrder, holdOrder, withPlayed } from "./useMoveTable";

const START = walkLine({ start: HIRATE, startPly: 0, moves: [] })[0];
const KNOWN = createTestBook({ "": "2g2f:44 7g7f:40 1g1f:0" }).book;
const UNKNOWN = createTestBook({}).book;

/** 読みが進むたびに、前の順から続ける。`placed` は落ち着いた順、`!` で終わると止めたところ。 */
async function follow(book: typeof KNOWN, texts: string[], brief: string[] = []) {
    const at = { ...START, ...(await book.position(HIRATE)), passed: true };
    let held: HeldOrder | null = null;
    return texts.map((text) => {
        const stopped = text.endsWith("!");
        const reading = testReading(HIRATE, 1, text.replace("!", ""));
        held = holdOrder(held, { at, brief, reading, stopped });
        return held;
    });
}
const found = (orders: HeldOrder[]) => orders.map((order) => order.found.join(" "));

describe("holdOrder", () => {
    it("初めに見せた定跡の手を残し、見つけた手は、見つけた順に下へ足す", async () => {
        const orders = await follow(
            KNOWN,
            ["7g7f:50 2g2f:40", "4g4f:60 7g7f:50", "1g1f:70 4g4f:60", "4g4f:80 1g1f:70!"],
            ["2g2f", "7g7f"],
        );
        expect(found(orders)).toEqual(["", "4g4f", "4g4f 1g1f", "4g4f 1g1f"]);
        expect(orders[3]).toMatchObject({ brief: ["2g2f", "7g7f"] });
    });

    it("変わる所が無ければ、同じものを返す", async () => {
        const [first, second] = await follow(KNOWN, ["7g7f:50", "7g7f:55"], ["2g2f", "7g7f"]);
        expect(second).toBe(first);
    });

    it("定跡に無い局面では、止めたときに 1 回だけ良い順にし、続けて読んでも並べ替えない", async () => {
        const orders = await follow(UNKNOWN, [
            "4g4f:10 3g3f:20",
            "4g4f:10 3g3f:20!",
            "4g4f:30 3g3f:20 6g6f:50",
            "4g4f:30 3g3f:20 6g6f:50!",
        ]);
        expect(found(orders)).toEqual([
            "4g4f 3g3f",
            "3g3f 4g4f",
            "3g3f 4g4f 6g6f",
            "6g6f 4g4f 3g3f",
        ]);
    });

    it("足した手で定跡にある局面になっても、並べている行を動かさない", async () => {
        const reading = testReading(HIRATE, 1, "4g4f:10 3g3f:20");
        const options = { brief: [], reading, stopped: false };
        const outside = { ...START, ...(await UNKNOWN.position(HIRATE)), passed: true };
        const first = holdOrder(null, { ...options, at: outside });
        const added = createTestBook({ "": "3g3f:20" }).book;
        const at = { ...START, ...(await added.position(HIRATE)), passed: true };
        expect(holdOrder(first, { ...options, at })).toBe(first);
    });
});

describe("withPlayed", () => {
    const listed = ["2g2f", "7g7f", "1g1f", "5g5f", "9g9f"];

    it("定跡に無い棋譜の手も行にする。広い画面では下に足し、スマホでは 4 行目に置く", () => {
        expect(withPlayed(listed, "3g3f", false)).toEqual([...listed, "3g3f"]);
        const raised = ["2g2f", "7g7f", "1g1f", "3g3f", "5g5f", "9g9f"];
        expect(withPlayed(listed, "3g3f", true)).toEqual(raised);
        expect(withPlayed(["2g2f"], "3g3f", true)).toEqual(["2g2f", "3g3f"]);
    });

    it("定跡にある棋譜の手は、見える所にあれば動かさず、スマホで下に隠れるときだけ上げる", () => {
        expect(withPlayed(listed, "5g5f", true)).toBe(listed);
        expect(withPlayed(listed, "9g9f", false)).toBe(listed);
        expect(withPlayed(listed, "9g9f", true)).toEqual(["2g2f", "7g7f", "1g1f", "9g9f", "5g5f"]);
        expect(withPlayed(listed, null, true)).toBe(listed);
    });
});
