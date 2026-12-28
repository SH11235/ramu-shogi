import { expect, it } from "vitest";
import { hasNotice } from "./notice";

it("中央の暗い案内と白い文字を検出し、帯だけ・暗色盤・単独の升では警告しない", () => {
    const cells = new Float32Array(81 * 3072).fill(0.7);
    expect(hasNotice(cells)).toBe(false);
    for (let row = 4; row <= 5; row++) {
        for (let col = 1; col <= 7; col++) {
            const p = (row * 9 + col) * 3072;
            cells.fill(0.32, p, p + 3072);
        }
    }
    expect(hasNotice(cells)).toBe(false);
    for (let i = 37; i < 44; i++)
        for (let k = 0; k < 3; k++) {
            const j = i * 3072 + k * 1024;
            cells.fill(0.9, j + 64, j + 160);
        }
    expect(hasNotice(cells)).toBe(true);
    cells.fill(0.28);
    expect(hasNotice(cells)).toBe(false);
    cells.fill(0.8);
    cells.fill(0.2, 40 * 3072, 41 * 3072);
    expect(hasNotice(cells)).toBe(false);
});
