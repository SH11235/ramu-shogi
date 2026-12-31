import { expect, it } from "vitest";
import { undoMoveCount } from "./undoMoveCount";

const human = { role: "human" as const };
const engine = { role: "engine" as const };

it.each([
    ["人 対 人は直前の 1 手", human, human, "sente", 2, 1],
    ["AI の考慮中は自分の指した 1 手", human, engine, "gote", 1, 1],
    ["自分の番では AI の手と合わせて 2 手", human, engine, "sente", 2, 2],
    ["AI の初手だけなら戻せない", engine, human, "gote", 1, 0],
    ["AI どうしでは戻せない", engine, engine, "sente", 4, 0],
    ["まだ指していなければ戻せない", human, human, "sente", 0, 0],
] as const)("%s", (_, sente, gote, turn, played, count) => {
    expect(undoMoveCount({ sente, gote }, turn, played)).toBe(count);
});
