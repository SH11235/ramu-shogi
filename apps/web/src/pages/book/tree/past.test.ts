import { expect, it } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { type BookView, choose, goTo, openLine, startView } from "../view";
import type { ViewerPosition } from "../viewer/context";
import { forkPlies, pastMoves } from "./past";

/** 1 位だけを進むと 2六歩 → 8四歩 → 7六歩 → 8五歩。 */
const TREE = {
    "": "2g2f:44 7g7f:44 1g1f:30",
    "2g2f": "8c8d:44 3c3d:60",
    "2g2f 8c8d": "7g7f:44 2f2e:44 1g1f:20",
    "2g2f 8c8d 7g7f": "8d8e:44",
    "7g7f": "8c8d:44 3c3d:50",
    "7g7f 8c8d": "2g2f:44 1g1f:10",
};
const { book } = createTestBook(TREE);
const LINE = { start: HIRATE, startPly: 0, moves: [] };
const START = goTo(startView(LINE), 0, ["2g2f", "8c8d", "7g7f", "8d8e"]).view;
const lineOf = async ({ line }: BookView) =>
    (await book.line(line)).positions as unknown as ViewerPosition[];
/** 1 位の手で延ばした先も含めて、画面に出ている手。 */
const shownIn = async ({ line }: BookView) =>
    (await book.line(line, { extend: 9 })).positions.flatMap(({ move }) => move ?? []);
async function follow(view: BookView, ...moves: string[]) {
    let now = view;
    for (const usi of moves) now = choose(now, usi, await shownIn(now)).view;
    return now;
}
const forks = async (view: BookView) => forkPlies(await lineOf(view), view.ply, view);

it("最善のほかの手を自分で選んだ手数を、同じ評価値の手でも出し、開いた手順の手は数えない", async () => {
    const view = await follow(START, "7g7f", "3c3d");
    expect(await forks(view)).toEqual([1, 2]);
    // いまの手より先は、まだ選んだ手ではない。
    expect(await forks(goTo(view, 1, view.line.moves).view)).toEqual([1]);
    expect(await forks(await follow(START, "2g2f", "8c8d"))).toEqual([]);

    const opened = openLine(START, view.line, "book", { opening: "yokofudori", ply: 2 }).view;
    expect(await forks(opened)).toEqual([]);
    expect(await forks(choose(opened, "8c8d", view.line.moves, 1).view)).toEqual([]);
});

it("開いた手順から分かれた後は、分かれた所から数える", async () => {
    const line = { start: HIRATE, startPly: 0, moves: ["7g7f", "8c8d"] };
    const opened = openLine(START, line, "book", { opening: "yokofudori", ply: 2 }).view;
    expect(await forks(await follow(opened, "1g1f"))).toEqual([3]);
});

it("指した手と棋譜の手が定跡に無ければ先頭に足し、順位は定跡のものだけに付ける", async () => {
    const [from] = await lineOf(START);
    const moves = pastMoves(from, "9g9f", "7g7f");
    expect(moves.map(({ usi, rank, played }) => [usi, rank, played])).toEqual([
        ["9g9f", null, false],
        ["2g2f", 1, false],
        ["7g7f", 1, true],
        ["1g1f", 3, false],
    ]);
    expect(moves[0].book).toBeNull();
});
