import { describe, expect, it } from "vitest";
import { outsideMark, outsideOf } from "./outside";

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

describe("棋譜の行の印", () => {
    const marks = (line: ReturnType<typeof at>[]) => line.map((_, i) => outsideMark(line, i));

    it("外れたきりの手には、その 1 手だけに印を付ける", () => {
        const left = [at(0, null, ["7g7f"]), at(1, "9g9f"), at(2, "3c3d"), at(3, "1g1f")];
        expect(marks(left)).toEqual([null, "left", null, null]);
        // 候補手にある手の先が無いだけなら、外れた手ではない。
        const ended = [at(0, null, ["7g7f"]), at(1, "7g7f"), at(2, "3c3d")];
        expect(marks(ended)).toEqual([null, null, null]);
    });

    it("後で定跡の局面に戻るなら、外れた最初の手に、一度外れると書く", () => {
        const back = [
            at(0, null, ["7g7f"]),
            at(1, "9g9f", ["8c8d"]),
            at(2, "3c3d", ["2g2f"]),
            at(3, "2g2f", ["8c8d"]),
            at(4, "1c1d"),
        ];
        expect(marks(back)).toEqual([null, "detour", null, null, "left"]);
    });
});

describe("定跡からの外れ方", () => {
    const line = [at(0, null, ["7g7f"]), at(1, "7g7f", ["3c3d"]), at(2, "3c3d"), at(3, "1g1f")];

    it("候補手にある手の先が無ければ、その手までを定跡とする", () => {
        const reason = { kind: "bookUntil", ply: 2 };
        expect(outsideOf(line, 2, false)).toEqual({ reason, lastPly: 1, distance: 0 });
        expect(outsideOf(line, 3, false)).toEqual({ reason, lastPly: 1, distance: 1 });
    });

    it("候補手に無い手を指したら、その手を言う", () => {
        const played = [at(0, null, ["7g7f"]), at(1, "9g9f"), at(2, "3c3d")];
        expect(outsideOf(played, 2, true)).toEqual({
            reason: { kind: "notCandidate", ply: 1, returns: false },
            lastPly: 0,
            distance: 2,
        });
    });

    it("一度外れて戻った後は、戻った所から数える", () => {
        const back = [at(0, null, ["7g7f"]), at(1, "9g9f"), at(2, "3c3d", ["2g2f"]), at(3, "2g2f")];
        expect(outsideOf(back, 1, true)?.reason).toEqual({
            kind: "notCandidate",
            ply: 1,
            returns: true,
        });
        expect(outsideOf(back, 3, true)).toMatchObject({
            reason: { kind: "bookUntil", ply: 3 },
            lastPly: 2,
        });
    });

    it("つながらない局面と、1 局面も載っていない棋譜を分ける", () => {
        const none = [at(4, null), at(5, "7i7h")];
        const kind = (positions: typeof none, isRecord: boolean) =>
            outsideOf(positions, 4, isRecord);
        expect(kind(none, true)).toEqual({
            reason: { kind: "unknownRecord" },
            lastPly: null,
            distance: 0,
        });
        expect(kind(none, false)?.reason.kind).toBe("unknownPosition");
        expect(kind([none[0]], true)?.reason.kind).toBe("unknownPosition");
        // 後で定跡に入る棋譜は、棋譜の全部が無いとは言えない。
        expect(kind([none[0], at(5, "7i7h", ["3c3d"])], true)?.reason.kind).toBe("unknownPosition");
    });

    it("手前をまだ引き終わっていなければ、決めない", () => {
        const loading = [at(0, null, [], null), at(1, "7g7f")];
        expect(outsideOf(loading, 1, false)).toBeNull();
    });
});
