import type { BookLine, SimilarPosition } from "@shogi/book-client";
import { describe, expect, it } from "vitest";
import { sampleLine } from "./sample";
import {
    type BookView,
    backToOpened,
    backToOrigin,
    branchPly,
    choose,
    cutView,
    flip,
    goTo,
    isAtSimilar,
    isAway,
    isStartPly,
    kifuMoveAt,
    onKifu,
    openLine,
    openSimilar,
    panelAfterReload,
    plyForTurn,
    restoreView,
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
        // 全部が手順の上にあれば、分岐しない。
        const along = choose(reading(1), "b", shown, 1, ["c"]);
        expect([along.view.ply, along.history]).toEqual([3, "replace"]);
    });

    it("検討の欄は開いたまま、画像の確認は閉じる", () => {
        const analyzing = { ...reading(), panel: "analyze" as const };
        expect(choose(analyzing, "other", shown).view.panel).toBe("analyze");
        const image = { ...reading(), panel: "image" as const };
        expect(openLine(image, line(), "image").view.panel).toBe("moves");
    });
});

describe("分かれた所へ戻る", () => {
    const kifuLine = line("x", "y", "z");
    const names: [string, string] = ["甲", "乙"];
    const kifu = openLine(reading(), kifuLine, "kifu", { ply: 2, names }).view;

    it("何度分かれても、開いた手順の、初めに分かれた手数へ戻る", () => {
        const branched = choose(reading(), "other", shown, 3).view;
        const again = choose(branched, "more", ["a", "b", "c", "other", "next"], 1).view;
        const { view, history } = backToOpened(again);
        expect([view.line, view.ply, history]).toEqual([line("a", "b"), 3, "push"]);
        expect(isAway(view)).toBe(false);
        expect(backToOpened(view).view).toBe(view);
    });

    it("棋譜へ戻ると、分かれた先の残りの手も出る", () => {
        const branched = choose(kifu, "other", kifuLine.moves, 1).view;
        expect([onKifu(kifu), onKifu(branched)]).toEqual([true, false]);
        expect([kifuMoveAt(branched, 1), kifuMoveAt(branched, 2)]).toEqual(["y", null]);
        const { view } = backToOpened(branched);
        expect([view.line, view.ply, view.from]).toEqual([kifuLine, 1, "kifu"]);
        // 棋譜の手を選び直して合流したときも、同じにする。
        const joined = choose(branched, "y", ["x", "other"], 1).view;
        expect([joined.line, joined.ply, onKifu(joined)]).toEqual([kifuLine, 2, true]);
    });

    it("画像や似た局面を開いても、開いた手順は変わらない", () => {
        const pictured = openLine(kifu, { ...line(), start: "pictured" }, "image").view;
        expect([isAway(pictured), pictured.opened.names]).toEqual([true, names]);
        expect(backToOpened(pictured).view).toMatchObject({ line: kifuLine, ply: 2 });
        // 何も開いていないときに渡した局面は、それが開いた手順になる。
        const first = openLine(reading(), line("p"), "image", { opens: true }).view;
        expect([isAway(first), isAway(choose(first, "q", ["p"], 0).view)]).toEqual([false, true]);
    });

    it("2 局目を渡しても、1 局目には 1 局目の名前が付いている", () => {
        const second = openLine(kifu, line("p"), "kifu", { names: ["丙", "丁"] }).view;
        expect(second.opened.names).toEqual(["丙", "丁"]);
        expect(second.opened.given).not.toBe(kifu.opened.given);
        expect(kifu.opened.names).toEqual(names);
    });

    it("渡された局面が開いた手順の上に載っていても、合流させず、印を残す", () => {
        const pictured = openLine(reading(), line("a"), "book", { ply: 1, given: true }).view;
        expect([isAway(pictured), pictured.given]).toEqual([true, expect.any(String)]);
        const ahead = choose(pictured, "b", shown).view;
        expect([isAway(ahead), ahead.given]).toEqual([true, pictured.given]);
        expect(backToOpened(ahead).view).toMatchObject({ line: line("a", "b"), given: null });
    });

    it("渡されたものには印を付け、開いた手順へ戻ると外す", () => {
        const { view } = openLine(reading(), { ...line(), start: "pictured" }, "image");
        expect(view.given).toMatch(/^[0-9a-f]{16}$/);
        expect(openSimilar(view, [found("sente")], 0).view.given).toBe(view.given);
        expect(backToOpened(view).view.given).toBeNull();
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
        expect([cut.similar, isAway(cut), startsLoose(cut)]).toEqual([null, false, true]);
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
        const back = backToOrigin(second, 2).view;
        expect([back.line, back.ply, back.similar]).toEqual([line("a", "b"), 2, null]);
    });

    it("似た局面から進めた手順で探し直すと、探した局面へ戻り、さらに前の元へも戻れる", () => {
        const first = openSimilar(reading(2), [found("sente")], 0).view;
        const searched = choose(first, "p", []).view;
        const second = openSimilar(searched, [found("gote")], 0).view;
        expect(restoreView(structuredClone(second))).toEqual(second);
        const back = backToOrigin(second, searched.ply).view;
        expect([back.line, back.ply]).toEqual([searched.line, searched.ply]);
        const start = backToOrigin(back, 2).view;
        expect([start.line, start.ply, start.similar]).toEqual([line("a", "b"), 2, null]);
    });

    it("検討の間に開いたら、検討を続けたまま、似た局面を行き来できる", () => {
        const analyzing = setPanel(reading(2), "analyze").view;
        const view = openSimilar(analyzing, [found("sente")], 0).view;
        expect(view.panel).toBe("analyze");
        expect(isAtSimilar(view)).toBe(true);
        const adding = setPanel(reading(2), "added").view;
        expect(openSimilar(adding, [found("sente")], 0).view.panel).toBe("moves");
    });

    it("探した元の棋譜の、途中の手へ戻れる", () => {
        const kifu = openLine(reading(), line("x", "y", "z"), "kifu", { ply: 2 }).view;
        const similar = openSimilar(kifu, [found("sente")], 0).view;
        const { view, history } = backToOrigin(similar, 1);
        expect(view).toMatchObject({ line: line("x", "y", "z"), from: "kifu", ply: 1 });
        expect([view.similar, onKifu(view), history]).toEqual([null, true, "push"]);
    });

    it("札を開いた所から手を進めると、探した局面との違いを出さない", () => {
        const similar = openSimilar(reading(2), [found("sente")], 0).view;
        expect(isAtSimilar(similar)).toBe(true);
        expect(isAtSimilar(choose(similar, "p", ["p"]).view)).toBe(false);
        expect(isAtSimilar({ ...similar, panel: "analyze" })).toBe(true);
        expect(isAtSimilar({ ...similar, panel: "added" })).toBe(false);
        expect(isAtSimilar(reading())).toBe(false);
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
        expect([isAway(placed), branchPly(placed)]).toEqual([true, null]);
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
        for (const away of [mirrored, other, choose(mirrored, "next", ["x"]).view]) {
            const { view } = backToOpened(away);
            expect([view.flipped, isAway(view)]).toEqual([false, false]);
        }
        expect(restoreView(structuredClone(mirrored))).toEqual(mirrored);
    });

    it("途中で自分で回したら、その向きのまま戻る", () => {
        const { view } = flip(flip(mirrored).view);
        expect(backToOpened(view).view.flipped).toBe(true);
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
