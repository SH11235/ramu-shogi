import { describe, expect, it } from "vitest";
import { createTestBook, HIRATE } from "../book-test-support";
import { sfenAfter, walkLine } from "../positions";
import type { ViewerPosition } from "../viewer/context";
import {
    buildTree,
    createFollow,
    NO_FOLDS,
    routeTo,
    showAll,
    type TreeFolds,
    toggleFold,
} from "./model";

const { book } = createTestBook({
    "": "2g2f:44 7g7f:40 5g5f:30 1g1f:20 9g9f:15 3g3f:0",
    "2g2f": "8c8d:44 3c3d:50",
    "7g7f": "3c3d:40 8c8d:45",
    "7g7f 3c3d": "2g2f:40",
    "7g7f 3c3d 2g2f": "8c8d:40",
    "5g5f": "5c5d:30",
});

const sfenOf = (moves: string[]) =>
    walkLine({ start: HIRATE, startPly: 0, moves })[moves.length].sfen;

/** 手順 `moves` を `ply` 手目まで進めた木。`read` は、読み終わった手順の外の局面。 */
async function tree(
    moves: string[],
    {
        ply = 0,
        read = [] as string[][],
        folds = NO_FOLDS as TreeFolds,
        limit = 3,
        keep = undefined as string | undefined,
        found = [] as string[],
    } = {},
) {
    const line: ViewerPosition[] = [];
    for (const at of walkLine({ start: HIRATE, startPly: 0, moves })) {
        const { known, moves: inBook } = await book.position(at.sfen);
        line.push({ ...at, known, moves: inBook, passed: true });
    }
    const reads = new Map(
        await Promise.all(
            read.map(async (path) => {
                const found = await book.position(sfenOf(path));
                return [found.sfen, found] as const;
            }),
        ),
    );
    const { nodes, current } = buildTree({
        line,
        ply,
        reads,
        folds,
        limit,
        keep: (at) => (at === 0 && keep) || null,
        found,
        follow: createFollow(),
    });
    const text = (id: number): string => {
        const { kind, usi, children, hidden, back } = nodes[id];
        const name = {
            more: `ほか${hidden}`,
            fold: "たたむ",
            note: `戻る${back}`,
            move: usi ?? "*",
        }[kind];
        return children.length > 0 ? `${name}(${children.map(text).join(" ")})` : name;
    };
    const find = (path: string) => nodes.findIndex(({ key }) => key === path);
    return { nodes, current, text: text(0), find };
}

describe("buildTree", () => {
    it("いまの局面の候補は上位だけを出し、残りの数を書く", async () => {
        const { text, current } = await tree([]);
        expect(current).toBe(0);
        expect(text).toBe("*(2g2f 7g7f 5g5f ほか3)");
    });

    it("残りが 1 手だけなら、畳まずに出す", async () => {
        expect((await tree([], { limit: 5 })).text).toBe("*(2g2f 7g7f 5g5f 1g1f 9g9f 3g3f)");
    });

    it("手順の手は、上位に無くても出す", async () => {
        expect((await tree(["3g3f"], { limit: 2 })).text).toBe("*(2g2f 7g7f 3g3f ほか3)");
        expect((await tree(["4g4f"])).text).toBe("*(2g2f 7g7f 5g5f 4g4f ほか3)");
    });

    it("棋譜で指した手は、別の手へ分かれた後も、上位に無くても同じ順で出す", async () => {
        expect((await tree(["4g4f"], { limit: 1, keep: "9g9f" })).text).toBe(
            "*(2g2f 9g9f 4g4f ほか4)",
        );
    });

    it("検討で見つけた手は、定跡の手でも、初めの手の下に見つけた順で続ける", async () => {
        const found = ["4g4f", "3g3f", "2g2f"];
        const { text, nodes, find } = await tree([], { limit: 2, found });
        expect(text).toBe("*(2g2f 7g7f 4g4f 3g3f ほか3)");
        expect(nodes[find("/3g3f/")].move?.value).toBe(0);
        expect(nodes[find("/4g4f/")].move).toBeNull();
        expect((await tree(["2g2f"], { found: ["4c4d"], ply: 1 })).text).toBe(
            "*(2g2f(8c8d 3c3d 4c4d) 7g7f 5g5f ほか3)",
        );
    });

    it("いまの手と並ぶ手は減らさず、それより前の所は 4 手までにする", async () => {
        expect((await tree(["2g2f"], { ply: 1, limit: 8 })).text).toBe(
            "*(2g2f(8c8d 3c3d) 7g7f 5g5f 1g1f 9g9f 3g3f)",
        );
        expect((await tree(["2g2f", "8c8d"], { ply: 2, limit: 8 })).text).toContain(
            "7g7f 5g5f 1g1f ほか2)",
        );
    });

    it("候補手の先は、読んだ分だけ 1 位の手で続ける", async () => {
        const { text, nodes, find } = await tree([], {
            read: [["7g7f"], ["7g7f", "3c3d"], ["5g5f"]],
        });
        expect(text).toBe("*(2g2f 7g7f(3c3d(2g2f)) 5g5f(5c5d) ほか3)");
        expect(nodes[find("/2g2f/")].unread).toBe(sfenOf(["2g2f"]));
        expect(nodes[find("/7g7f/")].unread).toBeNull();
        // 開けるのは、先が分かれる手だけ。
        expect(nodes[find("/7g7f/")].fan).toBe(false);
        expect(nodes[find("/5g5f/")].fan).toBeNull();
    });

    it("通り過ぎた手の先は、開くまで続けない", async () => {
        const read = [["7g7f"], ["7g7f", "3c3d"]];
        const { text, nodes, current, find } = await tree(["2g2f"], { ply: 1, read });
        expect(nodes[current].usi).toBe("2g2f");
        expect(text).toBe("*(2g2f(8c8d 3c3d) 7g7f 5g5f ほか3)");
        expect(nodes[find("/7g7f/")].fan).toBe(false);
        const folds = toggleFold(NO_FOLDS, "/7g7f/", false);
        expect((await tree(["2g2f"], { ply: 1, read, folds })).text).toBe(
            "*(2g2f(8c8d 3c3d) 7g7f(3c3d(2g2f) 8c8d) 5g5f ほか3)",
        );
    });

    it("1 つの先を開いても、並びのほかの手の続きは消えない", async () => {
        const folds = toggleFold(NO_FOLDS, "/7g7f/", false);
        const { text, nodes, find } = await tree([], { read: [["7g7f"], ["5g5f"]], folds });
        expect(text).toBe("*(2g2f 7g7f(3c3d 8c8d) 5g5f(5c5d) ほか3)");
        expect(nodes[find("/7g7f/")].fan).toBe(true);
    });

    it("「ほか」を押すと全部を出し、たたんで開き直すと上位だけに戻る", async () => {
        const all = showAll(NO_FOLDS, "/", true);
        expect((await tree([], { folds: all })).text).toBe(
            "*(2g2f 7g7f 5g5f 1g1f 9g9f 3g3f たたむ)",
        );
        const brief = showAll(all, "/", false);
        expect((await tree([], { folds: brief })).text).toBe("*(2g2f 7g7f 5g5f ほか3)");
        const closed = toggleFold(all, "/", true);
        expect((await tree([], { folds: closed })).text).toBe("*(2g2f)");
        const opened = toggleFold(closed, "/", false);
        expect((await tree([], { folds: opened })).text).toBe("*(2g2f 7g7f 5g5f ほか3)");
    });

    it("いまの手順の先と同じ局面になる枝も、ほかの枝と同じに続ける", async () => {
        const { text } = await tree(["2g2f", "3c3d", "7g7f"], {
            read: [["7g7f"], ["7g7f", "3c3d"], ["7g7f", "3c3d", "2g2f"]],
        });
        expect(text).toBe("*(2g2f(3c3d(7g7f(8c8d))) 7g7f(3c3d(2g2f(8c8d))) 5g5f ほか3)");
    });

    it("前の局面へ戻る手は、そこで止めて手数を書く", async () => {
        const around = createTestBook({
            "": "5i5h:0 7g7f:0",
            "5i5h": "5a5b:0",
            "5i5h 5a5b": "5h5i:0",
            "5i5h 5a5b 5h5i": "5b5a:0",
        });
        const start = walkLine({ start: HIRATE, startPly: 0, moves: ["7g7f"] });
        const line = await Promise.all(
            start.map(async (at) => ({
                ...at,
                ...(await around.book.position(at.sfen)),
                passed: true,
            })),
        );
        const reads = new Map();
        for (const path of [["5i5h"], ["5i5h", "5a5b"], ["5i5h", "5a5b", "5h5i"]]) {
            const found = await around.book.position(sfenOf(path));
            reads.set(found.sfen, found);
        }
        const { nodes } = buildTree({
            line,
            ply: 0,
            reads,
            folds: NO_FOLDS,
            limit: 3,
            follow: createFollow(),
        });
        const note = nodes.find(({ kind }) => kind === "note");
        expect(note?.back).toBe(0);
        expect(nodes[note?.parent ?? 0].usi).toBe("5b5a");
    });

    it("届いていない局面は、木で読んだ候補手で埋める", async () => {
        const line = walkLine({ start: HIRATE, startPly: 0, moves: ["7g7f"] }).map((at) => ({
            ...at,
            known: null,
            moves: [],
            passed: true,
        }));
        const found = await book.position(sfenOf(["7g7f"]));
        const { nodes } = buildTree({
            line,
            ply: 1,
            reads: new Map([[found.sfen, found]]),
            folds: NO_FOLDS,
            limit: 3,
            follow: createFollow(),
        });
        expect(nodes.map(({ usi }) => usi)).toEqual([null, "7g7f", "3c3d", "8c8d"]);
    });
});

it("手順の外の手へは、手順を離れる所からの手で行く", async () => {
    const { nodes, find } = await tree(["2g2f"], {
        read: [["7g7f"], ["7g7f", "3c3d"]],
    });
    expect(routeTo(nodes, find("/7g7f/3c3d/2g2f/"))).toEqual({
        ply: 0,
        moves: ["7g7f", "3c3d", "2g2f"],
    });
});

it("1 手指した局面は、盤から作った局面と同じ", () => {
    const [{ position, sfen }] = walkLine({ start: HIRATE, startPly: 0, moves: [] });
    const follow = createFollow();
    const after = follow({ position, sfen }, "7g7f");
    expect(after.sfen).toBe(sfenAfter(position, "7g7f"));
    expect(follow({ position, sfen }, "7g7f")).toBe(after);
});
