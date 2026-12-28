import { describe, expect, it } from "vitest";
import { createTestBook, HIRATE } from "./book-test-support";
import { isShared, linkedView, searchFor, seenPlace, seenView, sharedSearch } from "./link";
import { walkLine } from "./positions";
import { sampleLine } from "./sample";
import { BOOK_PANELS, type BookPanel, type BookSearch } from "./search";
import {
    type BookView,
    choose,
    goBack,
    goTo,
    isAway,
    openLine,
    openSimilar,
    setPanel,
    startView,
} from "./view";
import type { BookViewer } from "./viewer/context";

const { moves: yagura } = sampleLine("yagura");
/** 矢倉の手順の先に、1 位の手が 2 手続く。 */
const { book } = createTestBook({
    "": "2g2f:44",
    [yagura.join(" ")]: "3i4h:20",
    [[...yagura, "3i4h"].join(" ")]: "1c1d:10",
});
const shown = [...yagura, "3i4h", "1c1d"];
const opened = startView(sampleLine("yagura"), Infinity, { opening: "yagura" });

const open = (search: BookSearch) =>
    linkedView(book, search, new AbortController().signal).then(({ view }) => view);
/** URL を書いて、別のタブで開く。 */
const reopen = (view: BookView) => open(searchFor(view, "sample"));
const seen = ({ line, ply, opened: { line: from, ply: at } }: BookView) => ({
    line,
    ply,
    from,
    at,
});

describe("見本の局面のリンク", () => {
    it("戦型の手順のままなら、戦型と手数だけを書く", async () => {
        const view = goTo(opened, 7, shown).view;
        expect(searchFor(view, "sample")).toEqual({ book: "sample", opening: "yagura", ply: 7 });
        expect(seen(await reopen(view))).toEqual(seen(view));
    });

    it("延ばした先まで進んだ所を、別のタブでも同じに開く", async () => {
        const view = goTo(opened, yagura.length + 2, shown).view;
        expect(searchFor(view, "sample").moves).toBe(shown.join("."));
        expect(seen(await reopen(view))).toEqual(seen(view));
        expect(isAway(await reopen(view))).toBe(false);
    });

    it("分かれた手順を開いても、分かれた所へ戻れる", async () => {
        const view = choose(opened, "9c9d", shown, yagura.length + 1).view;
        const again = await reopen(view);
        expect([again.line, again.ply, isAway(again)]).toEqual([view.line, view.ply, true]);
        const back = goBack(again).view;
        expect([back.ply, back.opened.opening]).toEqual([yagura.length + 1, "yagura"]);
    });

    it("似た局面から進めた所も開く", async () => {
        const sfen = HIRATE.replace("PPPPPPPPP", "1PPPPPPPP");
        const card = { sfen, turn: "sente" as const, differences: [], changes: 1, places: 1 };
        const similar = openSimilar(opened, [{ ...card, squares: [], best: null }], 0).view;
        const view = choose(similar, "7g7f", []).view;
        const again = await reopen(view);
        expect([again.line, again.ply, again.from]).toEqual([view.line, view.ply, "similar"]);
        // 探した元の画面は、別のタブには無い。
        expect([isAway(again), again.before]).toEqual([false, null]);
    });

    it("手数だけなら、平手から 1 位の手で続けた先を開く", async () => {
        expect(await open({ book: "sample", ply: 1 })).toMatchObject({ ply: 1 });
        // 続きが無ければ、手順の終わりを開く。
        expect(await open({ book: "sample", ply: 40 })).toMatchObject({ ply: 1 });
    });

    it.each([
        [{ moves: "2g2f.8c8d.xx.2f2e", ply: 4 }, ["2g2f", "8c8d"], 2, 2],
        [{ moves: "2g2f.2g2f" }, ["2g2f"], 1, 1],
        [{ moves: "...", ply: 3 }, [], 0, 0],
        [{ start: "9/9 b - 3", moves: "7g7f", opening: "yagura" }, yagura, yagura.length, 10],
        [{ moves: "2g2f.8c8d", ply: 99 }, ["2g2f", "8c8d"], 2, null],
        [{ opening: "unknown", ply: 0 }, ["2g2f"].slice(1), 0, null],
    ])("壊れた所の手前までを開く (%o)", async (search, moves, ply, readUntil) => {
        const { signal } = new AbortController();
        const linked = await linkedView(book, { book: "sample", ...search }, signal);
        expect([linked.view.line.moves, linked.view.ply]).toEqual([moves, ply]);
        expect(linked.readUntil).toBe(readUntil);
    });
});

it("写す途中で成る手の + が空白に変わったリンクも、最後まで読む", async () => {
    const { moves } = sampleLine("kakugawari");
    const search = { book: "sample", moves: moves.join(".").replace("+", " ") };
    const linked = await linkedView(book, search, new AbortController().signal);
    expect([linked.view.line.moves, linked.readUntil]).toEqual([moves, null]);
});

describe("URL に局面を書かないもの", () => {
    it("手元の定跡は、定跡の印と欄だけ", () => {
        const view = setPanel(goTo(opened, 3, shown).view, "cut").view;
        expect(searchFor(view, "0f3c")).toEqual({ book: "0f3c", view: "cut" });
        expect(searchFor(setPanel(opened, "analyze").view, "0f3c")).toEqual({ book: "0f3c" });
    });

    it("渡された棋譜と、そこから分かれた手順は、見本で開いても印だけ", () => {
        const kifu = openLine(opened, sampleLine("gangi"), "kifu", { ply: 3 }).view;
        const search = { book: "sample", given: kifu.given };
        expect(searchFor(kifu, "sample")).toEqual(search);
        expect(searchFor(choose(kifu, "1g1f", [], 2).view, "sample")).toEqual(search);
    });
});

describe("共有するリンク", () => {
    /** 矢倉の手順の先の 3i4h だけが、足した手。 */
    const at = (view: BookView) => {
        const points = walkLine({ ...view.line, moves: shown });
        const line = points.map((point, i) => ({
            ...point,
            known: true,
            passed: i <= view.line.moves.length,
            moves: shown.slice(i, i + 1).map((usi) => {
                const origin = usi === "3i4h" ? ("added" as const) : ("book" as const);
                return { usi, value: 0, loss: 0, depth: 0, origin };
            }),
        }));
        return on(view, line);
    };
    const on = (view: BookView, line: BookViewer["line"], id = "sample") => ({
        book: { ...book, id },
        view,
        line,
        current: line[view.ply] ?? line[line.length - 1],
    });
    /** 渡された局面から始まる手順。`known` は、その局面が定跡にあるか。 */
    const given = (moves: string[], known: boolean) => {
        const { view } = openLine(opened, { ...sampleLine("yagura"), moves }, "kifu", {
            ply: moves.length,
        });
        const line = walkLine(view.line).map((point) => ({
            ...point,
            known,
            passed: true,
            moves: known
                ? [{ usi: "9i9h", value: 0, loss: 0, depth: 0, origin: "book" as const }]
                : [],
        }));
        return on(view, line);
    };
    const passed = goTo(opened, yagura.length + 2, shown).view;

    it("足した手の先は、受け取った側の定跡に無いので共有しない", () => {
        for (const ply of [yagura.length + 1, yagura.length + 2]) {
            expect(isShared(at(goTo(passed, ply, shown).view))).toBe(false);
        }
    });

    it("足した手の手前へ戻れば作り、手順は足した手の手前まで書く", async () => {
        const viewer = at(goTo(passed, yagura.length, shown).view);
        expect(isShared(viewer)).toBe(true);
        const search = await sharedSearch(viewer);
        expect(search).toEqual({ book: "sample", opening: "yagura", ply: yagura.length });
        expect((await open(search)).ply).toBe(yagura.length);
    });

    it("盤にほかの局面を出している間は共有せず、ほかの欄なら、欄を書かずに作る", async () => {
        const { view } = goTo(opened, 7, shown);
        const from = (panel: BookPanel) => at({ ...view, panel });
        expect(BOOK_PANELS.filter((panel) => !isShared(from(panel)))).toEqual(["image", "place"]);
        const search = await sharedSearch(from("cut"));
        expect(search).toEqual({ book: "sample", opening: "yagura", ply: 7 });
    });

    it("手元の定跡と、定跡に無い渡された局面は共有しない", () => {
        const { view, line } = at(opened);
        expect(isShared(on(view, line, "0f3c"))).toBe(false);
        expect(isShared(given(["9g9f"], false))).toBe(false);
    });

    it("渡された棋譜からは、棋譜でなく、定跡の中のその局面を書く", async () => {
        const kifu = given([...yagura, "3i4h"], true);
        expect(isShared(kifu)).toBe(true);
        const search = await sharedSearch(kifu);
        expect(search).not.toHaveProperty("given");
        const { line, ply } = await open(search);
        expect(walkLine(line)[ply - line.startPly].sfen).toBe(kifu.current.sfen);
    });
});

describe("前に見ていた所", () => {
    it("棋譜は、分かれた先と対局者の名前まで戻す", () => {
        const names: [string, string] = ["甲", "乙"];
        const kifu = openLine(opened, sampleLine("gangi"), "kifu", { ply: 3, names }).view;
        const view = choose(setPanel(kifu, "added").view, "1g1f", yagura, 2).view;
        const place = structuredClone(seenPlace(view));
        expect(place.id).toBe(kifu.given);
        expect(seenView(place, "sample")).toEqual({ ...view, panel: "moves" });
    });

    it("見本の戦型は、戦型ごとに 1 つ残す", () => {
        const branched = choose(opened, "1g1f", yagura, 2).view;
        expect(seenPlace(branched).id).toBe("yagura");
        expect(seenPlace(startView(sampleLine("yagura")))).not.toHaveProperty("id");
    });

    it("手順だけが残っていれば、手順から戦型を当て、読めない形は捨てる", () => {
        const { line } = goTo(opened, yagura.length + 1, shown).view;
        expect(seenView({ line, ply: 5 }, "sample")).toMatchObject({
            ply: 5,
            opened: { opening: "yagura" },
        });
        expect(seenView({ line, ply: 5 }, "mine")?.opened.opening).toBeNull();
        expect(seenView({ line: { ...line, startPly: 1e30 }, ply: 1 }, "sample")).toBeNull();
    });
});
