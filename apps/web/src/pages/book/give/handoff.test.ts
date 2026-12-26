import { describe, expect, it } from "vitest";
import { HIRATE } from "../book-test-support";
import { handedRecord } from "./handoff";

const TWO_PIECE = "lnsgkgsnl/9/ppppppppp/9/9/9/PPPPPPPPP/1B5R1/LNSGKGSNL w - 1";
const names: [string, string] = ["甲", "乙"];

describe("handedRecord", () => {
    it("手順を全部渡し、見ていた局面で開く", () => {
        const moves = ["7g7f", "3c3d", "2g2f"];
        expect(handedRecord({ sfen: `${HIRATE} 1`, moves, ply: 1, names })).toEqual({
            line: { start: HIRATE, startPly: 0, moves },
            names,
            cut: false,
            ply: 1,
        });
    });

    it("駒落ちは、上手の手から始める", () => {
        const given = handedRecord({ sfen: TWO_PIECE, moves: ["3c3d", "7g7f"], ply: 2, names });
        expect(given?.line.start).toMatch(/^lnsgkgsnl\/9\/.* w -$/);
        expect(given).toMatchObject({ line: { startPly: 0, moves: ["3c3d", "7g7f"] }, ply: 2 });
    });

    it("途中図からの手順は、途中図の手数に続ける", () => {
        const sfen = "lnsgkgsnl/1r5b1/pppppp1pp/6p2/9/2P6/PP1PPPPPP/1B5R1/LNSGKGSNL b - 3";
        const given = handedRecord({ sfen, moves: ["2g2f", "8c8d"], ply: 1, names: null });
        expect(given).toMatchObject({ line: { startPly: 2, moves: ["2g2f", "8c8d"] }, ply: 3 });
        expect(handedRecord({ sfen, moves: [], ply: 0, names: null })).toMatchObject({
            line: { startPly: 2, moves: [] },
            ply: 2,
        });
    });

    it.each([
        { ply: 1, line: { startPly: 0, moves: ["7g7f", "3c3d"] }, shown: 1 },
        { ply: 3, line: { startPly: 3, moves: [] }, shown: 3 },
        { ply: 5, line: { startPly: 4, moves: ["2g2f", "8c8d"] }, shown: 5 },
        { ply: 7, line: { startPly: 7, moves: [] }, shown: 7 },
    ])("パスの間のうち、見ていた $ply 手目を含む所だけを渡す", ({ ply, line, shown }) => {
        const moves = ["7g7f", "3c3d", "pass", "pass", "2g2f", "8c8d", "pass"];
        const given = handedRecord({ sfen: `${HIRATE} 1`, moves, ply, names });
        expect(given).toMatchObject({ line, ply: shown });
    });

    it("玉の無い局面は渡せない", () => {
        const sfen = "9/9/9/9/9/9/9/9/4K4 b - 1";
        expect(handedRecord({ sfen, moves: [], ply: 0, names: null })).toBeNull();
    });
});
