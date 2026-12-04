// @vitest-environment node
/// <reference types="node" />

import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { decodeStudyHash, MAX_STUDY_KIF_BYTES } from "./studyHash";

describe("decodeStudyHash", () => {
    it("パディングのない base64url と UTF-8 の棋譜を読み込む", async () => {
        const name = "定跡 & + # %";
        const kif = "表題：途中局面\n42 ３四歩(33)\n**評価値=-50";
        const encoded = deflateRawSync(kif).toString("base64url");
        expect(encoded).toMatch(/[-_]/);
        expect(encoded).not.toContain("=");
        await expect(
            decodeStudyHash(`#v=1&name=${encodeURIComponent(name)}&kif=${encoded}`),
        ).resolves.toEqual({ name, kif });
    });

    it.each([
        ["版が違う", "#v=2&kif=AwA", /形式に対応していません/],
        ["棋譜がない", "#v=1&name=kifu", /棋譜がありません/],
        ["パディング付き", "#v=1&kif=AwA=", /壊れています/],
        ["標準の base64 記号", "#v=1&kif=ab%2Fc", /壊れています/],
        ["不正な base64url の長さ", "#v=1&kif=A", /壊れています/],
        ["不正な deflate", "#v=1&kif=AAAA", /読み取れませんでした/],
        [
            "不正な UTF-8",
            `#v=1&kif=${deflateRawSync(Uint8Array.of(0xc3, 0x28)).toString("base64url")}`,
            /読み取れませんでした/,
        ],
    ])("%s 入力を拒む", async (_label, hash, message) => {
        await expect(decodeStudyHash(hash)).rejects.toThrow(message);
    });

    it("展開後の UTF-8 バイト数が上限をちょうど 1 バイト超えると拒む", async () => {
        const kif = `${"棋".repeat(Math.floor(MAX_STUDY_KIF_BYTES / 3))}a`;
        const hash = (text: string) => `#v=1&kif=${deflateRawSync(text).toString("base64url")}`;
        await expect(decodeStudyHash(hash(kif))).resolves.toEqual({ name: null, kif });
        await expect(decodeStudyHash(hash(`${kif}a`))).rejects.toThrow("4 MB");
    });
});
