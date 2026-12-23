// @vitest-environment node
/// <reference types="node" />

import { deflateRawSync } from "node:zlib";
import { STUDY_HIRATE_SFEN, STUDY_LIMITS } from "@shogi/app-core";
import { describe, expect, it, vi } from "vitest";
import { prepareStudyHashImport, summarizeStudyHashImport } from "./studyHashImport";

const KIF = [
    "表題：途中局面の研究",
    "後手の持駒：銀",
    "  ９ ８ ７ ６ ５ ４ ３ ２ １",
    "+---------------------------+",
    "| ・ ・ ・ ・v玉 ・ ・ ・ ・|一",
    "| ・ ・ ・ ・ ・ ・ ・ ・ ・|二",
    "| ・ ・ ・ ・ ・ ・v歩 ・ ・|三",
    "| ・ ・ ・ ・ ・ ・ ・ ・ ・|四",
    "| ・ ・ ・ ・ ・ ・ ・ ・ ・|五",
    "| ・ ・ ・ ・ ・ ・ ・ ・ ・|六",
    "| ・ ・ 歩 ・ ・ ・ ・ ・ ・|七",
    "| ・ ・ ・ ・ ・ ・ ・ ・ ・|八",
    "| ・ ・ ・ ・ 玉 ・ ・ ・ ・|九",
    "+---------------------------+",
    "先手の持駒：金",
    "後手番",
    "手数＝41",
    "手数----指手---------消費時間--",
    "42 ３四歩(33)",
    "**評価値=-50",
    "43 ７六歩(77)",
    "44 ５二玉(51)",
    "45 ５八玉(59)",
    "",
    "変化：42手",
    "42 ４二玉(51)",
    "*評価値=0",
].join("\n");

const hashFor = (text: string, name = "") =>
    `#v=1&name=${encodeURIComponent(name)}&kif=${deflateRawSync(text).toString("base64url")}`;
const replay = () => vi.fn(async (_sfen: string, moves: string[]) => ({ applied: moves }));

describe("prepareStudyHashImport", () => {
    it("途中局面からの本譜と変化を読み、評価値をそれぞれのノードに保存する", async () => {
        const replayMovesStrict = replay();
        const doc = await prepareStudyHashImport(hashFor(KIF, "定跡 & 変化"), {
            replayMovesStrict,
        });
        expect(doc.title).toBe("定跡 & 変化");
        expect(doc.startSfen).toBe("4k4/9/6p2/9/9/9/2P6/9/4K4 w Gs 42");
        const { nodes, rootId } = doc.tree;
        const [first, variation] = nodes[rootId].children;
        expect(nodes[first]).toMatchObject({
            usiMove: "3c3d",
            source: { score: { kind: "cp", value: -50 } },
        });
        expect(nodes[variation]).toMatchObject({
            usiMove: "5a4b",
            source: { score: { kind: "cp", value: 0 } },
        });
        expect(replayMovesStrict.mock.calls).toEqual([
            [doc.startSfen, ["3c3d", "7g7f", "5a5b", "5i5h"], undefined],
            [doc.startSfen, ["5a4b"], undefined],
        ]);
        expect(summarizeStudyHashImport(doc, "japanese")).toMatchObject({
            position: { turn: "gote", ply: 42, hands: { sente: { G: 1 }, gote: { S: 1 } } },
            // 最初の手で変化が分かれるので、盤には開始局面を出す
            shown: { moveCount: 0, move: null, lastMove: undefined, score: null },
            branchCount: 2,
            branchMoves: ["☖3四歩", "☖4二玉"],
            positionCount: 6,
            moveCount: 4,
            scoreCount: 2,
        });
    });

    it("盤に出す局面は、本譜を変化が分かれる手前まで進めた局面にする", async () => {
        const deps = { replayMovesStrict: replay() };
        const line =
            "1 ７六歩(77)\n2 ３四歩(33)\n**評価値=+31\n3 ２二角成(88)\n4 同　銀(31)\n5 ４五角打";
        const single = summarizeStudyHashImport(
            await prepareStudyHashImport(hashFor(line), deps),
            "japanese",
        );
        expect(single).toMatchObject({
            shown: {
                position: { turn: "gote", hands: { sente: {}, gote: { B: 1 } } },
                moveCount: 5,
                move: "☗4五角",
                lastMove: { from: null, to: "4e" },
                score: null,
            },
            branchCount: 0,
            moveCount: 5,
        });
        const branched = summarizeStudyHashImport(
            await prepareStudyHashImport(hashFor(`${line}\n\n変化：3手\n3 ２六歩(27)`), deps),
            "japanese",
        );
        expect(branched).toMatchObject({
            shown: {
                position: { turn: "sente" },
                moveCount: 2,
                move: "☖3四歩",
                lastMove: { from: "3c", to: "3d" },
                score: { kind: "cp", value: 31 },
            },
            branchCount: 2,
            branchMoves: ["☗2二角成", "☗2六歩"],
            moveCount: 5,
        });
    });

    it("手を、選ばれている表記で書く", async () => {
        const doc = await prepareStudyHashImport(
            hashFor(
                "1 ７六歩(77)\n2 ３四歩(33)\n3 ２二角成(88)\n4 同　銀(31)\n\n変化：4手\n4 ４二玉(51)",
            ),
            { replayMovesStrict: replay() },
        );
        expect(summarizeStudyHashImport(doc, "japanese")).toMatchObject({
            shown: { move: "☗2二角成" },
            branchMoves: ["☖同　銀", "☖4二玉"],
        });
        expect(summarizeStudyHashImport(doc, "western")).toMatchObject({
            shown: { move: "☗ Bx22+" },
            branchMoves: ["☖ Sx22", "☖ K-42"],
        });
    });

    it("本譜にパスがあっても、その先まで盤を進める", async () => {
        const doc = await prepareStudyHashImport(hashFor("1 ７六歩(77)\n2 パス\n3 ２六歩(27)"), {
            replayMovesStrict: replay(),
        });
        expect(doc.tree.nodes[doc.tree.nodes[doc.tree.rootId].children[0]].children).toHaveLength(
            1,
        );
        expect(summarizeStudyHashImport(doc, "japanese")).toMatchObject({
            shown: { moveCount: 3, move: "☗2六歩", lastMove: { from: "2g", to: "2f" } },
            moveCount: 3,
        });
    });

    it("名前がなければ表題、表題もなければ取り込みの既定名を使う", async () => {
        const deps = { replayMovesStrict: replay() };
        await expect(prepareStudyHashImport(hashFor(KIF), deps)).resolves.toMatchObject({
            title: "途中局面の研究",
        });
        await expect(
            prepareStudyHashImport(hashFor("先手：先手名\n後手：後手名\n1 ７六歩(77)"), deps),
        ).resolves.toMatchObject({ title: expect.stringMatching(/^取り込んだ棋譜（/) });
    });

    it("長い名前は文字の途中で切らず、上限までを初期値にする", async () => {
        const name = "🐩".repeat(STUDY_LIMITS.titleLength);
        await expect(
            prepareStudyHashImport(hashFor(KIF, `${name} A`), { replayMovesStrict: replay() }),
        ).resolves.toMatchObject({ title: name });
    });

    it.each([
        ["BOD と最初の手", KIF.replace("手数＝41", "手数＝40")],
        ["本譜の欠番", KIF.replace("43 ７六歩(77)", "44 ７六歩(77)")],
        ["変化の見出しと最初の手", KIF.replace("42 ４二玉(51)", "43 ４二玉(51)")],
        ["変化の欠番", `${KIF}\n44 ７六歩(77)`],
    ])("%s の手番号が矛盾する KIF を再生前に拒む", async (_case, text) => {
        const replayMovesStrict = replay();
        await expect(prepareStudyHashImport(hashFor(text), { replayMovesStrict })).rejects.toThrow(
            "KIF を読み取れませんでした",
        );
        expect(replayMovesStrict).not.toHaveBeenCalled();
    });

    it("最初の指し手より後に開始局面がある KIF を再生前に拒む", async () => {
        const startSfen = STUDY_HIRATE_SFEN.replace(/1$/, "23");
        const text = `1 ７六歩(77)\n開始局面：sfen ${startSfen}\n2 ３四歩(33)`;
        const replayMovesStrict = replay();
        await expect(prepareStudyHashImport(hashFor(text), { replayMovesStrict })).rejects.toThrow(
            "KIF を読み取れませんでした",
        );
        expect(replayMovesStrict).not.toHaveBeenCalled();
    });

    it("読めない着手を含む KIF を拒む", async () => {
        await expect(
            prepareStudyHashImport(hashFor("1 ７六歩(77)\n2 ３四歩"), {
                replayMovesStrict: replay(),
            }),
        ).rejects.toThrow("KIF を読み取れませんでした");
    });

    it("研究ノートのコメントのバイト数上限を適用する", async () => {
        const text = `1 ７六歩(77)\n*${"x".repeat(STUDY_LIMITS.commentBytes + 1)}`;
        await expect(
            prepareStudyHashImport(hashFor(text), { replayMovesStrict: replay() }),
        ).rejects.toThrow("コメントの長すぎる手");
    });

    it("手数の上限を超えた本譜を再生前に拒む", async () => {
        const replayMovesStrict = replay();
        const cycle = ["７八金(69)", "３二金(41)", "６九金(78)", "４一金(32)"];
        const moves = Array.from(
            { length: STUDY_LIMITS.lineLength + 1 },
            (_, index) => `${index + 1} ${cycle[index % cycle.length]}`,
        );
        const text = [...moves, "**読み筋=△３二金(41)"].join("\n");
        await expect(prepareStudyHashImport(hashFor(text), { replayMovesStrict })).rejects.toThrow(
            "1,024 手まで",
        );
        expect(replayMovesStrict).not.toHaveBeenCalled();
    });

    it("根を含む 2,000 局面は受理し、変化で再掲された手順は二重に数えない", async () => {
        const line = (length: number, cycle: string[]) =>
            Array.from({ length }, (_, index) => `${index + 1} ${cycle[index % cycle.length]}`);
        const main = line(1_024, ["７八金(69)", "３二金(41)", "６九金(78)", "４一金(32)"]);
        const variation = line(976, ["３八金(49)", "３二金(41)", "４九金(38)", "４一金(32)"]);
        const prefix = [...main, "変化：1手", ...main, "変化：1手"];
        const replayMovesStrict = replay();
        const doc = await prepareStudyHashImport(
            hashFor([...prefix, ...variation.slice(0, -1)].join("\n")),
            { replayMovesStrict },
        );
        expect(Object.keys(doc.tree.nodes)).toHaveLength(2_000);
        expect(replayMovesStrict).toHaveBeenCalledTimes(2);

        replayMovesStrict.mockClear();
        await expect(
            prepareStudyHashImport(hashFor([...prefix, ...variation].join("\n")), {
                replayMovesStrict,
            }),
        ).rejects.toThrow("2,000 局面まで");
        expect(replayMovesStrict).not.toHaveBeenCalled();
    });
});
