import type { AddedGroup, AddedStatus } from "@shogi/book-client";
import { describe, expect, it } from "vitest";
import { HIRATE, testGroup } from "../book-test-support";
import { walkLine } from "../positions";
import { addedEntries, needsBackup, removedWith, undoCount } from "./entries";
import type { Removal } from "./removals";

const DAY = 24 * 60 * 60 * 1000;

const status = (change: Partial<AddedStatus> = {}): AddedStatus => ({
    connected: true,
    known: true,
    value: 1,
    before: null,
    ...change,
});

/** `path` の局面から `usis` を続けて足したまとまり。最初の局面だけが、元の定跡に載っているかを選べる。 */
function group(
    id: string,
    path: string,
    usis: string,
    { known = true, addedAt = 0 }: { known?: boolean; addedAt?: number } = {},
): AddedGroup {
    const before = path ? path.split(" ") : [];
    const moves = usis.split(" ");
    const points = walkLine({ start: HIRATE, startPly: 0, moves: [...before, ...moves] });
    const steps = moves.map((usi, i) => {
        const { sfen, ply } = points[before.length + i];
        return { sfen, ply, usi, value: 1, depth: 1 };
    });
    return testGroup({
        id,
        addedAt,
        steps,
        line: { start: HIRATE, startPly: 0, moves: [...before, ...moves.slice(0, -1)] },
        status: steps.map((_, i) => status({ known: known && i === 0 })),
    });
}

const loaded = (id: string, from: AddedGroup): AddedGroup => ({ ...from, id, line: null });

const shown = (
    groups: AddedGroup[],
    removals: Removal[] = [],
    rank: Parameters<typeof addedEntries>[2] = () => 0,
) =>
    addedEntries(groups, removals, rank).map((entry) =>
        entry.kind === "file"
            ? `[${entry.group.id}] ${entry.undo}`
            : entry.kind === "removed"
              ? `(${entry.removal.message})`
              : `${entry.group.id} ${entry.move.step.usi} ${entry.undo ?? ""}`.trimEnd(),
    );

const BASE = "2g2f 8c8d";
const first = group("最初", BASE, "3g3f");
const second = group("続き", `${BASE} 3g3f`, "8d8e", { known: false });
const third = group("その続き", `${BASE} 3g3f 8d8e`, "2f2e", { known: false });
const other = group("別の手", BASE, "1g1f", { addedAt: 5 });

describe("一覧の並び", () => {
    it("続けて足した手を元の手のすぐ下に置き、取り消すと消える数を書く", () => {
        expect(shown([other, third, second, first])).toEqual([
            "最初 3g3f 3",
            "続き 8d8e 2",
            "その続き 2f2e 1",
            "別の手 1g1f 1",
        ]);
    });

    it("途中の手も一緒に足したまとまりは、手ごとに並べ、最初の行だけで取り消せる", () => {
        expect(shown([group("A", BASE, "3g3f 8d8e")])).toEqual(["A 3g3f 2", "A 8d8e"]);
    });

    it("選んだ順、手数、足した順に並べる", () => {
        const early = group("手前", "2g2f", "3c3d", { addedAt: 9 });
        const later = group("後", BASE, "9g9f", { addedAt: 9 });
        expect(shown([later, other, early])).toEqual(["手前 3c3d 1", "別の手 1g1f 1", "後 9g9f 1"]);
        const lastFirst = (line: AddedGroup["line"]) => (line?.moves.length === 2 ? 0 : 1);
        expect(shown([early, other], [], lastFirst)).toEqual(["別の手 1g1f 1", "手前 3c3d 1"]);
    });

    it("読み込んだファイルは見出しの下に使われる手だけを並べ、1 手だけなら足した手と同じに出す", () => {
        const file = loaded("F", group("", BASE, "3g3f 8d8e 2f2e"));
        const single = loaded("一手", group("", "2g2f", "3c3d"));
        expect(shown([{ ...file, used: [false, true, true] }, single])).toEqual([
            "一手 3c3d 1",
            "[F] 2",
            "F 8d8e",
            "F 2f2e",
        ]);
    });

    it("後から足した同じ手に全部替わったまとまりは出さない", () => {
        expect(shown([{ ...first, used: [false] }, other])).toEqual(["別の手 1g1f 1"]);
    });
});

describe("一緒に取り消す手", () => {
    const idsWith = (groups: AddedGroup[], id: string) => removedWith(groups, id).map((g) => g.id);

    it("続きは残さず、手前の手は残す", () => {
        const all = [first, second, third, other];
        expect(idsWith(all, "最初")).toEqual(["最初", "続き", "その続き"]);
        expect(idsWith(all, "続き")).toEqual(["続き", "その続き"]);
        expect(undoCount(all, "最初")).toBe(3);
        expect(idsWith(all, "無い")).toEqual([]);
    });

    it("局面が元の定跡に載っていれば、そこへ進む手を取り消しても残る", () => {
        const known = group("続き", `${BASE} 3g3f`, "8d8e");
        expect(idsWith([first, known], "最初")).toEqual(["最初"]);
    });

    it("値を替えただけの手を戻しても、その先は元の定跡から着ける", () => {
        const revised = { ...first, status: [status({ before: { value: 5 } })] };
        expect(idsWith([revised, second], "最初")).toEqual(["最初"]);
    });

    it("別の手順からも着けるあいだは残る", () => {
        const swapped = group("入れ替え", "2g2f", "3c3d 3g3f 8c8d");
        const direct = group("まっすぐ", BASE, "3g3f 3c3d");
        const after = group("先", `${BASE} 3g3f 3c3d`, "2f2e", { known: false });
        const all = [swapped, direct, after];
        expect(idsWith(all, "まっすぐ")).toEqual(["まっすぐ"]);
        expect(idsWith([direct, after], "まっすぐ")).toEqual(["まっすぐ", "先"]);
    });

    it("まだ調べていない手は、つながりが分からないので残す", () => {
        expect(idsWith([first, { ...second, status: null }], "最初")).toEqual(["最初"]);
    });
});

describe("取り消した所", () => {
    const removal = (message: string, ...groups: AddedGroup[]): Removal => ({ message, groups });

    it("手があった所に 1 行だけ残し、戻したら消える", () => {
        const removed = removal("3手", first, second, third);
        expect(shown([other], [removed])).toEqual(["(3手)", "別の手 1g1f 1"]);
        expect(shown([first, second, third, other], [removed])).not.toContain("(3手)");
    });

    it("続きだけを取り消した後に元の手も取り消したら、元の手を先に戻してもらう", () => {
        const tail = removal("続き", second);
        const head = removal("最初", first);
        expect(shown([first], [tail])).toEqual(["最初 3g3f 1", "(続き)"]);
        expect(shown([], [tail, head])).toEqual(["(最初)"]);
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
