import { expect, it } from "vitest";
import { parseStudySfen } from "../study/sfen";
import { applyMoveWithState } from "./board";
import { addMove, createKifuTree, getCurrentNode, goToNode, type KifuTree } from "./kifu-tree";
import { repetitionResult } from "./repetition";

function play(tree: KifuTree, moves: string[]): KifuTree {
    let result = tree;
    for (const move of moves) {
        const next = applyMoveWithState(getCurrentNode(result).positionAfter, move);
        if (!next.ok) throw new Error(move);
        result = addMove(result, move, next.next);
    }
    return result;
}

it("開始局面を含め4回で千日手とし、待った後の別手順には終局を引き継がない", () => {
    const sfen = "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1";
    const cycle = ["5i6h", "5a6b", "6h5i", "6b5a"];
    const third = play(createKifuTree(parseStudySfen(sfen), sfen), [...cycle, ...cycle]);
    expect(repetitionResult(third)).toBeNull();
    const fourth = play(third, cycle);
    expect(repetitionResult(fourth)).toEqual({
        winner: null,
        reason: { kind: "repetition" },
        totalMoves: 12,
    });
    const alternative = play(goToNode(fourth, third.currentNodeId), ["7g7f"]);
    expect(repetitionResult(alternative)).toBeNull();
});

it("パス権が減っても、同じ盤・持ち駒・手番の4回目を千日手とする", () => {
    const sfen = "8k/9/9/9/9/9/9/9/K8 b - 1";
    const position = { ...parseStudySfen(sfen), passRights: { sente: 3, gote: 3 } };
    const tree = play(createKifuTree(position, sfen), Array<string>(6).fill("pass"));
    expect(repetitionResult(tree)).toEqual({
        winner: null,
        reason: { kind: "repetition" },
        totalMoves: 6,
    });
});

it.each([
    {
        sfen: "8k/9/9/9/9/9/9/9/K5R2 b - 1",
        entry: "3i1i",
        cycle: ["1a2a", "1i2i", "2a1a", "2i1i"],
        loser: "sente",
        winner: "gote",
    },
    {
        sfen: "2r5k/9/9/9/9/9/9/9/K8 w - 1",
        entry: "7a9a",
        cycle: ["9i8i", "9a8a", "8i9i", "8a9a"],
        loser: "gote",
        winner: "sente",
    },
])("連続王手をかけた $loser の反則負けにする", ({ sfen, entry, cycle, loser, winner }) => {
    const tree = play(createKifuTree(parseStudySfen(sfen), sfen), [
        entry,
        ...cycle,
        ...cycle,
        ...cycle,
    ]);
    expect(repetitionResult(tree)).toEqual({
        winner,
        reason: { kind: "perpetual_check", loser },
        totalMoves: 13,
    });
});
