import type { AddedGroup } from "@shogi/book-client";
import { describe, expect, it } from "vitest";
import { HIRATE, testGroup } from "../book-test-support";
import { walkLine } from "../positions";
import { addedEntries, needsBackup, usedMoves } from "./entries";

const DAY = 24 * 60 * 60 * 1000;

/** `path` の局面で `usis` の最後を選んだまとまり。`path` が null なら読み込んだもの。 */
function group(
    id: string,
    path: string | null,
    ply: number,
    usis: string,
    addedAt = 0,
): AddedGroup {
    return testGroup({
        id,
        addedAt,
        steps: usis
            .split(" ")
            .map((usi, i) => ({ sfen: `${id} ${i}`, ply: ply + i, usi, value: 1, depth: 1 })),
        line: path === null ? null : { start: "S", startPly: 0, moves: path.split(" ") },
    });
}

const shown = (groups: AddedGroup[]) =>
    addedEntries(groups).map((entry) =>
        entry.kind === "file"
            ? `[${entry.group.id}]`
            : entry.kind === "loaded"
              ? `${entry.group.id}:${entry.move.step.usi}`
              : `${entry.group.id}:${[...entry.through, entry.move].map(({ step }) => step.usi)}`,
    );

describe("addedEntries", () => {
    it("同じ手順の中で足した手を続け、手数の順に並べる", () => {
        expect(
            shown([
                group("別の手順", "a x", 2, "p"),
                group("先", "a b c d", 4, "q"),
                group("手前", "a", 1, "r"),
                group("途中", "a b c", 3, "s"),
            ]),
        ).toEqual(["手前:r", "別の手順:p", "途中:s", "先:q"]);
    });

    it("同じ局面で足した 2 手は、足した順に続ける", () => {
        expect(
            shown([
                group("後", "a b", 2, "q", 9),
                group("先", "a b", 2, "p", 1),
                group("間", "x y", 2, "r", 5),
            ]),
        ).toEqual(["先:p", "後:q", "間:r"]);
    });

    it("途中の手も一緒に足したまとまりは 1 項目にする", () => {
        const [entry] = addedEntries([group("A", "a b c", 1, "b c d")]);
        expect(entry).toMatchObject({
            kind: "chosen",
            move: { step: { usi: "d", ply: 3 } },
            through: [{ step: { usi: "b" } }, { step: { usi: "c" } }],
            replaced: null,
        });
    });

    it("選んだ手が後から足した同じ手に替わったら、残っている途中の手を、その局面までの手順で出す", () => {
        const whole = group("前", "a b c", 1, "b c d");
        const later = group("後", null, 3, "d");
        const [entry] = addedEntries([{ ...whole, used: [true, true, false] }, later]);
        expect(entry).toMatchObject({
            kind: "chosen",
            move: { step: { usi: "c", ply: 2 } },
            through: [{ step: { usi: "b" } }],
            line: { moves: ["a", "b"] },
            replaced: { usi: "d" },
        });
        expect(shown([{ ...whole, used: [false, false, false] }, later])).toEqual(["後:d"]);
        expect(shown([{ ...whole, used: [false, true, true] }])).toEqual(["前:c,d"]);
    });

    it("読み込んだファイルは見出しの下に全部の手を並べ、1 手だけなら足した手と同じに出す", () => {
        expect(
            shown([
                group("F", null, 2, "p q"),
                group("一手", null, 9, "z"),
                group("A", "a", 1, "r"),
            ]),
        ).toEqual(["A:r", "一手:z", "[F]", "F:p", "F:q"]);
    });
});

describe("同じ手や続きの手を足したとき", () => {
    const [start, after] = walkLine({ start: HIRATE, startPly: 0, moves: ["2g2f"] });
    const step = ({ sfen, ply }: typeof start, usi: string, value: number) => ({
        sfen,
        ply,
        usi,
        value,
        depth: 1,
    });
    const file = (id: string, ...steps: AddedGroup["steps"]) => testGroup({ id, steps });

    it.each([
        ["つながっていない手が先", [false, true]],
        ["つながっていない手が後", [true, false]],
    ])("読み込んだ手は、使われるものだけを、手ごとの状態と組にして並べる: %s", (_, connected) => {
        const statuses = connected.map((connected, i) => ({ connected, value: i * 10 }));
        const groups: AddedGroup[] = [
            {
                ...file(
                    "前",
                    step(start, "9g9f", 1),
                    step(start, "1g1f", 2),
                    step(after, "8c8d", 3),
                ),
                used: [false, true, true],
                status: [{ connected: true, value: 99 }, ...statuses],
            },
            {
                ...file("替わった", step(start, "1g1f", 4), step(after, "8c8d", 5)),
                used: [false, false],
            },
        ];
        const [heading, ...rows] = addedEntries(groups);
        expect(heading).toMatchObject({ kind: "file", count: 2 });
        expect(rows).toMatchObject([
            { kind: "loaded", move: { step: { usi: "1g1f" }, status: statuses[0] } },
            { kind: "loaded", move: { step: { usi: "8c8d" }, status: statuses[1] } },
        ]);
    });

    it("行き先の局面でも手を足した手は、値がそこから決まるので、足したときの値を出さない", () => {
        const first = step(start, "2g2f", 123);
        const next = step(after, "8c8d", -200);
        const alone = usedMoves([file("A", first)]);
        const both = usedMoves([file("A", first), file("B", next)]);
        expect(alone.usedValue(first)).toBe(123);
        expect([both.usedValue(first), both.usedValue(next)]).toEqual([null, -200]);
    });
});

describe("needsBackup", () => {
    it.each([
        ["足してから 3 日まで", 12 * DAY, 15 * DAY, false],
        ["3 日を過ぎた", 12 * DAY, 15 * DAY + 1, true],
        ["全部保存してある", null, 99 * DAY, false],
    ])("%s", (_, unfiledSince, now, expected) => {
        expect(needsBackup({ unfiledSince }, now)).toBe(expected);
    });
});
