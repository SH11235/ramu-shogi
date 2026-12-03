import { describe, expect, it } from "vitest";
import {
    formatRshogiEventLabel,
    formatRshogiTimeControl,
    rshogiEventRepeatsVenueAndClock,
} from "./rshogi-csa-time-control";

describe("formatRshogiTimeControl", () => {
    it("加算・秒読み・切れ負けを書き分ける", () => {
        expect(
            formatRshogiTimeControl({
                kind: "fischer",
                mainSeconds: 300,
                byoyomiSeconds: 0,
                incrementSeconds: 10,
            }),
        ).toBe("5分 + 1手10秒加算");
        expect(
            formatRshogiTimeControl({ kind: "countdown", mainSeconds: 600, byoyomiSeconds: 30 }),
        ).toBe("10分 + 秒読み30秒");
        expect(
            formatRshogiTimeControl({ kind: "countdown", mainSeconds: 300, byoyomiSeconds: 0 }),
        ).toBe("5分 (切れ負け)");
    });

    it("分に満たない端数と秒未満の秒読みを出す", () => {
        expect(
            formatRshogiTimeControl({
                kind: "countdown_msec",
                mainSeconds: 90,
                byoyomiSeconds: 0,
                byoyomiMilliseconds: 500,
            }),
        ).toBe("1分30秒 + 秒読み0.5秒");
        expect(
            formatRshogiTimeControl({ kind: "countdown", mainSeconds: 10, byoyomiSeconds: 1 }),
        ).toBe("10秒 + 秒読み1秒");
    });

    it("持ち時間が 0 なら 1 手あたりの時間だけを書く", () => {
        expect(
            formatRshogiTimeControl({ kind: "countdown", mainSeconds: 0, byoyomiSeconds: 30 }),
        ).toBe("1手30秒");
        expect(
            formatRshogiTimeControl({
                kind: "fischer",
                mainSeconds: 0,
                byoyomiSeconds: 0,
                incrementSeconds: 5,
            }),
        ).toBe("1手5秒加算");
    });

    it("ストップウォッチ方式は通常の秒読みと区別できる書き方にする", () => {
        const countdown = formatRshogiTimeControl({
            kind: "countdown",
            mainSeconds: 1800,
            byoyomiSeconds: 60,
        });
        const stopwatch = formatRshogiTimeControl({
            kind: "stopwatch",
            mainSeconds: 1800,
            byoyomiSeconds: 60,
        });
        expect(countdown).toBe("30分 + 秒読み60秒");
        expect(stopwatch).toBe("30分 + 秒読み60秒（ストップウォッチ）");
        expect(stopwatch).not.toBe(countdown);
    });

    it("kind が無くても加算があれば加算として書く", () => {
        expect(
            formatRshogiTimeControl({ mainSeconds: 60, byoyomiSeconds: 0, incrementSeconds: 2 }),
        ).toBe("1分 + 1手2秒加算");
    });
});

describe("formatRshogiEventLabel", () => {
    it("Floodgate のイベント名を持ち時間に直す", () => {
        expect(formatRshogiEventLabel("floodgate-300-10F")).toBe("Floodgate 5分 + 1手10秒加算");
        expect(formatRshogiEventLabel("floodgate-600-10")).toBe("Floodgate 10分 + 秒読み10秒");
    });

    it("対局場所と持ち時間がイベント名の中身を両方伝えているときだけ重複とみなす", () => {
        const fischer = {
            kind: "fischer" as const,
            mainSeconds: 300,
            byoyomiSeconds: 0,
            incrementSeconds: 10,
        };
        expect(rshogiEventRepeatsVenueAndClock("floodgate-300-10F", "wdoor", fischer)).toBe(true);
        // 対局場所が Floodgate でない (upload は「その他」)
        expect(rshogiEventRepeatsVenueAndClock("floodgate-300-10F", "upload", fischer)).toBe(false);
        // 持ち時間が違う・無い
        expect(
            rshogiEventRepeatsVenueAndClock("floodgate-300-10F", "wdoor", {
                ...fischer,
                mainSeconds: 600,
            }),
        ).toBe(false);
        expect(rshogiEventRepeatsVenueAndClock("floodgate-300-10F", "wdoor", undefined)).toBe(
            false,
        );
        expect(rshogiEventRepeatsVenueAndClock("WCSC36", "wdoor", fischer)).toBe(false);
    });

    it("それ以外のイベント名はそのまま返す", () => {
        expect(formatRshogiEventLabel("WCSC36")).toBe("WCSC36");
        expect(formatRshogiEventLabel("floodgate-300")).toBe("floodgate-300");
    });
});
