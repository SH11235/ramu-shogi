import { describe, expect, it } from "vitest";
import { landingOf } from "./landing";

const at = (ply: number, move: string | null, candidates: string[] = [], known?: boolean) => ({
    ply,
    move,
    known: known ?? candidates.length > 0,
    moves: candidates.map((usi) => ({ usi })),
});

describe("渡された棋譜を開く所", () => {
    it("候補手がある最後の局面を開き、候補手にある次の手までを定跡とする", () => {
        const positions = [
            at(0, null, ["7g7f", "2g2f"]),
            at(1, "7g7f", ["3c3d"]),
            at(2, "3c3d"),
            at(3, "1g1f"),
        ];
        expect(landingOf(positions)).toEqual({ ply: 1, bookPly: 2 });
    });

    it("候補手に無い手を指していれば、その前までを定跡とする", () => {
        const positions = [at(0, null, ["2g2f"]), at(1, "7g7f")];
        expect(landingOf(positions)).toEqual({ ply: 0, bookPly: 0 });
    });

    it("一度外れて戻る棋譜は、戻った先の最後を開く", () => {
        const positions = [at(0, null, ["2g2f"]), at(1, "7g7f"), at(2, "8c8d", ["2g2f"])];
        expect(landingOf(positions)).toEqual({ ply: 2, bookPly: 2 });
    });

    it("1 局面も載っていない棋譜と途中図は、開始局面を開く", () => {
        expect(landingOf([at(4, null), at(5, "7i7h")])).toEqual({ ply: 4, bookPly: null });
    });

    it("候補手の無い局面だけが載っていれば、開始局面を開いて、そこまでを定跡とする", () => {
        expect(landingOf([at(0, null), at(1, "7g7f", [], true)])).toEqual({ ply: 0, bookPly: 1 });
    });
});
