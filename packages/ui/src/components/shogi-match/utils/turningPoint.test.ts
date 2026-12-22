import { describe, expect, it } from "vitest";
import type { EngineSearchSummary, KifMove } from "./kifFormat";
import { findTurningPoint } from "./turningPoint";

/** 後手の AI が読んだ評価値を、偶数手に並べた棋譜を作る（奇数手は人の手で、読みが無い）。 */
const gameOf = (searches: (EngineSearchSummary | undefined)[]): KifMove[] =>
    searches.flatMap((engineSearch, index) => {
        const base = { kifText: "", displayText: "", usiMove: "7g7f" };
        return [
            { ...base, ply: index * 2 + 1 },
            { ...base, ply: index * 2 + 2, engineSearch },
        ];
    });

describe("findTurningPoint", () => {
    it("picks the opponent's move between the two readings that swung most toward the winner", () => {
        const found = findTurningPoint(
            gameOf([{ scoreCp: 20 }, { scoreCp: -300 }, { scoreCp: -1500 }, { scoreCp: -1600 }]),
            "gote",
        );
        expect(found?.move.ply).toBe(5);
        expect(found?.before.scoreCp).toBe(-300);
        expect(found?.after.scoreCp).toBe(-1500);
    });

    it("ignores a larger swing toward the loser", () => {
        const found = findTurningPoint(
            gameOf([{ scoreCp: 0 }, { scoreCp: 1800 }, { scoreCp: 300 }, { scoreCp: -100 }]),
            "gote",
        );
        expect(found?.move.ply).toBe(5);
    });

    it("counts either direction in a draw", () => {
        const found = findTurningPoint(
            gameOf([{ scoreCp: 0 }, { scoreCp: 900 }, { scoreCp: 500 }]),
            null,
        );
        expect(found?.move.ply).toBe(3);
    });

    it("treats a mate as decided and does not report a longer mate as a swing", () => {
        const found = findTurningPoint(
            gameOf([{ scoreCp: 0 }, { scoreMate: -9 }, { scoreMate: -7 }]),
            "gote",
        );
        expect(found?.move.ply).toBe(3);
        expect(findTurningPoint(gameOf([{ scoreMate: -9 }, { scoreMate: -7 }]), "gote")).toBeNull();
    });

    it("returns null when the game stayed close, or a reading is missing in between", () => {
        expect(findTurningPoint(gameOf([{ scoreCp: 0 }, { scoreCp: -200 }]), "gote")).toBeNull();
        expect(
            findTurningPoint(gameOf([{ scoreCp: 0 }, undefined, { scoreCp: -2000 }]), "gote"),
        ).toBeNull();
        expect(findTurningPoint(gameOf([undefined, undefined]), "gote")).toBeNull();
    });

    it("does not compare with moves played before this game started", () => {
        const moves = gameOf([{ scoreCp: 0 }, { scoreCp: -2000 }, { scoreCp: -2100 }]);
        expect(findTurningPoint(moves, "gote", 2)).toBeNull();
    });

    describe("when both sides are AIs", () => {
        const aiGameOf = (scores: number[], firstMover: "sente" | "gote" = "sente"): KifMove[] =>
            scores.map((scoreCp, index) => ({
                kifText: "",
                displayText: "",
                usiMove: "7g7f",
                ply: index + 1,
                mover:
                    (index % 2 === 0) === (firstMover === "sente")
                        ? ("sente" as const)
                        : ("gote" as const),
                engineSearch: { scoreCp },
            }));

        it("picks the move right before the other AI's reading moved", () => {
            expect(findTurningPoint(aiGameOf([0, -1500, -1500, -1500]), "gote")?.move.ply).toBe(1);
            expect(findTurningPoint(aiGameOf([0, 0, -1500, -1500]), "gote")?.move.ply).toBe(2);
        });

        it("works when gote moves first and in a draw", () => {
            expect(
                findTurningPoint(aiGameOf([0, 1500, 1500, 1500], "gote"), "sente")?.move.ply,
            ).toBe(1);
            expect(findTurningPoint(aiGameOf([0, 1500, 1500, 1500]), null)?.move.ply).toBe(1);
        });
    });
});
