import { describe, expect, it } from "vitest";
import { shortenNameToFit } from "./shortenName";

const widthOf = (text: string) => [...text].reduce((sum, char) => sum + (char <= "~" ? 1 : 2), 0);

describe("shortenNameToFit", () => {
    const within = (width: number) => (text: string) => widthOf(text) <= width;

    it.each([
        ["半角", "tatara_halfkp_256x2-32-32_dual-label_epoch", "0400_final", "0800_final"],
        [
            "全角",
            "入玉の行を付け直した教師で追加学習した評価関数の途中経過",
            "四百回目",
            "八百回目",
        ],
    ])("%s の長い名前は、入るだけ残して中ほどを省き、末尾の違いを見せる", (_, prefix, a, b) => {
        const names = [a, b].map((tail) => shortenNameToFit(prefix + tail, within(40)));
        expect(names[0]).not.toBe(names[1]);
        for (const name of names) {
            expect(name.startsWith(prefix.slice(0, 3))).toBe(true);
            // 1 文字足すと入らなくなるまで残す。
            expect(widthOf(name)).toBeLessThanOrEqual(40);
            expect(widthOf(name)).toBeGreaterThan(36);
        }
        expect(names[0].endsWith(a)).toBe(true);
    });

    it("入る名前は変えず、何も入らなくても両端の字は残す", () => {
        expect(shortenNameToFit("short", within(5))).toBe("short");
        expect(shortenNameToFit("abcdefgh", within(0))).toBe("a…h");
    });
});
