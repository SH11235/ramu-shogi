import { expect, it } from "vitest";
import { applyMoveWithState, createInitialPositionState } from "../game/board";
import { positionToBookKey } from "./book";
import { bookKeyFromPositionText } from "./tree";

const initial = createInitialPositionState();
function after(...moves: string[]) {
    return moves.reduce((position, move) => applyMoveWithState(position, move).next, initial);
}
const key = (...moves: string[]) => positionToBookKey(after(...moves));
it.each([
    ["position startpos moves 7g7f 3c3d", key("7g7f", "3c3d")],
    [`position sfen ${key("7g7f")} 2 moves 3c3d`, key("7g7f", "3c3d")],
    [`sfen ${key("7g7f")} 2`, key("7g7f")],
    [key("7g7f"), key("7g7f")],
    ["startpos", key()],
])("貼られた局面 %s を定跡の局面にする", (text, expected) => {
    expect(bookKeyFromPositionText(text)).toBe(expected);
});
it.each(["position startpos moves 7g7e", "abc", ""])("読めない局面 %s は投げる", (text) => {
    expect(() => bookKeyFromPositionText(text)).toThrow();
});
