import { parseStudySfen } from "@shogi/app-core";
import { expect, it } from "vitest";
import { stampOffset } from "./stampOffset";

const offsetOf = (board: string) => stampOffset(parseStudySfen(`${board} w - 1`).board);

it("中央が空いていれば中央に押す", () => {
    expect(offsetOf("8k/8G/9/9/9/9/9/9/9")).toEqual({ x: 0, y: 0 });
});

it("中央に駒があれば、空いた側へ寄せる", () => {
    const { x, y } = offsetOf("8k/8G/9/9/5G3/9/9/9/9");
    expect(Math.abs(1 - x) > 2 || Math.abs(y) > 1.8).toBe(true);
});
