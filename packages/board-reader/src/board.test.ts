import { expect, it } from "vitest";
import { missingPieces, rotate, toSfen, validateBoard } from "./index";

it("成駒を元の種類で数え、回転時に先後も入れ替える", () => {
    const b = Array<string>(81).fill("");
    b[0] = "k";
    b[1] = "+B";
    b[15] = "b";
    b[80] = "K";
    expect(toSfen(b)).toBe("k+B7/6b2/9/9/9/9/9/9/8K");
    expect(toSfen(rotate(b))).toBe("k8/9/9/9/9/9/9/2B6/7+bK");
    expect(rotate(rotate(b))).toEqual(b);
    expect(missingPieces(b)).toEqual({ P: 18, L: 4, N: 4, S: 4, G: 4, B: 0, R: 2, K: 0 });
    expect(validateBoard(b)).toEqual([]);
});
it("二歩・玉の過不足・行き所・駒の総数をまとめて挙げる", () => {
    const board = Array<string>(81).fill("");
    Object.assign(board, {
        0: "L",
        1: "+P",
        10: "N",
        12: "P",
        21: "P",
        30: "p",
        39: "+P",
        40: "K",
        41: "K",
        50: "R",
        51: "r",
        52: "+r",
        63: "n",
        80: "p",
    });
    expect(validateBoard(board)).toEqual([
        { kind: "deadPiece", piece: "L", squares: [0] },
        { kind: "deadPiece", piece: "N", squares: [10] },
        { kind: "doublePawn", piece: "P", squares: [12, 21] },
        { kind: "duplicateKing", piece: "K", squares: [40, 41] },
        { kind: "deadPiece", piece: "n", squares: [63] },
        { kind: "deadPiece", piece: "p", squares: [80] },
        { kind: "tooMany", piece: "R", squares: [50, 51, 52] },
        { kind: "missingKing", piece: "k", squares: [] },
    ]);
    expect(missingPieces(board).R).toBe(0);
});
