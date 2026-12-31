import { describe, expect, it } from "vitest";
import { parseStudySfen } from "../study/sfen";
import { getAllSquares } from "./board";
import { isLegalMove, listLegalMoves } from "./legal-moves";

const legal = (sfen: string) => listLegalMoves(parseStudySfen(sfen));

describe("listLegalMoves", () => {
    it.each([
        ["lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1", 30],
        // 指し手生成の確認で広く使われる、合法手の多い局面
        ["R8/2K1S1SSk/4B4/9/9/9/9/9/1L1L1L3 b RBGSNLP3g3n17p 1", 593],
        ["l6nl/5+P1gk/2np1S3/p1p4Pp/3P2Sp1/1PPb2P1P/P5GS1/R8/LN4bKL w GR5pnsg 1", 207],
    ])("%s は %i 手", (sfen, count) => {
        expect(legal(sfen)).toHaveLength(count);
    });

    it("攻め方の玉が無い局面でも手を返す", () => {
        expect(legal("7k1/9/7G1/9/9/9/9/9/9 b G2r2b2g4s4n4l18p 1")).toContain("G*2b");
    });

    it("打ち歩詰めと二歩を除き、突き歩詰めは認める", () => {
        const dropMate = "8k/7R1/8G/9/9/9/9/9/9 b P2b3g4s4n4l17pr 1";
        expect(legal(dropMate)).not.toContain("P*1b");
        expect(legal("4k4/9/9/9/4P4/9/9/9/9 b P2r2b4g4s4n4l16p 1")).not.toContain("P*5c");
    });

    it("行き所のない段へは成る手だけを返す", () => {
        const moves = legal("k8/6P2/9/9/9/9/9/9/8K b - 1");
        expect(moves).toContain("3b3a+");
        expect(moves).not.toContain("3b3a");
    });

    it("王手中は利きを遮る合駒だけを許し、元の局面を変えない", () => {
        const position = parseStudySfen("k3r4/9/9/9/9/9/9/9/4K4 b BGP 1");
        const before = structuredClone(position);
        const moves = listLegalMoves(position);
        for (const piece of ["B", "G", "P"]) {
            expect(moves).toContain(`${piece}*5h`);
            expect(moves).not.toContain(`${piece}*4h`);
        }
        expect(position).toEqual(before);
    });

    it("後手の打ち歩詰めも除く", () => {
        expect(legal("9/9/9/9/9/9/g8/1r7/K8 w p 1")).not.toContain("P*9h");
    });

    it("王手を放置する手を除く", () => {
        expect(legal("k3r4/9/9/9/9/9/9/4G4/4K4 b - 1")).not.toContain("5h4h");
    });
});

describe("isLegalMove", () => {
    const squares = getAllSquares();
    const everyMove = squares.flatMap((to) => [
        ...squares.flatMap((from) => [`${from}${to}`, `${from}${to}+`]),
        ...["R", "B", "G", "S", "N", "L", "P"].map((type) => `${type}*${to}`),
    ]);

    it.each([
        ["平手の開始局面", "lnsgkgsnl/1r5b1/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL b - 1"],
        ["駒の多い局面", "l6nl/5+P1gk/2np1S3/p1p4Pp/3P2Sp1/1PPb2P1P/P5GS1/R8/LN4bKL w GR5pnsg 1"],
        ["行き所のない段", "k8/6P2/9/9/9/9/9/9/8K b - 1"],
        ["打ち歩詰めと二歩", "8k/7R1/8G/9/9/9/9/9/9 b P2b3g4s4n4l17pr 1"],
        ["後手の打ち歩詰め", "9/9/9/9/9/9/g8/1r7/K8 w p 1"],
        ["王手を受ける局面", "k3r4/9/9/9/9/9/9/9/4K4 b BGP 1"],
        ["動かすと玉を取られる駒", "k3r4/9/9/9/9/9/9/4G4/4K4 b - 1"],
        ["攻め方の玉が無い局面", "7k1/9/7G1/9/9/9/9/9/9 b G2r2b2g4s4n4l18p 1"],
    ])("%s で、合法手の一覧と同じ答えになる", (_, sfen) => {
        const position = parseStudySfen(sfen);
        const accepted = everyMove.filter((move) => isLegalMove(position, move));
        expect(new Set(accepted)).toEqual(new Set(listLegalMoves(position)));
    });

    it.each(["", "pass", "7g", "resign", "K*5e"])("手として読めない %j は指せない", (move) => {
        const position = parseStudySfen("4k4/9/9/9/9/9/9/9/4K4 b - 1");
        expect(isLegalMove(position, move)).toBe(false);
    });
});
