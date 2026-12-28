import type { AddedGroup, AddedStatus } from "@shogi/book-client";
import { describe, expect, it } from "vitest";
import { HIRATE, testGroup } from "../book-test-support";
import { asSenteMove, walkLine } from "../positions";
import {
    addedEntries,
    countAdditions,
    needsBackup,
    removedWith,
    undoCount,
    usedMovesOf,
} from "./entries";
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

/** 1 項目を、分かれた先ごとに `/` で区切った手の並びにする。まとめて取り消せない項目には `*` を付ける。 */
const shown = (
    groups: AddedGroup[],
    removals: Removal[] = [],
    rank: Parameters<typeof addedEntries>[2] = () => 0,
) =>
    addedEntries(groups, removals, rank).map((entry) => {
        if (entry.kind === "file") return `[${entry.key}] ${entry.count}`;
        if (entry.kind === "removed") return `(${entry.removal.message})`;
        const paths = entry.paths.map((path) => path.map(({ step }) => step.usi).join(" "));
        return `${paths.join(" / ")}${entry.undo === null ? " *" : ""}`;
    });

const BASE = "2g2f 8c8d";
const first = group("最初", BASE, "3g3f");
const second = group("続き", `${BASE} 3g3f`, "8d8e", { known: false });
const third = group("その続き", `${BASE} 3g3f 8d8e`, "2f2e", { known: false });
const other = group("別の手", BASE, "1g1f", { addedAt: 5 });

describe("一覧の並び", () => {
    it("一緒に消える手を 1 つの項目にまとめ、手のつながる順に並べる", () => {
        expect(shown([other, third, second, first])).toEqual(["3g3f 8d8e 2f2e", "1g1f"]);
        expect(shown([group("A", BASE, "3g3f 8d8e")])).toEqual(["3g3f 8d8e"]);
    });

    it("続けて足した手が分かれたら、分かれた先を同じ項目の別の並びにする", () => {
        const branch = group("分かれ", `${BASE} 3g3f`, "4a3b", { known: false });
        expect(shown([first, second, branch, third])).toEqual(["3g3f 8d8e 2f2e / 4a3b"]);
    });

    it("値を伝え直している間も、値を替えた手と前に一緒に足した手を、1 つの項目にする", () => {
        const both = group("2手", BASE, "3g3f 8d8e");
        const again = group("替えた", BASE, "3g3f");
        const groups = [{ ...both, used: [false, true] }, again, other].map((one) => ({
            ...one,
            status: null,
        }));
        expect(shown(groups)).toEqual(["3g3f 8d8e", "1g1f"]);
        // 取り消すと消えるのは、項目に出ている手だけ。
        for (const entry of addedEntries(groups, [], () => 0)) {
            if (entry.kind !== "moves") throw new Error();
            const gone = removedWith(groups, entry.undo ?? []).flatMap(usedMovesOf);
            const names = (moves: typeof gone) => moves.map(({ step }) => step.usi).sort();
            expect(names(gone)).toEqual(names(entry.paths.flat()));
        }
    });

    it("値を替えただけの手は、続きの手と分けて並べる", () => {
        const revised = { ...first, status: [status({ before: { value: 5 } })] };
        const entries = addedEntries([revised, second], [], () => 0);
        expect(entries.map((entry) => entry.kind === "moves" && entry.revised)).toEqual([
            true,
            false,
        ]);
        expect(countAdditions([revised, second])).toEqual({ added: 1, revised: 1 });
    });

    it("選んだ順、手数、足した順に並べる", () => {
        const early = group("手前", "2g2f", "3c3d", { addedAt: 9 });
        const later = group("後", BASE, "9g9f", { addedAt: 9 });
        expect(shown([later, other, early])).toEqual(["3c3d", "1g1f", "9g9f"]);
        const lastFirst = (line: AddedGroup["line"]) => (line?.moves.length === 2 ? 0 : 1);
        expect(shown([early, other], [], lastFirst)).toEqual(["1g1f", "3c3d"]);
    });

    it("読み込んだファイルは見出しの下に使われる手だけを並べ、1 手だけなら足した手と同じに出す", () => {
        const file = loaded("F", group("", BASE, "3g3f 8d8e 2f2e"));
        const single = loaded("一手", group("", "2g2f", "3c3d"));
        expect(shown([{ ...file, used: [false, true, true] }, single])).toEqual([
            "3c3d",
            "[F] 2",
            "8d8e *",
            "2f2e *",
        ]);
    });

    it("後から足した同じ手に全部替わったまとまりは出さない", () => {
        expect(shown([{ ...first, used: [false] }, other])).toEqual(["1g1f"]);
    });
});

describe("一緒に取り消す手", () => {
    const idsWith = (groups: AddedGroup[], id: string) =>
        removedWith(groups, [id]).map((g) => g.id);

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

    it("値を替えた手は、前に足した同じ手も一緒に取り消し、消える手を 1 度だけ数える", () => {
        const old = { ...second, used: [false] };
        const again = { ...second, id: "替えた" };
        const all = [first, old, third, again];
        expect(idsWith(all, "替えた")).toEqual(["続き", "その続き", "替えた"]);
        expect(undoCount(all, "替えた")).toBe(2);
        expect(idsWith(all, "最初")).toEqual(["最初", "続き", "その続き", "替えた"]);
        expect(undoCount(all, "最初")).toBe(3);
        expect(shown(all)).toEqual(["3g3f 8d8e 2f2e"]);
    });

    it("盤を回して先後を入れ替えた局面で値を替えた手も、同じ手として取り消す", () => {
        const old = { ...group("前", "9g9f 1c1d 1g1f", "9c9d"), used: [false] };
        const { sfen, usi } = asSenteMove(old.steps[0]);
        const again = testGroup({
            id: "替えた",
            steps: [{ ...old.steps[0], sfen, usi, value: 2 }],
            status: [status()],
        });
        expect([sfen.split(" ")[1], usi]).toEqual(["b", "1g1f"]);
        expect(idsWith([old, again], "替えた")).toEqual(["前", "替えた"]);
        expect(shown([old, again])).toEqual(["1g1f"]);
    });

    it("ファイルから読み込んだ手の値を替えたら、読み込んだ値へ戻し、ファイルを取り消しても自分の手は残す", () => {
        const file = loaded("F", group("", BASE, "3g3f 8d8e 2f2e"));
        const mine = { ...first, id: "替えた" };
        expect(idsWith([{ ...file, used: [false, true, true] }, mine], "替えた")).toEqual([
            "替えた",
        ]);
        expect(idsWith([{ ...first, used: [false] }, file], "F")).toEqual(["F"]);
    });

    it("まだ調べていない手は、つながりが分からないので残す", () => {
        expect(idsWith([first, { ...second, status: null }], "最初")).toEqual(["最初"]);
    });
});

describe("取り消した所", () => {
    const removal = (message: string, ...groups: AddedGroup[]): Removal => ({ message, groups });

    it("手があった所に 1 行だけ残し、戻したら消える", () => {
        const removed = removal("3手", first, second, third);
        expect(shown([other], [removed])).toEqual(["(3手)", "1g1f"]);
        expect(shown([first, second, third, other], [removed])).not.toContain("(3手)");
    });

    it("同じ手をまた足したら消え、また取り消したら新しい方だけを残す", () => {
        const again = { ...first, id: "もう一度" };
        const old = removal("前", first);
        expect(shown([again], [old])).toEqual(["3g3f"]);
        expect(shown([other], [old, removal("後", again)])).toEqual(["(後)", "1g1f"]);
    });

    it("続きだけを取り消した後に元の手も取り消したら、元の手を先に戻してもらう", () => {
        const tail = removal("続き", second);
        const head = removal("最初", first);
        expect(shown([first], [tail])).toEqual(["3g3f", "(続き)"]);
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
