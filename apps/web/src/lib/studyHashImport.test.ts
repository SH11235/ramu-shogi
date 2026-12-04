// @vitest-environment node
/// <reference types="node" />

import { deflateRawSync } from "node:zlib";
import { STUDY_LIMITS } from "@shogi/app-core";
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
        expect(summarizeStudyHashImport(doc)).toMatchObject({
            position: { turn: "gote", ply: 42, hands: { sente: { G: 1 }, gote: { S: 1 } } },
            positionCount: 6,
            moveCount: 4,
            moves: ["☖3四歩", "☗7六歩", "☖5二玉"],
            scoreCount: 2,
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
});
