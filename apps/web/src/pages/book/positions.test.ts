import { expect, it } from "vitest";
import { HIRATE } from "./book-test-support";
import { asSenteMove, walkLine } from "./positions";

it("手順の各局面を、画面の手数で並べる", () => {
    const points = walkLine({ start: HIRATE, startPly: 3, moves: ["2g2f", "8c8d"] });
    expect(points.map(({ ply, move }) => [ply, move])).toEqual([
        [3, null],
        [4, "2g2f"],
        [5, "8c8d"],
    ]);
    expect(points[1].sfen).toBe("lnsgkgsnl/1r5b1/ppppppppp/9/9/7P1/PPPPPPP1P/1B5R1/LNSGKGSNL w -");
});

it("指せない手があれば、その手前で止める", () => {
    const points = walkLine({ start: HIRATE, startPly: 0, moves: ["2g2f", "2f2e", "8c8d"] });
    expect(points).toHaveLength(2);
});

it("後手番の手を、盤を回して先後を入れ替えた先手番の手にそろえる", () => {
    const sente = {
        sfen: "lnsgk1snl/1r4gb1/p1pppp1pp/6p2/1p5P1/2P6/PPSPPPP1P/7R1/LN1GKGSNL b Bp2P",
        usi: "2e2d",
    };
    const gote = {
        sfen: "lnsgkg1nl/1r7/p1ppppspp/6p2/1p5P1/2P6/PP1PPPP1P/1BG4R1/LNS1KGSNL w P2pb",
        usi: "8e8f",
    };
    expect(asSenteMove(sente)).toEqual(sente);
    expect(asSenteMove(gote)).toEqual({ sfen: expect.stringMatching(/ b 2PBp$/), usi: "2e2d" });
    expect(asSenteMove(gote).sfen.split(" ")[0]).toBe(sente.sfen.split(" ")[0]);
    expect(asSenteMove({ sfen: "4k4/9/9/9/9/9/+p8/9/4K4 w -", usi: "P*1a" })).toEqual({
        sfen: "4k4/9/8+P/9/9/9/9/9/4K4 b -",
        usi: "P*9i",
    });
    expect(asSenteMove({ sfen: HIRATE.replace(" b ", " w "), usi: "2c2d+" })).toEqual({
        sfen: HIRATE,
        usi: "8g8f+",
    });
});
