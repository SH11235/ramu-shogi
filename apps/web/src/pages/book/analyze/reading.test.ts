import { describe, expect, it } from "vitest";
import {
    analysisRows,
    bookValueOf,
    onOnePath,
    type Reading,
    type ReadList,
    settleList,
} from "./reading";

/** `"2g2f:40 7g7f:30"` を良い順の結果にする。 */
function reading(moves: string, depth: number, extra: Partial<Reading> = {}): Reading {
    return {
        sfen: "A",
        depth,
        running: true,
        moves: moves.split(" ").map((entry) => {
            const [usi, value] = entry.split(":");
            const score = { kind: "cp" as const, value: Number(value) };
            return { usi, depth, pv: [], score };
        }),
        ...extra,
    };
}

const shown = (list: ReadList) =>
    list.moves
        .map(({ usi, score }) => `${usi}:${score.kind === "cp" ? score.value : "詰み"}`)
        .join(" ");

describe("settleList", () => {
    const first = settleList(null, reading("2g2f:40 7g7f:30", 10), null, false);

    it("値と並びを一緒に替え、候補から落ちた手の値は残さない", () => {
        expect(shown(settleList(first, reading("7g7f:50 2g2f:20", 11), null, false))).toBe(
            "7g7f:50 2g2f:20",
        );
        expect(shown(settleList(first, reading("6i7h:55 2g2f:40", 11), null, false))).toBe(
            "6i7h:55 2g2f:40",
        );
    });

    it.each([
        ["7g7f:50 2g2f:20", "2g2f:20 7g7f:50", "7g7f:50 2g2f:20"],
        ["6i7h:55 2g2f:40", "2g2f:40 7g7f:30 6i7h:55", "6i7h:55 2g2f:40 7g7f:30"],
        ["6i7h:55 7g7f:40", "7g7f:40 6i7h:55", "6i7h:55 7g7f:40"],
    ])(
        "7g7f を押した直後は %s が届いても並びを残し、放すと良い順に戻す",
        (next, held, released) => {
            const pressed = settleList(first, first.source, "7g7f", true);
            const updated = settleList(pressed, reading(next, 11), "7g7f", true);
            expect(shown(updated)).toBe(held);
            expect(shown(settleList(updated, updated.source, "7g7f", false))).toBe(released);
        },
    );

    it("別の局面の結果には、前の局面の並びを混ぜない", () => {
        const other = reading("3c3d:-10", 1, { sfen: "B" });
        expect(shown(settleList(first, other, "2g2f", true))).toBe("3c3d:-10");
    });
});

describe("analysisRows", () => {
    it("検討の順に並べて定跡の値を添え、読んでいない候補手を続ける", () => {
        const book = ["7g7f", "2g2f", "5g5f"].map((usi) => ({
            usi,
            value: 1,
            loss: 0,
            depth: 1,
            origin: "book" as const,
        }));
        const rows = analysisRows(reading("2g2f:40 6i7h:30 7g7f:20", 1).moves, book);
        expect(
            rows.map(({ usi, read, book: known }) => [usi, read !== null, known !== null]),
        ).toEqual([
            ["2g2f", true, true],
            ["6i7h", true, false],
            ["7g7f", true, true],
            ["5g5f", false, true],
        ]);
    });
});

describe("bookValueOf", () => {
    it("詰みは、勝つ側に寄せた値から手数を引く", () => {
        expect(bookValueOf({ kind: "cp", value: -82 })).toBe(-82);
        expect(bookValueOf({ kind: "mate", winner: "sente", plies: 7 })).toBe(31993);
        expect(bookValueOf({ kind: "mate", winner: "gote", plies: 7 })).toBe(-31993);
    });
});

describe("onOnePath", () => {
    const at = (moves: string, ply: number, start = "S") => ({
        line: { start, startPly: 0, moves: moves.split(" ") },
        ply,
    });

    it.each([
        ["手を進めた", at("a b c", 1), at("a b c", 3), true],
        ["戻って別の手を選んだ", at("a b c", 1), at("a x", 2), true],
        ["分かれた先から元の手順の続きへ", at("a x", 2), at("a b c", 3), false],
        ["似た局面へ", at("a b", 0), at("a b", 0, "T"), false],
    ])("%s", (_, from, to, expected) => {
        expect(onOnePath(from, to)).toBe(expected);
    });
});
