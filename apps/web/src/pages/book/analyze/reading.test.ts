import { describe, expect, it } from "vitest";
import { bestOf, bookValueOf, placeMoves, type ReadMove } from "./reading";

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

describe("bestOf", () => {
    const at = (moves: string, placed: string) =>
        bestOf({ sfen: "A", depth: 1, running: true, moves: read(moves), placed: read(placed) });

    it("まだ行が無い手を飛ばして、いま 1 位の手を選ぶ", () => {
        expect(at("6i7h:55 7g7f:50 2g2f:40", "2g2f:40 7g7f:50")).toBe("7g7f");
        expect(at("6i7h:55", "2g2f:40")).toBeNull();
    });
});

describe("bookValueOf", () => {
    it("詰みは、勝つ側に寄せた値から手数を引く", () => {
        expect(bookValueOf({ kind: "cp", value: -82 })).toBe(-82);
        expect(bookValueOf({ kind: "mate", winner: "sente", plies: 7 })).toBe(31993);
        expect(bookValueOf({ kind: "mate", winner: "gote", plies: 7 })).toBe(-31993);
    });
});
