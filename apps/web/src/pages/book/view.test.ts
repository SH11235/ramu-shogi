import type { BookLine, SimilarPosition } from "@shogi/book-client";
import { describe, expect, it } from "vitest";
import { sampleLine } from "./sample";
import {
    type BookView,
    backTarget,
    backTo,
    behindFound,
    branchPly,
    choose,
    cutView,
    flip,
    fromEntrance,
    goBack,
    goTo,
    isAtFork,
    isAway,
    isStartPly,
    kifuMoveAt,
    onKifu,
    openLine,
    openSimilar,
    panelAfterReload,
    plyForTurn,
    restoreView,
    returnsToDetour,
    setPanel,
    startsLoose,
    startView,
} from "./view";

const line = (...moves: string[]): BookLine => ({ start: "start", startPly: 0, moves });
/** 通った手 a b の先に c d e を延ばして見せている所。 */
const shown = ["a", "b", "c", "d", "e"];
const reading = (ply = 2): BookView => goTo(startView(line("a", "b"), 2), ply, shown).view;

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

    it("棋譜の終わりから先へ進んでも、棋譜の上にいるとみなす", () => {
        const kifu = openLine(reading(), line("x", "y", "z"), "kifu", { ply: 1 }).view;
        const beyond = goTo(kifu, 4, ["x", "y", "z", "book"]).view;
        expect(onKifu(beyond)).toBe(true);
        expect(beyond.opened).toMatchObject({ line: line("x", "y", "z"), ply: 3 });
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
        expect([isAway(view), history]).toEqual([false, "replace"]);
    });

    it("別の手を選ぶと、開いた手順から分かれる", () => {
        const { view, history } = choose(reading(2), "other", shown, 1);
        expect(view.line.moves).toEqual(["a", "other"]);
        expect([view.ply, history]).toEqual([2, "push"]);
        expect(isAway(view)).toBe(true);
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
        expect([view.ply, history]).toEqual([3, "push"]);
        // 全部が手順の上にあれば、分岐しない。それでも、ブラウザの「戻る」では元の手数へ戻る。
        const along = choose(reading(1), "b", shown, 1, ["c"]);
        expect([along.view.ply, isAway(along.view), along.history]).toEqual([3, false, "push"]);
    });

    it("検討の欄は開いたまま、画像の確認は閉じる", () => {
        const analyzing = { ...reading(), panel: "analyze" as const };
        expect(choose(analyzing, "other", shown).view.panel).toBe("analyze");
        const image = { ...reading(), panel: "image" as const };
        expect(openLine(image, line(), "image").view.panel).toBe("moves");
    });
});

describe("分かれる前に見ていた局面へ戻る", () => {
    const kifuLine = line("x", "y", "z");
    const names: [string, string] = ["甲", "乙"];
    const kifu = openLine(reading(), kifuLine, "kifu", { ply: 2, names }).view;

    it("どの操作で分かれても、分かれる前に見ていた局面へ、手順ごと戻る", () => {
        const at3 = goTo(reading(), 3, shown).view;
        const branches = {
            次の手: choose(at3, "other", shown).view,
            手前の列の別の手: choose(at3, "other", shown, 1).view,
            先の手の別の手: choose(at3, "other", shown, 4).view,
            続きの手: choose(at3, "other", shown, 3, ["p", "q"]).view,
        };
        for (const branched of Object.values(branches)) {
            const { view, history } = goBack(branched);
            expect([view.line, view.ply, history]).toEqual([line("a", "b", "c"), 3, "push"]);
            expect([isAway(view), backTarget(view)]).toEqual([false, null]);
            expect(goBack(view).view).toBe(view);
        }
    });

    it("離れる前に見ていた局面まで自分で戻れば、開いた手順へ戻る道は要らない", () => {
        const { view } = choose(reading(), "other", shown, 2, ["next"]);
        const { moves } = view.line;
        const back = goTo(view, 2, moves).view;
        expect([isAway(back), backTarget(back)]).toEqual([true, null]);
        expect(goBack(back).view).toBe(back);
        expect(backTarget(goTo(back, 1, moves).view)).toBeNull();
        expect(backTarget(goTo(back, 3, moves).view)).toMatchObject({
            line: line("a", "b"),
            ply: 2,
        });
        // 手前の列で分かれたら、分かれた所まで戻っても、見ていた局面はまだ先にある。
        const early = choose(reading(), "other", shown, 0).view;
        expect(backTarget(goTo(early, 0, early.line.moves).view)).toMatchObject({
            line: line("a", "b"),
            ply: 2,
        });
        // 開く前の画面があれば、そこへ戻る。
        const similar = openSimilar(reading(), [found("sente")], 0).view;
        const returned = goTo(choose(similar, "p", []).view, 2, ["p"]).view;
        const walked = choose(returned, "q", ["p"]).view;
        expect(backTarget(walked)).toMatchObject({ line: { start: "found-sente" }, ply: 2 });
        expect(backTarget(goTo(walked, 2, ["q"]).view)).toMatchObject({ line: line("a", "b") });
    });

    it("棋譜から分かれたときは、分かれた所にいても、棋譜の残りの手へ戻れる", () => {
        const { view } = choose(goTo(kifu, 1, kifuLine.moves).view, "other", kifuLine.moves);
        const at = (ply: number) => goTo(view, ply, view.line.moves).view;
        expect([2, 1, 0].map((ply) => isAtFork(at(ply)))).toEqual([false, true, false]);
        for (const ply of [2, 1, 0]) {
            expect(backTarget(at(ply))).toMatchObject({ line: kifuLine, ply: 1, from: "kifu" });
        }
        expect(isAtFork(goBack(at(1)).view)).toBe(false);
        // 同じ手数でも、別の局面なら、分かれた所ではない。
        const other = openLine(kifu, line("p", "q"), "book", { ply: 2 }).view;
        expect([other.ply, other.opened.ply, isAtFork(other)]).toEqual([2, 2, false]);
    });

    it("棋譜へ戻ると、分かれた先の残りの手も出る", () => {
        const branched = choose(kifu, "other", kifuLine.moves, 1).view;
        expect([onKifu(kifu), onKifu(branched)]).toEqual([true, false]);
        expect([kifuMoveAt(branched, 1), kifuMoveAt(branched, 2)]).toEqual(["y", null]);
        const { view } = goBack(branched);
        expect([view.line, view.ply, view.from]).toEqual([kifuLine, 2, "kifu"]);
        // 棋譜の手を選び直して合流したときも、同じにする。
        const joined = choose(branched, "y", ["x", "other"], 1).view;
        expect([joined.line, joined.ply, onKifu(joined)]).toEqual([kifuLine, 2, true]);
    });

    it("局面を開いた後は、分かれていれば開いた局面へ、分かれていなければ開く前の画面へ戻る", () => {
        const branched = choose(kifu, "other", kifuLine.moves, 1).view;
        const pictured = openLine(branched, line("p", "q"), "image", { ply: 2 }).view;
        expect(isAway(pictured)).toBe(false);
        const away = choose(pictured, "r", ["p", "q"], 1).view;
        expect(goBack(away).view).toMatchObject({ line: line("p", "q"), ply: 2 });
        // 開く前の画面は、棋譜から分かれた先。そこからは、分かれる前に見ていた、棋譜の局面へ戻れる。
        const { view } = goBack(goBack(away).view);
        expect([view.line, view.ply, isAway(view)]).toEqual([line("x", "other"), 2, true]);
        expect(goBack(view).view).toMatchObject({ line: kifuLine, ply: 2 });
        // 何も開いていないときに渡した局面には、戻る先が無い。
        const first = openLine(reading(), line("p"), "image", { opens: true }).view;
        expect([isAway(first), first.before]).toEqual([false, null]);
    });

    it("定跡の中の別の手順へ移っても、開いていた手順へ戻れる", () => {
        const { view } = openLine(kifu, line("p", "q"), "book", { ply: 2 });
        const next = openLine(view, line("p", "r"), "book", { ply: 2 }).view;
        expect([isAway(next), next.opened.names]).toEqual([true, names]);
        expect(goBack(next).view).toMatchObject({ line: kifuLine, ply: 2, from: "kifu" });
    });

    it("続けて局面を開いても、たどって戻れる数は限る", () => {
        let view = reading();
        for (const start of ["1", "2", "3", "4", "5"]) {
            view = openLine(view, { ...line(), start }, "image").view;
        }
        expect(restoreView(structuredClone(view))).toEqual(view);
        const starts: string[] = [];
        while (view.before) {
            view = goBack(view).view;
            starts.push(view.line.start);
        }
        expect(starts).toEqual(["4", "3", "2"]);
    });

    it("2 局目を渡しても、1 局目には 1 局目の名前が付いている", () => {
        const second = openLine(kifu, line("p"), "kifu", { names: ["丙", "丁"] }).view;
        expect(second.opened.names).toEqual(["丙", "丁"]);
        expect(second.opened.given).not.toBe(kifu.opened.given);
        expect(kifu.opened.names).toEqual(names);
    });

    it("渡された局面が前の手順の上に載っていても、合流させず、印を残す", () => {
        const pictured = openLine(reading(), line("a"), "image", { ply: 1 }).view;
        expect([pictured.line, pictured.given]).toEqual([line("a"), expect.any(String)]);
        const ahead = choose(pictured, "b", shown).view;
        expect([ahead.line, ahead.given]).toEqual([line("a", "b"), pictured.given]);
        expect(goBack(ahead).view).toMatchObject({ line: line("a", "b"), given: null });
    });

    it("渡されたものには印を付け、開いた手順へ戻ると外す", () => {
        const { view } = openLine(reading(), { ...line(), start: "pictured" }, "image");
        expect(view.given).toMatch(/^[0-9a-f]{16}$/);
        expect(openSimilar(view, [found("sente")], 0).view.given).toBe(view.given);
        expect(goBack(view).view.given).toBeNull();
        const branched = choose(kifu, "other", kifuLine.moves, 1).view;
        expect(branched.given).toBe(kifu.given);
        expect(openLine(kifu, line(), "book", { opening: "yagura" }).view.given).toBeNull();
    });
});

describe("切り出した定跡を開く", () => {
    it("分かれた先から切り出したら、その手順を開いた手順にする", () => {
        const { view } = choose(reading(), "x", shown, 1);
        const cut = cutView({ ...view, panel: "cut" });
        expect([cut.line, cut.ply, cut.panel]).toEqual([view.line, view.ply, "moves"]);
        expect([isAway(cut), branchPly(cut)]).toEqual([false, null]);
    });

    it("渡された棋譜から分かれていれば棋譜へは戻さず、棋譜の上なら棋譜のまま開く", () => {
        const kifu = openLine(reading(), line("p", "q"), "kifu", { ply: 1 }).view;
        const away = cutView(choose(kifu, "x", ["p", "q"]).view);
        expect([isAway(away), onKifu(away), away.given]).toEqual([false, false, kifu.given]);
        expect(onKifu(cutView(kifu))).toBe(true);
    });

    it("似た局面から切り出したら、探した元の局面へは戻さない", () => {
        const similar = openSimilar(reading(), [found("sente")], 0).view;
        const cut = cutView(similar);
        expect([cut.before, isAway(cut), startsLoose(cut)]).toEqual([null, false, true]);
    });
});

describe("寄り道を始めた所へ戻る", () => {
    const leap = () => choose(reading(), "c", shown, 2, ["d", "e"]).view;
    const plies = (view: BookView) => (view.left ?? []).map(({ ply }) => ply);
    const place = ({ line: { moves }, ply }: BookView) => [moves.join(""), ply];
    /** 戻る物が無くなるまで戻ったときの、通った画面。 */
    const backs = (view: BookView): ReturnType<typeof place>[] => {
        const back = goBack(view).view;
        return back === view ? [] : [place(back), ...backs(back)];
    };

    it("続きを押して何手も進んだら、進む前の手数へ戻れる。1 手だけなら覚えない", () => {
        expect([leap().ply, plies(leap())]).toEqual([5, [2]]);
        expect(place(goBack(leap()).view)).toEqual(["abcde", 2]);
        expect(goBack(leap()).view.left).toBeUndefined();
        expect(choose(reading(), "c", shown).view.left).toBeUndefined();
        // 開いた手順から分かれる所で押したら、開いた手順へ戻る。
        const { view } = choose(reading(), "x", shown, 2, ["y", "z"]);
        expect([place(view), plies(view), backs(view)]).toEqual([["abxyz", 5], [], [["ab", 2]]]);
    });

    it("前後に動いても、進む前の手数まで戻るか、手前で分かれるまでは残す", () => {
        const { moves } = leap().line;
        expect(plies(goTo(leap(), 3, moves).view)).toEqual([2]);
        expect(plies(goTo(leap(), 2, moves).view)).toEqual([]);
        expect(plies(choose(leap(), "x", moves, 4).view)).toEqual([2]);
        expect(plies(choose(leap(), "x", moves, 1).view)).toEqual([]);
    });

    it("分かれた先で何手も進んだら、進む前の局面へ、次に開いた手順へ戻る", () => {
        const branched = choose(reading(), "x", shown).view;
        const { view } = choose(branched, "y", branched.line.moves, 3, ["z", "w"]);
        expect([place(view), returnsToDetour(view)]).toEqual([["abxyzw", 6], "ply"]);
        expect(backs(view)).toEqual([
            ["abxyzw", 3],
            ["ab", 2],
        ]);
        // 続けて押した分は、新しい順に戻る。
        const twice = choose(view, "v", view.line.moves, 6, ["u"]).view;
        expect(backs(twice).map(([, ply]) => ply)).toEqual([6, 3, 2]);
    });

    it("自分で選んだ手順より手前で別の手を試したら、手順ごと戻す", () => {
        const own = choose(choose(reading(), "x", shown).view, "y", ["a", "b", "x"], 3).view;
        const jumped = goTo(own, 1, own.line.moves).view;
        const tried = choose(jumped, "p", own.line.moves).view;
        expect([place(tried), returnsToDetour(tried)]).toEqual([["ap", 2], "ply"]);
        expect(backs(tried)).toEqual([["abxy", 1]]);
        // 手前の列の手を直に押したら、押す前に見ていた局面へ。次に、開いた手順へ戻る。
        const far = choose(own, "p", own.line.moves, 1).view;
        expect(backs(far)).toEqual([
            ["abxy", 4],
            ["ab", 2],
        ]);
        // 別の手をさらに試しても、残すのは初めに捨てた手順だけ。
        const again = choose(goTo(tried, 1, ["a", "p"]).view, "q", ["a", "p"]).view;
        expect(backs(again)[0]).toEqual(["abxy", 1]);
        const earlier = choose(again, "z", again.line.moves, 0).view;
        expect(backs(earlier)[0]).toEqual(["abxy", 1]);
        // 分かれた所まで自分で戻れば、替わるのは先の手だけ。
        expect(returnsToDetour(goTo(again, 1, again.line.moves).view)).toBe("line");
        // 捨てた手を選び直したら、先の手も出て、覚えておく物は無くなる。
        const joined = choose(again, "b", again.line.moves, 1, []).view;
        expect([place(joined), joined.left]).toEqual([["abxy", 2], undefined]);
    });

    it("分かれた所で替えた手や、その先の枝分かれは覚えず、棋譜へ 1 回で戻る", () => {
        const moves = ["x", "y", "z"];
        const kifu = openLine(reading(), line(...moves), "kifu", { ply: 1 }).view;
        const first = choose(kifu, "p", moves).view;
        const second = choose(first, "q", first.line.moves, 1).view;
        const deeper = choose(choose(second, "r", ["x", "q"]).view, "s", ["x", "q", "r"], 2).view;
        for (const view of [first, second, deeper]) {
            expect([plies(view), backs(view)]).toEqual([[], [["xyz", 1]]]);
        }
    });

    it("分かれた所より手前へ戻っていれば、進む前の手数へ、開いた手順のまま戻る", () => {
        const { moves } = leap().line;
        const away = choose(goTo(leap(), 4, moves).view, "x", moves).view;
        expect(place(goBack(away).view)).toEqual(["abcde", 4]);
        const { view } = goBack(goTo(away, 4, away.line.moves).view);
        expect([place(view), view.left]).toEqual([["abcde", 2], undefined]);
    });

    it("覚えておく数は限り、古いものから忘れる", () => {
        let view = choose(reading(), "x", shown).view;
        for (const move of ["1", "2", "3", "4"]) {
            view = choose(view, move, view.line.moves, view.ply, [`${move}+`]).view;
        }
        expect([view.ply, plies(view)]).toEqual([11, [5, 7, 9]]);
    });

    it("別の手順を開いたら忘れる", () => {
        const others = [
            openLine(leap(), line("p", "q"), "book"),
            openLine(leap(), line("p", "q"), "kifu"),
            openSimilar(leap(), [found("sente")], 0),
        ].map(({ view }) => view.left);
        expect([...others, cutView(leap()).left]).toEqual(
            others.concat(undefined).map(() => undefined),
        );
    });

    it("読み込み直しても残し、形の違うものなら、前の画面を使わない", () => {
        const saved = structuredClone(leap());
        expect(restoreView(saved)).toEqual(leap());
        const [at] = saved.left ?? [];
        for (const left of [null, 2, [2], [{ ...at, ply: 9 }], [{ ...at, from: "?" }]]) {
            expect(restoreView({ ...saved, left })).toBeNull();
        }
    });
});

it("前に通った手へ替え直すと、その先の手も戻す", () => {
    const { view } = choose(reading(), "b", shown, 1);
    const other = choose(view, "x", shown, 1).view;
    const back = choose(other, "b", other.line.moves, 1, [], ["c", "d"]).view;
    expect([back.ply, back.line.moves.join("")]).toEqual([2, "abcd"]);
});

describe("似た局面", () => {
    it("元の局面の手数に、手番に合わせた手数を付ける", () => {
        const cards = [found("sente"), found("gote")];
        const first = openSimilar(reading(2), cards, 0).view;
        expect(first.line).toEqual({ start: "found-sente", startPly: 2, moves: [] });
        const second = openSimilar(first, cards, 1).view;
        expect(second.line.startPly).toBe(3);
        // 札を見比べた後も、探した元の局面へ 1 回で戻る。
        const back = goBack(second).view;
        expect([back.line, back.ply, back.before]).toEqual([line("a", "b"), 2, null]);
    });

    it("似た局面から進めた手順で探し直すと、探した局面へ戻り、さらに前の元へも戻れる", () => {
        const first = openSimilar(reading(2), [found("sente")], 0).view;
        const searched = choose(first, "p", []).view;
        const second = openSimilar(searched, [found("gote")], 0).view;
        expect(restoreView(structuredClone(second))).toEqual(second);
        const back = goBack(second).view;
        expect([back.line, back.ply]).toEqual([searched.line, searched.ply]);
        const start = goBack(back).view;
        expect([start.line, start.ply, start.before]).toEqual([line("a", "b"), 2, null]);
    });

    it("検討の間に開いたら、検討を続けたまま、似た局面を行き来できる", () => {
        const analyzing = setPanel(reading(2), "analyze").view;
        const view = openSimilar(analyzing, [found("sente")], 0).view;
        expect(view.panel).toBe("analyze");
        const adding = setPanel(reading(2), "added").view;
        expect(openSimilar(adding, [found("sente")], 0).view.panel).toBe("moves");
    });

    it("探した元の棋譜の、途中の手へ戻れる", () => {
        const kifu = openLine(reading(), line("x", "y", "z"), "kifu", { ply: 2 }).view;
        const similar = openSimilar(kifu, [found("sente")], 0).view;
        const { view, history } = backTo(similar, 1);
        expect(view).toMatchObject({ line: line("x", "y", "z"), from: "kifu", ply: 1 });
        expect([view.before, onKifu(view), history]).toEqual([null, true, "push"]);
    });

    it("手番と手数の偶奇をそろえる", () => {
        expect([plyForTurn(0, "sente"), plyForTurn(0, "gote")]).toEqual([0, 1]);
        expect([plyForTurn(15, "gote"), plyForTurn(15, "sente")]).toEqual([15, 16]);
    });
});

describe("分かれた手", () => {
    it("開いた手順と違う手を選んだときだけ、初めて違う手の手数を返す", () => {
        expect(branchPly(reading())).toBeNull();
        expect(branchPly(goTo(reading(), 4, shown).view)).toBeNull();
        const branched = choose(reading(), "other", shown, 1).view;
        expect(branchPly(branched)).toBe(2);
        expect(branchPly(choose(branched, "more", ["a", "other"], 2).view)).toBe(2);
    });

    it("局面だけを渡された手順は、自分で選んでいない手を、分かれた手とは言わない", () => {
        const placed = openLine(reading(), line("x", "y"), "placed", { ply: 2 }).view;
        expect(branchPly(choose(placed, "z", ["x", "y"], 1).view)).toBeNull();
    });
});

describe("盤だけを渡された局面", () => {
    it("定跡の手順でも平手からの手順でもなければ、手数に意味が無い", () => {
        const { start } = sampleLine("yagura");
        const at = (from: BookView["from"], from0: string) =>
            startsLoose({ from, line: { ...line(), start: from0 } });
        expect([at("image", "other"), at("image", start)]).toEqual([true, false]);
        expect([at("book", "other"), at("kifu", "other")]).toEqual([false, false]);
    });
});

describe("盤の向き", () => {
    const mirrored = openLine(reading(), line("x"), "image", { flipped: true }).view;

    it("盤を回して見せた局面から戻ると、元の向きに戻す", () => {
        expect(mirrored.flipped).toBe(true);
        const other = openLine(mirrored, line("y"), "image", { flipped: false }).view;
        expect(goBack(mirrored).view.flipped).toBe(false);
        const back = goBack(other).view;
        expect([back.flipped, goBack(back).view.flipped]).toEqual([true, false]);
        expect(restoreView(structuredClone(mirrored))).toEqual(mirrored);
    });

    it("途中で自分で回したら、その向きのまま戻る", () => {
        const { view } = flip(flip(mirrored).view);
        expect(goBack(view).view.flipped).toBe(true);
    });
});

describe("欄と履歴", () => {
    it("欄を開くときだけ積み、検討の開始と停止では積まない", () => {
        const opened = setPanel(reading(), "added");
        expect(opened.history).toBe("push");
        expect(setPanel(opened.view, "moves").history).toBe("replace");
        expect(setPanel(reading(), "analyze").history).toBe("replace");
        expect(flip(reading())).toMatchObject({ view: { flipped: true }, history: "replace" });
    });

    it("読み込み直した後に残す欄", () => {
        expect(
            (["analyze", "added", "cut", "image", "place", undefined] as const).map(
                panelAfterReload,
            ),
        ).toEqual(["analyze", "added", "cut", "moves", "moves", "moves"]);
    });

    it("history.state から戻し、形の違うものは捨てる", () => {
        const view = openSimilar(reading(2), [found("sente")], 0).view;
        expect(restoreView(structuredClone(view))).toEqual(view);
        expect(restoreView(undefined)).toBeNull();
        expect(restoreView({ ...view, line: { start: "x" } })).toBeNull();
        expect(restoreView({ ...view, panel: "unknown" })).toBeNull();
        expect(restoreView({ ...view, ply: view.ply + 1 })).toBeNull();
        expect(restoreView({ ...view, opened: undefined })).toBeNull();
    });

    it("手数の大きすぎる手順は、履歴に残っていなかったことにする", () => {
        expect([0, 10_000, 10_001, 1.5, -1, 1e30].map(isStartPly)).toEqual([
            true,
            true,
            false,
            false,
            false,
            false,
        ]);
        const far = { ...line("a"), startPly: 1e30 };
        expect(restoreView(startView(far))).toBeNull();
    });
});

describe("入口から欄で始めた画面", () => {
    const isEntering = ({ startsInPanel }: BookView) => startsInPanel === true;
    const start = startView(line());
    const image = fromEntrance(setPanel(start, "image").view);

    const place = setPanel(image, "place").view;
    const opened = openLine(place, line("p"), "placed", {}).view;

    it("別の欄に替えても、並べて開いた局面から戻っても、入口から始めたままにする", () => {
        const back = setPanel(behindFound({ ...opened, before: null }, place), "place").view;
        expect([image, place, back].map(isEntering)).toEqual([true, true, true]);
    });

    it("候補手から開いた欄は、入口から始めた画面にしない", () => {
        expect(isEntering(setPanel(fromEntrance(start), "place").view)).toBe(false);
        expect(isEntering(fromEntrance(setPanel(reading(), "place").view))).toBe(false);
    });

    it("局面を開くか候補手へ移ったら、平手を選び直して欄を開いても、入口から始めた画面にしない", () => {
        const hirate = openLine(opened, line(), "book", { opening: null }).view;
        const moves = setPanel(place, "moves").view;
        expect([opened, hirate, moves].some(isEntering)).toBe(false);
        expect(isEntering(setPanel(hirate, "place").view)).toBe(false);
        expect(isEntering(setPanel(moves, "place").view)).toBe(false);
        expect(isEntering(backTo(opened).view)).toBe(false);
    });

    it("欄を開いたまま、後ろの盤で手を進めたら、もう入口から始めた画面にしない", () => {
        const next = choose(image, "a", shown).view;
        expect(next.panel).toBe("image");
        expect(isEntering(next)).toBe(false);
        expect(isEntering(goTo(next, 0, shown).view)).toBe(false);
    });

    it("初めの局面で手を戻そうとしても盤は動かないので、入口から始めたままにする", () => {
        expect(isEntering(goTo(image, -1, shown).view)).toBe(true);
        expect(isEntering(goTo(image, 1, shown).view)).toBe(false);
    });

    it("履歴に書いて読み戻しても残し、形の違う印は読まない", () => {
        expect(restoreView(structuredClone(image))).toEqual(image);
        expect(restoreView({ ...image, startsInPanel: "yes" })).toBeNull();
    });
});
