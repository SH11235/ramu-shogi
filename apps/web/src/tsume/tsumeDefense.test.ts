import {
    applyMoveWithState,
    isCheckmate,
    listLegalMoves,
    type PositionState,
    parseStudySfen,
} from "@shogi/app-core";
import { expect, it } from "vitest";
import { chooseDefense } from "./tsumeDefense";

const mates = (position: PositionState): boolean =>
    listLegalMoves(position).some((move) => isCheckmate(applyMoveWithState(position, move).next));

it("次の 1 手で詰まされない応手を選ぶ", () => {
    // 1 一の玉は 2 一・2 二・1 二へ動ける
    const position = parseStudySfen("8k/9/7G1/9/9/9/9/9/9 w Gr2b2g4s4n4l18p 1");
    const matedAfter = (move: string) => mates(applyMoveWithState(position, move).next);
    const kingMoves = listLegalMoves(position).filter((move) => move.startsWith("1a"));
    expect(kingMoves.some(matedAfter)).toBe(true);
    const reply = chooseDefense(position);
    expect(reply && matedAfter(reply)).toBe(false);
});

it("王手の駒をただで取れるなら取る", () => {
    const position = parseStudySfen("8k/8G/9/9/9/9/9/9/9 w 2r2b3g4s4n4l18p 1");
    expect(chooseDefense(position)).toBe("1a1b");
});

it("駒を打って受けるときは、玉のそばに、詰まされない駒を打つ", () => {
    const reply = (sfen: string, move: string) =>
        chooseDefense(applyMoveWithState(parseStudySfen(sfen), move).next);
    // 角の利きを歩で遮る
    expect(reply("9/9/6k2/9/5L3/9/7L1/9/9 b B2rb4g4s4n2l18p 1", "B*5c")).toBe("P*4b");
    // 歩では詰まされるので、銀を使う
    expect(reply("8k/9/7P1/9/9/9/9/9/9 b RSr2b4g3s4n4l17p 1", "R*9b")).toBe("S*2a");
});

it("指せる手が無ければ null を返す", () => {
    const position = parseStudySfen("8k/8G/8L/9/9/9/9/9/9 w 2r2b3g4s4n3l18p 1");
    expect(isCheckmate(position)).toBe(true);
    expect(chooseDefense(position)).toBeNull();
});
