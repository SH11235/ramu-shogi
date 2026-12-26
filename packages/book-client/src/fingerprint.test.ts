import { describe, expect, it } from "vitest";
import { fingerprintOf, revisionOf } from "./fingerprint";

const MB = 1 << 20;

/** `changed` の位置だけが違う、同じ大きさのファイル。 */
function fileOf(bytes: number, changed: number, lastModified = 1) {
    const content = new Uint8Array(bytes);
    content[changed] = 1;
    return new File([content], "a.db", { lastModified });
}

async function marksOf(file: File) {
    const fingerprint = await fingerprintOf(file);
    const { size: bytes, lastModified: modifiedAt } = file;
    return { fingerprint, revision: revisionOf({ bytes, fingerprint, modifiedAt }) };
}

describe("ファイルの印", () => {
    it("64MB までは、どこが違っても別の印になり、更新時刻には左右されない", async () => {
        const first = await marksOf(fileOf(MB, 100_000));
        const revised = await marksOf(fileOf(MB, 100_001));
        expect(revised.fingerprint).not.toBe(first.fingerprint);
        await expect(marksOf(fileOf(MB, 100_000, 2))).resolves.toEqual(first);
    });

    it("それより大きければ全体を読まず、更新時刻で中身の違いを疑う", async () => {
        const first = await marksOf(fileOf(65 * MB, 100_000));
        const revised = await marksOf(fileOf(65 * MB, 100_001, 2));
        expect(revised.fingerprint).toBe(first.fingerprint);
        expect(revised.revision).not.toBe(first.revision);
        const ends = await marksOf(fileOf(65 * MB, 65 * MB - 1));
        expect(ends.fingerprint).not.toBe(first.fingerprint);
    });
});
