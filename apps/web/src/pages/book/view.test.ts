import type { BookLine, SimilarPosition } from "@shogi/book-client";
import { describe, expect, it } from "vitest";
import {
    type BookView,
    backToKifu,
    backToOrigin,
    canReturnToKifu,
    choose,
    chooseInOrigin,
    flip,
    goTo,
    isAtSimilar,
    isStartPly,
    kifuMoveAt,
    lastView,
    openLine,
    openSimilar,
    panelAfterReload,
    plyForTurn,
    previousLine,
    previousMoveAt,
    restoreView,
    searchOf,
    setPanel,
    startView,
    waysBack,
} from "./view";

const line = (...moves: string[]): BookLine => ({ start: "start", startPly: 0, moves });
/** 通った手 a b の先に c d e を延ばして見せている所。 */
const shown = ["a", "b", "c", "d", "e"];
const reading = (ply = 2): BookView => ({ ...startView(line("a", "b")), ply });

const found = (turn: "sente" | "gote"): SimilarPosition => ({
    sfen: `found-${turn}`,
    turn,
    differences: [],
    changes: 1,
    places: 1,
    squares: [],
    best: null,
});

describe("goTo", () => {
    it("延ばした先へ進むと、進んだ所までを通った手にする", () => {
        const { view, history } = goTo(reading(), 4, shown);
        expect(view.line.moves).toEqual(["a", "b", "c", "d"]);
        expect([view.ply, history]).toEqual([4, "replace"]);
    });

    it("戻っても、通った手は減らない", () => {
        const { view } = goTo(reading(), 0, shown);
        expect(view.line.moves).toEqual(["a", "b"]);
        expect(view.ply).toBe(0);
    });

    it("手順の外の手数は端で止める", () => {
        expect(goTo(reading(), 99, shown).view.ply).toBe(5);
        expect(goTo(reading(), -3, shown).view.ply).toBe(0);
    });

    it("棋譜の上で動いたら、棋譜の見ていた手数を直す", () => {
        const kifu = openLine(reading(), line("x", "y", "z"), "kifu", { ply: 1 }).view;
        const moved = goTo(kifu, 3, ["x", "y", "z", "book"]).view;
        expect(moved.kifu?.ply).toBe(3);
        const beyond = goTo(moved, 4, ["x", "y", "z", "book"]).view;
        expect(beyond.kifu?.ply).toBe(3);
        expect(canReturnToKifu(beyond)).toBe(false);
    });
});

describe("choose", () => {
    it("次の手を選ぶと、手順を変えずに 1 手進む", () => {
        expect(choose(reading(1), "b", shown)).toEqual({
            view: { ...reading(), ply: 2 },
            history: "replace",
        });
    });

    it("延ばした先の次の手を選ぶと、その手を通った手にする", () => {
        const { view, history } = choose(reading(), "c", shown);
        expect(view.line.moves).toEqual(["a", "b", "c"]);
        expect([view.before, history]).toEqual([null, "replace"]);
    });

    it("別の手を選ぶと分岐し、いままでの手順を前の手順にする", () => {
        const { view, history } = choose(reading(2), "other", shown, 1);
        expect(view.line.moves).toEqual(["a", "other"]);
        expect([view.ply, history]).toEqual([2, "push"]);
        expect(view.before).toEqual({
            line: line("a", "b"),
            from: "book",
            ply: 2,
            similar: null,
        });
        expect(previousMoveAt(view, 2)).toBe("b");
        expect(previousMoveAt(view, 1)).toBeNull();
    });

    it("延ばした先の途中で分岐すると、そこまでの手が入る", () => {
        expect(choose(reading(), "other", shown, 4).view.line.moves).toEqual([
            "a",
            "b",
            "c",
            "d",
            "other",
        ]);
    });

    it("続けて指す手も、1 回の分岐で入る", () => {
        const { view, history } = choose(reading(2), "other", shown, 1, ["next"]);
        expect(view.line.moves).toEqual(["a", "other", "next"]);
        expect([view.ply, view.before?.ply, history]).toEqual([3, 2, "push"]);
        // 全部が手順の上にあれば、分岐しない。
        const along = choose(reading(1), "b", shown, 1, ["c"]);
        expect([along.view.ply, along.view.before, along.history]).toEqual([3, null, "replace"]);
    });

    it("検討の欄は開いたまま、画像の確認は閉じる", () => {
        const analyzing = { ...reading(), panel: "analyze" as const };
        expect(choose(analyzing, "other", shown).view.panel).toBe("analyze");
        const image = { ...reading(), panel: "image" as const };
        expect(openLine(image, line(), "image").view.panel).toBe("moves");
    });
});

describe("前の手順へ", () => {
    it("2 回押すと元の手順と手数に戻る", () => {
        const branched = choose(reading(2), "other", shown, 1).view;
        const once = previousLine(branched);
        expect(once.view.line).toEqual(line("a", "b"));
        expect([once.view.ply, once.history]).toEqual([2, "push"]);
        const twice = previousLine(once.view).view;
        expect(twice.line).toEqual(branched.line);
        expect(twice.ply).toBe(branched.ply);
    });
});

describe("棋譜へ戻る", () => {
    const kifuLine = line("x", "y", "z");
    const kifu = openLine(reading(), kifuLine, "kifu", { ply: 2, names: ["甲", "乙"] }).view;

    it("分岐した後、見ていた手数へ戻る", () => {
        const branched = choose(kifu, "other", kifuLine.moves, 1).view;
        expect(canReturnToKifu(kifu)).toBe(false);
        expect(canReturnToKifu(branched)).toBe(true);
        expect(kifuMoveAt(branched, 1)).toBe("y");
        expect(kifuMoveAt(branched, 2)).toBeNull();
        const { view, history } = backToKifu(branched);
        expect([view.line, view.ply, view.from, history]).toEqual([kifuLine, 2, "kifu", "push"]);
    });

    it("別の棋譜を渡した後に前の棋譜へ戻っても、渡した棋譜へ戻れる", () => {
        const second = openLine(kifu, line("p"), "kifu").view;
        const first = previousLine(second).view;
        expect(first.line).toEqual(kifuLine);
        expect(canReturnToKifu(first)).toBe(true);
        expect(goTo(first, 3, kifuLine.moves).view.kifu?.ply).toBe(0);
    });
});

describe("似た局面", () => {
    it("元の局面の手数に、手番に合わせた手数を付ける", () => {
        const cards = [found("sente"), found("gote")];
        const first = openSimilar(reading(2), cards, 0).view;
        expect(first.line).toEqual({ start: "found-sente", startPly: 2, moves: [] });
        const second = openSimilar(first, cards, 1).view;
        expect(second.line.startPly).toBe(3);
        expect(second.similar?.ply).toBe(2);
        expect(second.before?.line).toEqual(line("a", "b"));
        const back = backToOrigin(second).view;
        expect([back.line, back.ply, back.similar]).toEqual([line("a", "b"), 2, null]);
    });

    it("似た局面から進めた手順で探し直すと、探した局面へ戻り、さらに前の元へも戻れる", () => {
        const first = openSimilar(reading(2), [found("sente")], 0).view;
        const searched = choose(first, "p", []).view;
        const second = openSimilar(searched, [found("gote")], 0).view;
        expect(restoreView(structuredClone(second))).toEqual(second);
        const back = backToOrigin(second).view;
        expect([back.line, back.ply]).toEqual([searched.line, searched.ply]);
        const start = backToOrigin(back).view;
        expect([start.line, start.ply, start.similar]).toEqual([line("a", "b"), 2, null]);
    });

    it("検討の欄から開いても、似た局面を行き来できる閲覧になる", () => {
        const analyzing = setPanel(reading(2), "analyze").view;
        const view = openSimilar(analyzing, [found("sente")], 0).view;
        expect(view.panel).toBe("moves");
        expect(isAtSimilar(view)).toBe(true);
    });

    it("前の手順から戻ると、似た局面の並びも戻る", () => {
        const similar = openSimilar(reading(2), [found("sente")], 0).view;
        const again = previousLine(backToOrigin(similar).view).view;
        expect(again.similar?.found).toHaveLength(1);
    });

    it("元の手順で同じ手を選ぶとその先へ、違う手を選ぶと元の手順から分岐する", () => {
        const names: [string, string] = ["甲", "乙"];
        const kifu = openLine(reading(), line("x", "y", "z"), "kifu", { ply: 2, names }).view;
        const similar = openSimilar(kifu, [found("sente")], 0).view;

        const same = chooseInOrigin(similar, "y", 1);
        expect(same.view).toMatchObject({ line: line("x", "y", "z"), from: "kifu", ply: 2 });
        expect(same.view).toMatchObject({ similar: null, kifu: { ply: 2, names } });
        expect(same.history).toBe("push");
        expect(same.view.before?.line.start).toBe("found-sente");

        const other = chooseInOrigin(similar, "w", 1);
        expect(other.view).toMatchObject({ line: line("x", "w"), from: "book", ply: 2 });
        expect(other.view).toMatchObject({ similar: null, kifu: { names } });
        expect(other.history).toBe("push");
        expect(backToOrigin(similar, 1).view).toMatchObject({ ply: 1, kifu: { names } });
    });

    it("札を開いた所から手を進めると、探した局面との違いを出さない", () => {
        const similar = openSimilar(reading(2), [found("sente")], 0).view;
        expect(isAtSimilar(similar)).toBe(true);
        expect(isAtSimilar(choose(similar, "p", ["p"]).view)).toBe(false);
        expect(isAtSimilar({ ...similar, panel: "analyze" })).toBe(false);
        expect(isAtSimilar(reading())).toBe(false);
    });

    it("帰り道のうち、同じ局面へ戻るものは 1 つだけにする", () => {
        expect(waysBack(reading())).toEqual([]);
        const kifu = openLine(startView(line()), line("x", "y", "z"), "kifu", { ply: 2 }).view;
        const similar = openSimilar({ ...kifu, before: null }, [found("sente")], 0).view;
        expect(waysBack(similar)).toEqual(["origin"]);

        const branched = choose(kifu, "w", ["x", "y", "z"], 1).view;
        expect(waysBack(branched)).toEqual(["kifu"]);
        const again = choose(branched, "v", ["x", "w"], 0).view;
        expect(waysBack(again)).toEqual(["kifu", "previous"]);
        const from = openSimilar(again, [found("sente")], 0).view;
        expect(waysBack(from)).toEqual(["origin", "kifu"]);
    });

    it("手番と手数の偶奇をそろえる", () => {
        expect([plyForTurn(0, "sente"), plyForTurn(0, "gote")]).toEqual([0, 1]);
        expect([plyForTurn(15, "gote"), plyForTurn(15, "sente")]).toEqual([15, 16]);
    });
});

describe("欄と履歴", () => {
    it("欄を開くと積み、閉じると置き換える", () => {
        const opened = setPanel(reading(), "analyze");
        expect(opened.history).toBe("push");
        expect(setPanel(opened.view, "moves").history).toBe("replace");
        expect(flip(reading())).toMatchObject({ view: { flipped: true }, history: "replace" });
    });

    it("URL に手順と局面を出さない", () => {
        const analyzing = { ...reading(), panel: "analyze" as const };
        expect(searchOf(analyzing, "id")).toEqual({ book: "id", ply: 2, view: "analyze" });
        expect(searchOf(reading(), "sample", "yagura")).toEqual({
            book: "sample",
            opening: "yagura",
            ply: 2,
        });
    });

    it("読み込み直した後に残す欄", () => {
        expect(
            (["analyze", "added", "cut", "image", "place", "export", undefined] as const).map(
                panelAfterReload,
            ),
        ).toEqual(["analyze", "added", "cut", "moves", "moves", "moves", "moves"]);
    });

    it("history.state から戻し、形の違うものは捨てる", () => {
        const view = openSimilar(reading(2), [found("sente")], 0).view;
        expect(restoreView(structuredClone(view))).toEqual(view);
        expect(restoreView(undefined)).toBeNull();
        expect(restoreView({ ...view, line: { start: "x" } })).toBeNull();
        expect(restoreView({ ...view, panel: "unknown" })).toBeNull();
        expect(restoreView({ ...view, ply: view.ply + 1 })).toBeNull();
    });

    it("手数の大きすぎる手順は、端末にも履歴にも残っていなかったことにする", () => {
        expect([0, 10_000, 10_001, 1.5, -1, 1e30].map(isStartPly)).toEqual([
            true,
            true,
            false,
            false,
            false,
            false,
        ]);
        const far = { ...line("a"), startPly: 1e30 };
        expect(lastView({ line: far, ply: 1e30 })).toBeNull();
        expect(restoreView(startView(far))).toBeNull();
        expect(lastView({ line: line("a"), ply: 1 })).toMatchObject({ ply: 1 });
        expect(lastView(null)).toBeNull();
    });
});
