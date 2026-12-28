import { textWidth } from "@shogi/ui/components/book/textWidth";
import { expect, it } from "vitest";
import { placeRow } from "./placeRow";

it.each([
    // 値の左に 1 段で入る。
    [80, "2六歩", "+44", { small: false, wraps: false, value: "beside" }],
    [80, "2六歩", "+1234", { small: true, wraps: false, value: "beside" }],
    // 入らなければ、値を下の段に置く。
    [80, "5八金左上", "+44", { small: false, wraps: false, value: "below" }],
    [80, "2六歩", "+31993", { small: false, wraps: false, value: "below" }],
    [80, "3三桂右不成", null, { small: true, wraps: false, value: "below" }],
    [108, "2二角不成", "+31993", { small: false, wraps: false, value: "below" }],
    // 名前だけで 2 段になる手と、80 より狭い列には、値を書かない。
    [80, "3二銀左上不成", "+44", { small: true, wraps: true, value: null }],
    [79, "2六歩", "+44", { small: false, wraps: false, value: null }],
    [72, "3三桂右不成", "", { small: true, wraps: true, value: null }],
] as const)("幅 %i の「%s」と値 %s は %o", (width, name, value, place) => {
    expect(placeRow({ width, name, value })).toMatchObject(place);
});

it.each([
    [80, "2六歩", "+44", "row"],
    [127, "2六歩", "+44", "row"],
    [128, "2六歩", "+44", "name"],
    [128, "2六歩", "+31993", "row"],
    [128, "2二角不成", "+31993", null],
    [72, "3三桂右不成", "", null],
] as const)("幅 %i の「%s」と値 %s で、補足は %s に置く", (width, name, value, tag) => {
    expect(placeRow({ width, name, value, tag: "定跡の局面" }).tag).toBe(tag);
});

it("どの幅でも、どの段の字も列に収まる", () => {
    const names = ["2六歩", "同歩成", "5八金左上", "2二角不成", "3三桂右不成"];
    const values = ["", null, "0", "+44", "-1234", "+31993"];
    const tags = [undefined, "棋譜の手", "定跡の局面", "In book", "Repetition"];
    for (let width = 72; width <= 160; width++) {
        for (const name of names) {
            for (const value of values) {
                for (const tag of tags) {
                    const place = placeRow({ width, name, value, tag });
                    const rank = place.rank ? { near: 22, apart: 24 }[place.rank] : 0;
                    // 右の線と左右の余白を除いた幅。
                    const line = width - 9 - rank;
                    const digits = value === null ? 12 : value.length * 7.2;
                    const said = textWidth(name, place.small ? 12 : 14) / (place.wraps ? 2 : 1);
                    const beside = place.value === "beside" ? 2 + digits : 0;
                    const under = textWidth(tag ?? "", 12) + (place.tag === "name" ? beside : 0);
                    const widest = Math.max(said + beside, digits, place.tag ? under : 0);
                    expect
                        .soft(widest, `${width} ${name} ${value} ${tag}`)
                        .toBeLessThanOrEqual(line);
                }
            }
        }
    }
});
