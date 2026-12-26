import type { AddedGroup } from "@shogi/book-client";
import { describe, expect, it } from "vitest";
import { HIRATE } from "../book-test-support";
import { walkLine } from "../positions";
import { addedEntries, losesAdditions, needsBackup, usedMoves } from "./entries";

const DAY = 24 * 60 * 60 * 1000;

/** `path` の局面で `usis` の最後を選んだまとまり。`path` が null なら読み込んだもの。 */
function group(
    id: string,
    path: string | null,
    ply: number,
    usis: string,
    addedAt = 0,
): AddedGroup {
    return {
        id,
        addedAt,
        steps: usis
            .split(" ")
            .map((usi, i) => ({ sfen: `${id} ${i}`, ply: ply + i, usi, value: 1, depth: 1 })),
        line: path === null ? null : { start: "S", startPly: 0, moves: path.split(" ") },
        connected: true,
    };
}

const shown = (groups: AddedGroup[]) =>
    addedEntries(groups).map((entry) =>
        entry.kind === "file"
            ? `[${entry.group.id}]`
            : entry.kind === "loaded"
              ? `${entry.group.id}:${entry.step.usi}`
              : `${entry.group.id}:${[...entry.through, entry.step].map(({ usi }) => usi)}`,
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
            step: { usi: "d", ply: 3 },
            through: [{ usi: "b" }, { usi: "c" }],
        });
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
    const file = (id: string, ...steps: AddedGroup["steps"]): AddedGroup => ({
        ...group(id, null, 0, "x"),
        steps,
    });

    it("読み込み直した手は、使われる後の方だけを並べ、見出しの数もそろえる", () => {
        const groups = [
            file("前", step(start, "9g9f", 10), step(start, "1g1f", 5)),
            file("後", step(start, "9g9f", 90), step(start, "7g7f", 30)),
        ];
        expect(shown(groups)).toEqual(["[前]", "前:1g1f", "[後]", "後:9g9f", "後:7g7f"]);
        expect(addedEntries(groups)[0].group.steps).toHaveLength(1);
        const again = { ...structuredClone(groups[1]), id: "もう一度" };
        expect(shown([groups[1], again])).toEqual(shown([again]));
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
    const groups = [group("A", "a", 1, "p", 10 * DAY), group("B", "a", 1, "q", 12 * DAY)];

    it.each([
        ["最後に足してから 3 日まで", null, 15 * DAY, false],
        ["3 日を過ぎた", null, 15 * DAY + 1, true],
        ["保存した後に足した手が残っている", 11 * DAY, 20 * DAY, true],
        ["全部保存してある", 13 * DAY, 20 * DAY, false],
    ])("%s", (_, savedToFileAt, now, expected) => {
        expect(needsBackup({ groups, savedToFileAt }, now)).toBe(expected);
    });

    it("足した手が無ければ、声をかけない", () => {
        expect(needsBackup({ groups: [], savedToFileAt: null }, 99 * DAY)).toBe(false);
    });
});

it("ブラウザに残せず、ファイルにも保存していない手があるときだけ、閉じると失われる", () => {
    const groups = [group("A", "a", 1, "p", 5)];
    expect(losesAdditions({ groups, saved: false, savedToFileAt: null })).toBe(true);
    expect(losesAdditions({ groups, saved: false, savedToFileAt: 5 })).toBe(false);
    expect(losesAdditions({ groups, saved: true, savedToFileAt: null })).toBe(false);
    expect(losesAdditions({ groups: [], saved: false, savedToFileAt: null })).toBe(false);
});
