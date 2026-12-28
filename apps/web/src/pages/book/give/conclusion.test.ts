import { describe, expect, it } from "vitest";
import { concludeRecord, landingOf } from "./conclusion";

const at = (ply: number, move: string | null, candidates: string[] = [], known?: boolean) => ({
    ply,
    move,
    known: known ?? candidates.length > 0,
    moves: candidates.map((usi) => ({ usi })),
});

const hirate = at(0, null, ["7g7f", "2g2f"]);

describe("渡された棋譜を開く手数", () => {
    it("候補手がある最後の局面を開く", () => {
        const positions = [hirate, at(1, "7g7f", ["3c3d"]), at(2, "3c3d"), at(3, "1g1f")];
        expect(landingOf(positions)).toBe(1);
        // 一度外れて戻る棋譜は、戻った先。
        expect(landingOf([hirate, at(1, "9g9f"), at(2, "8c8d", ["2g2f"])])).toBe(2);
    });

    it("1 局面も載っていない棋譜は、開始局面を開く", () => {
        expect(landingOf([at(4, null), at(5, "7i7h")])).toBe(4);
    });
});

describe("棋譜の結論", () => {
    const known = [hirate, at(1, "7g7f", ["3c3d"]), at(2, "3c3d", ["2g2f"])];
    const cut = { usi: "P*2b" };

    it("定跡にない手から先が全部外れたら、その手を言う", () => {
        const left = [...known, at(3, "1g1f"), at(4, "1c1d")];
        const told = { kind: "left", ply: 3, ends: false, strays: [], landing: 2 };
        expect(concludeRecord(left, null)).toEqual(told);
        // 反則の手より前に外れていれば、外れた手の方が先に知りたいこと。
        expect(concludeRecord(left, cut)).toEqual(told);
    });

    it("その前にも外れていたら、その手数と、最後に戻った局面も言う", () => {
        const twice = [hirate, at(1, "9g9f"), at(2, "3c3d", ["2g2f"]), at(3, "1g1f")];
        expect(concludeRecord(twice, null)).toEqual({
            kind: "left",
            ply: 3,
            ends: false,
            strays: [1, 2],
            landing: 2,
        });
    });

    it("定跡の終わりを越えて指していたら、定跡の方が終わっていたと言う", () => {
        const beyond = [...known, at(3, "2g2f"), at(4, "8c8d")];
        expect(concludeRecord(beyond, null)).toMatchObject({
            kind: "left",
            ply: 4,
            ends: true,
            landing: 2,
        });
    });

    it("最後まで定跡にあれば、そう言う", () => {
        expect(concludeRecord(known, null)).toEqual({ kind: "throughout" });
        // 終わりの手が候補手にあれば、その先が無くてもよい。
        expect(concludeRecord([...known, at(3, "2g2f")], null)).toEqual({ kind: "throughout" });
    });

    it("途中で外れて戻ったら、最後まで定跡にある手とは言わない", () => {
        const back = [hirate, at(1, "9g9f"), at(2, "3c3d", ["2g2f"])];
        expect(concludeRecord(back, null)).toEqual({ kind: "returned", strays: [1, 2] });
    });

    it("定跡の中で止めたら、止めた手を言う", () => {
        expect(concludeRecord(known, cut)).toEqual({ kind: "cut", ply: 3 });
    });

    it("1 局面も無い棋譜と、まだ引き終わっていない棋譜", () => {
        expect(concludeRecord([at(0, null), at(1, "7g7f")], null)).toEqual({ kind: "unknown" });
        const loading = { ...at(3, "1g1f"), known: null };
        expect(concludeRecord([...known, loading], null)).toBeNull();
    });
});
