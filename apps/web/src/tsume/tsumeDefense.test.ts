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
    const reply = chooseDefense(position);
    const losing = listLegalMoves(position).filter((move) =>
        mates(applyMoveWithState(position, move).next),
    );
    expect(losing.length).toBeGreaterThan(0);
    expect(losing).not.toContain(reply);
});

it("王手の駒をただで取れるなら取る", () => {
    const position = parseStudySfen("8k/8G/9/9/9/9/9/9/9 w 2r2b3g4s4n4l18p 1");
    expect(chooseDefense(position)).toBe("1a1b");
});

it("指せる手が無ければ null を返す", () => {
    const position = parseStudySfen("8k/8G/8L/9/9/9/9/9/9 w 2r2b3g4s4n3l18p 1");
    expect(isCheckmate(position)).toBe(true);
    expect(chooseDefense(position)).toBeNull();
});
