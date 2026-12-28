import { describe, expect, it } from "vitest";
import { createTestBook, HIRATE, testReading } from "../book-test-support";
import { walkLine } from "../positions";
import { type HeldOrder, holdOrder, listRows } from "./useMoveTable";

const START = walkLine({ start: HIRATE, startPly: 0, moves: [] })[0];
const KNOWN = createTestBook({ "": "2g2f:44 7g7f:40 1g1f:0" }).book;
const UNKNOWN = createTestBook({}).book;

type Options = Partial<Parameters<typeof holdOrder>[1]>;

/** 読みが進むたびに、前の順から続ける。`placed` は落ち着いた順、`!` で終わると止めたところ。 */
async function follow(book: typeof KNOWN, steps: (string | [string, Options])[], brief = BRIEF) {
    const at = { ...START, ...(await book.position(HIRATE)), passed: true };
    let held: HeldOrder | undefined;
    return steps.map((step) => {
        const [text, options] = typeof step === "string" ? [step, {}] : step;
        const reading = text === "" ? null : testReading(HIRATE, 1, text.replace("!", ""));
        const stopped = text.endsWith("!");
        held = holdOrder(held, { at, brief, reading, stopped, ...options });
        return held;
    });
}
const BRIEF = ["2g2f", "7g7f"];
const rows = (orders: HeldOrder[]) => orders.map((order) => order.rows.join(" "));

describe("holdOrder", () => {
    it("読んでいる間に見つけた手は、定跡の手でも下へ足し、出ている行を動かさない", async () => {
        const orders = await follow(KNOWN, [
            "",
            "7g7f:50 2g2f:40",
            "4g4f:60 7g7f:50",
            "1g1f:70 4g4f:60",
        ]);
        expect(rows(orders)).toEqual([
            "2g2f 7g7f",
            "2g2f 7g7f",
            "2g2f 7g7f 4g4f",
            "2g2f 7g7f 4g4f 1g1f",
        ]);
    });

    it("止めたときに 1 回だけ、定跡の手を値の順に、無い手を良い順に並べる", async () => {
        const orders = await follow(KNOWN, [
            "4g4f:60 3g3f:90 1g1f:70",
            "4g4f:60 3g3f:90 1g1f:70!",
            "4g4f:95 3g3f:90 1g1f:70 6g6f:99",
        ]);
        expect(rows(orders)).toEqual([
            "2g2f 7g7f 4g4f 3g3f 1g1f",
            "2g2f 7g7f 1g1f 3g3f 4g4f",
            "2g2f 7g7f 1g1f 3g3f 4g4f 6g6f",
        ]);
    });

    it("変わる所が無ければ、同じものを返す", async () => {
        const [first, second] = await follow(KNOWN, ["7g7f:50", "7g7f:55"]);
        expect(second).toBe(first);
    });

    it("押そうとしている間は、行を足すのを待つ", async () => {
        const still = { still: true };
        const orders = await follow(KNOWN, [
            "7g7f:50",
            ["4g4f:60 7g7f:50", still],
            ["4g4f:60 7g7f:50 3g3f:40", still],
            "4g4f:60 7g7f:50 3g3f:40",
        ]);
        expect(orders[1]).toBe(orders[0]);
        expect(orders[2]).toBe(orders[0]);
        expect(rows(orders).at(-1)).toBe("2g2f 7g7f 4g4f 3g3f");
    });

    it("「ほか n」の手は、見ているだけなら定跡の順の所に、検討の間は出ている行の下に出す", async () => {
        const full = { full: true };
        const book = createTestBook({ "": "2g2f:44 1g1f:42 7g7f:40 9g9f:0" }).book;
        const [closed, opened] = await follow(book, ["", ["", full]]);
        expect([rows([closed, opened]), opened.rest]).toEqual([
            ["2g2f 7g7f", "2g2f 1g1f 7g7f 9g9f"],
            ["1g1f", "9g9f"],
        ]);
        const orders = await follow(book, [
            "4g4f:60",
            ["4g4f:60", full],
            ["4g4f:60 3g3f:50 9g9f:40", full],
            "4g4f:60 3g3f:50 9g9f:40",
        ]);
        expect(rows(orders)).toEqual([
            "2g2f 7g7f 4g4f",
            "2g2f 7g7f 4g4f 1g1f 9g9f",
            "2g2f 7g7f 4g4f 1g1f 9g9f 3g3f",
            "2g2f 7g7f 4g4f 3g3f 9g9f",
        ]);
    });

    it("定跡に無い局面では、初めて読めたときと止めたときにだけ、良い順にする", async () => {
        const orders = await follow(
            UNKNOWN,
            [
                "4g4f:10 3g3f:20",
                "4g4f:30 3g3f:20",
                "4g4f:30 3g3f:20!",
                "4g4f:30 3g3f:20 6g6f:50",
                "4g4f:30 3g3f:20 6g6f:50!",
            ],
            [],
        );
        expect(rows(orders)).toEqual([
            "3g3f 4g4f",
            "3g3f 4g4f",
            "4g4f 3g3f",
            "4g4f 3g3f 6g6f",
            "6g6f 4g4f 3g3f",
        ]);
    });

    it("足した手で定跡にある局面になっても、並べている行を動かさない", async () => {
        const reading = testReading(HIRATE, 1, "4g4f:10 3g3f:20");
        const options = { brief: [], reading, stopped: false };
        const outside = { ...START, ...(await UNKNOWN.position(HIRATE)), passed: true };
        const first = holdOrder(undefined, { ...options, at: outside });
        const added = createTestBook({ "": "3g3f:20" }).book;
        const at = { ...START, ...(await added.position(HIRATE)), passed: true };
        expect(holdOrder(first, { ...options, at })).toBe(first);
        // 足した手を取り消して、また定跡に無い局面になっても、同じ。
        const stopped = holdOrder(first, { ...options, at, stopped: true });
        const undone = holdOrder(stopped, { ...options, at: outside });
        expect(rows([stopped, undone])).toEqual(["3g3f 4g4f", "3g3f 4g4f"]);
    });

    it("足した手が 1 位になっても、値の順に並べ直すのは止めてから", async () => {
        const reading = testReading(HIRATE, 1, "4g4f:60 2g2f:44");
        const options = { brief: BRIEF, reading, stopped: false };
        const grown = createTestBook({ "": "4g4f:60 2g2f:44 7g7f:40 1g1f:0" }).book;
        const at = { ...START, ...(await grown.position(HIRATE)), passed: true };
        const before = { ...at, ...(await KNOWN.position(HIRATE)) };
        const reads = holdOrder(holdOrder(undefined, { ...options, at: before }), {
            ...options,
            at,
        });
        const stopped = holdOrder(reads, { ...options, at, stopped: true });
        expect(rows([reads, stopped])).toEqual(["2g2f 7g7f 4g4f", "4g4f 2g2f 7g7f"]);
    });

    it("「ほか n」から選んで戻った手は、出ていなければ下に足す", async () => {
        const orders = await follow(KNOWN, ["7g7f:50", ["7g7f:50", { next: "1g1f" }]]);
        expect(rows(orders)).toEqual(["2g2f 7g7f", "2g2f 7g7f 1g1f"]);
    });
});

it("先頭に出す棋譜の手があれば、ほかの行の順を変えずに先頭へ置く", () => {
    const list = (rows: string[], leading: string | null) => listRows({ rows }, leading);
    expect(list(["2g2f", "7g7f", "4g4f"], "3g3f")).toEqual(["3g3f", "2g2f", "7g7f", "4g4f"]);
    expect(list(["2g2f", "7g7f", "3g3f"], "3g3f")).toEqual(["3g3f", "2g2f", "7g7f"]);
    expect(list(["2g2f", "7g7f"], null)).toEqual(["2g2f", "7g7f"]);
});
