import { describe, expect, it } from "vitest";
import { bookValueOf, placeMoves, type ReadMove, rankMoves } from "./reading";

/** `"2g2f:40 7g7f:30"` を良い順の手にする。 */
const read = (moves: string, depth = 1): ReadMove[] =>
    moves.split(" ").map((entry) => {
        const [usi, value] = entry.split(":");
        return { usi, depth, pv: [], score: { kind: "cp", value: Number(value) } };
    });
const shown = (moves: readonly ReadMove[]) =>
    moves.map(({ usi, score }) => `${usi}:${score.kind === "cp" && score.value}`).join(" ");

describe("placeMoves", () => {
    const placed = read("2g2f:40 7g7f:30");
    const settled =
        (...usis: string[]) =>
        (usi: string) =>
            usis.includes(usi);

    it("順を変えずに値だけを替え、上位から外れた手は前の値のまま残す", () => {
        const next = placeMoves(placed, read("7g7f:50 6i7h:45"), settled());
        expect(shown(next)).toBe("2g2f:40 7g7f:50");
    });

    it("落ち着いた手だけを、良い順に後ろへ足す", () => {
        const latest = read("6i7h:55 1g1f:52 9g9f:51");
        const next = placeMoves(placed, latest, settled("9g9f", "6i7h"));
        expect(shown(next)).toBe("2g2f:40 7g7f:30 6i7h:55 9g9f:51");
    });
});

describe("rankMoves", () => {
    const ranked = (turn: "b" | "w", moves: string, placed: string) =>
        rankMoves({
            sfen: `A ${turn} -`,
            depth: 1,
            running: true,
            moves: read(moves),
            placed: read(placed),
        }).join(" ");

    it("上位から外れた手も入れて、出している値の良い順に並べる", () => {
        expect(ranked("b", "6i7h:55 7g7f:50 2g2f:40", "2g2f:40 7g7f:50 9i9h:60")).toBe(
            "9i9h 7g7f 2g2f",
        );
        expect(ranked("w", "8c8d:-9 3c3d:-5", "3c3d:-5 9a9b:4 8c8d:-9")).toBe("8c8d 3c3d 9a9b");
    });

    it("同じ値なら、エンジンの順にする", () => {
        expect(ranked("b", "7g7f:44 2g2f:44", "2g2f:44 1g1f:44 7g7f:44")).toBe("7g7f 2g2f 1g1f");
    });
});

describe("bookValueOf", () => {
    it("詰みは、勝つ側に寄せた値から手数を引く", () => {
        expect(bookValueOf({ kind: "cp", value: -82 })).toBe(-82);
        expect(bookValueOf({ kind: "mate", winner: "sente", plies: 7 })).toBe(31993);
        expect(bookValueOf({ kind: "mate", winner: "gote", plies: 7 })).toBe(-31993);
    });
});
