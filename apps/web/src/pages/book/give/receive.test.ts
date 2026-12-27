import { expect, it } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { sampleLine } from "../sample";
import { backToOpened, isAway, startView } from "../view";
import { readGivenText } from "./read";
import { receivedView, receiveRecord } from "./receive";

const { book } = createTestBook({ "": "2g2f:44", "2g2f": "8c8d:38", "2g2f 8c8d": "2f2e:40" });
const first = startView({ start: HIRATE, startPly: 0, moves: ["7g7f"] });

async function receive(text: string) {
    const given = readGivenText(text);
    if (given.kind !== "record") throw new Error("棋譜として読めない");
    return receiveRecord(book, given.record);
}

it("棋譜は、候補手がある最後の局面で、名前と止めた手を付けて開く", async () => {
    const received = await receive(
        "先手：甲\n手合割：平手\n1 ２六歩(27)\n2 ３四歩(33)\n3 ２二歩打",
    );
    expect(received).toMatchObject({
        line: { moves: ["2g2f", "3c3d"] },
        from: "kifu",
        options: { ply: 1, names: ["甲", ""], cut: { usi: "P*2b" } },
    });
});

it("貼った局面が定跡にあれば、定跡の中の手順で開き、無ければ局面のまま開く", async () => {
    const board = "lnsgkgsnl/1r5b1/p1ppppppp/1p7/9/7P1/PPPPPPP1P/1B5R1/LNSGKGSNL";
    expect(await receive(`${board} b - 1`)).toMatchObject({
        line: { start: HIRATE, moves: ["2g2f", "8c8d"] },
        from: "pasted",
        options: { ply: 2, given: true },
    });
    const other = await receive(`${board} w - 1`);
    expect(other).toMatchObject({ line: { moves: [] }, from: "pasted" });
});

it("定跡を開くと同時に渡されたら、それを開いた手順にする", async () => {
    const view = receivedView(first, await receive(`${HIRATE.replace("1B5R1", "1B4R2")} 1`));
    expect([isAway(view), backToOpened(view).view]).toEqual([false, view]);
});

it("見本の戦型の途中の局面なら、開いた手順にその戦型の名前を付ける", () => {
    const [short, long] = [1, 6].map((n) => {
        const { moves, ...start } = sampleLine("kakugawari");
        const line = { ...start, moves: moves.slice(0, n) };
        return receivedView(first, { line, from: "book", options: { given: true } });
    });
    expect([short.opened.opening, long.opened.opening]).toEqual([null, "kakugawari"]);
});
