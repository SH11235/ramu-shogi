import { describe, expect, it } from "vitest";
import { departures, outsideOf, unlisted } from "./outside";

const at = (
    ply: number,
    move: string | null,
    candidates: string[] = [],
    known?: boolean | null,
) => ({
    ply,
    move,
    known: known === undefined ? candidates.length > 0 : known,
    moves: candidates.map((usi) => ({ usi })),
});

it("候補手に無い手を、指した先が定跡の局面かどうかで言い分ける。引き終わるまでは決めない", () => {
    const line = [at(0, null, ["7g7f"]), at(1, "9g9f", ["8c8d"]), at(2, "8c8d"), at(3, "1g1f")];
    expect(line.map((_, i) => unlisted(line, i))).toEqual([null, "returns", null, "outside"]);
    expect(unlisted([at(0, null, [], null), at(1, "9g9f")], 1)).toBeNull();
    expect(unlisted([at(0, null, ["7g7f"]), at(1, "9g9f", [], null)], 1)).toBeNull();
});

describe("定跡から出た所", () => {
    it("出た手と、また候補手のある局面に着いた手数を、順に全部並べる", () => {
        const line = [
            at(0, null, ["7g7f"]),
            at(1, "9g9f"),
            at(2, "8c8d"),
            at(3, "7g7f", ["3c3d"]),
            at(4, "1c1d"),
        ];
        expect(departures(line)).toEqual([
            { ply: 1, ends: false, until: 3 },
            { ply: 4, ends: false, until: null },
        ]);
    });

    it("候補手に無い手でも、着いた局面に候補手があれば、出たと数えない", () => {
        const line = [at(0, null, ["7g7f"]), at(1, "9g9f", ["8c8d"]), at(2, "8c8d", ["7g7f"])];
        expect(departures(line)).toEqual([]);
    });

    it("終わりの手が候補手にあれば、その先が無くても、出たと数えない", () => {
        expect(departures([at(0, null, ["7g7f"]), at(1, "7g7f")])).toEqual([]);
    });
});

describe("定跡からの外れ方", () => {
    const line = [at(0, null, ["7g7f"]), at(1, "7g7f", ["3c3d"]), at(2, "3c3d"), at(3, "1g1f")];

    it("候補手にある手の先が無ければ、その次の手から定跡に無い", () => {
        const leave = { ply: 3, ends: true, until: null };
        expect(outsideOf(line, 2)).toEqual({ kind: "left", leave, distance: 0 });
        expect(outsideOf(line, 3)).toEqual({ kind: "left", leave, distance: 1 });
    });

    it("候補手に無い手を指したら、その手を言う", () => {
        const played = [at(0, null, ["7g7f"]), at(1, "9g9f"), at(2, "3c3d")];
        const leave = { ply: 1, ends: false, until: null };
        expect(outsideOf(played, 2)).toEqual({ kind: "left", leave, distance: 2 });
    });

    it("一度外れて戻った後は、戻った所から数える", () => {
        const back = [at(0, null, ["7g7f"]), at(1, "9g9f"), at(2, "3c3d", ["2g2f"]), at(3, "2g2f")];
        expect(outsideOf(back, 1)).toMatchObject({ leave: { ply: 1, ends: false, until: 2 } });
        expect(outsideOf(back, 3)).toMatchObject({ leave: { ply: 4, ends: true, until: null } });
    });

    it("候補手のある局面を 1 度も通っていなければ、外れた手を言わない", () => {
        const none = [at(4, null), at(5, "7i7h")];
        expect(outsideOf(none, 5)).toEqual({ kind: "unknown", distance: 1 });
    });

    it("手前をまだ引き終わっていなければ、決めない", () => {
        expect(outsideOf([at(0, null, [], null), at(1, "7g7f")], 1)).toBeNull();
    });
});
