import { describe, expect, it } from "vitest";
import { elapsedTime, estimatedTime } from "./time";

describe("estimatedTime", () => {
    it.each([
        [null, "時間は分からない"],
        [3, "約 10 秒"],
        [48, "約 50 秒"],
        [55, "約 1 分"],
        [61, "約 2 分"],
        [59 * 60 + 1, "約 1 時間"],
        [80 * 60, "約 1.5 時間"],
    ])("%s 秒の見込みを、短く言い過ぎずに書く", (seconds, text) => {
        expect(estimatedTime(seconds)).toBe(text);
    });
});

describe("elapsedTime", () => {
    it.each([
        [0.2, "1秒"],
        [59.6, "1分0秒"],
        [133, "2分13秒"],
        [3600 + 5 * 60 + 40, "1時間5分"],
    ])("%s 秒は %s", (seconds, text) => {
        expect(elapsedTime(seconds)).toBe(text);
    });
});
