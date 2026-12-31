import { describe, expect, it } from "vitest";
import { fitBoardWidth } from "./useFitBoardWidth";

// 390×664 の観戦の単局: 盤の欄の上端 81px、盤の下の行 (棋譜の帯・操作・手送り) 134px。
const VIEWER = {
    screenHeight: 664,
    boardTop: 81,
    belowBoard: 134,
    minCellSize: 20,
    preferredCellSize: 27,
};
const sectionHeight = (cell: number) => 2 * (0.8 * cell + 10) + 9 * cell + 22;

describe("fitBoardWidth", () => {
    it("85svh - 222px で下の行まで収まる画面は、その幅のまま", () => {
        expect(fitBoardWidth(VIEWER)).toBeCloseTo(342.4);
    });

    it("盤の上に案内や時計の行がある画面では、下の行まで入るマスの刻みに絞る", () => {
        const width = fitBoardWidth({ ...VIEWER, boardTop: 187 });
        expect(width).not.toBeNull();
        const cell = ((width ?? 0) - 33) / 9;
        expect(Number.isInteger(cell)).toBe(true);
        expect(187 + sectionHeight(cell) + 134).toBeLessThanOrEqual(664);
        expect(187 + sectionHeight(cell + 1) + 134).toBeGreaterThan(664);
    });

    it("低い画面でも、下の行まで入るなら読める大きさのマスまで広げる", () => {
        const low = { ...VIEWER, screenHeight: 553, belowBoard: 128 };
        expect(fitBoardWidth(low)).toBe(27 * 9 + 33);
        expect(fitBoardWidth({ ...low, boardTop: 95 })).toBe(27 * 9 + 33);
        expect(fitBoardWidth({ ...low, boardTop: 105 })).toBe(26 * 9 + 33);
    });

    it("どれだけ低い画面でも、マスは最小の大きさを下回らない", () => {
        expect(fitBoardWidth({ ...VIEWER, screenHeight: 400 })).toBe(20 * 9 + 33);
    });

    it("画面の高さを測れないときは決めない", () => {
        expect(fitBoardWidth({ ...VIEWER, screenHeight: 0 })).toBeNull();
        expect(fitBoardWidth({ ...VIEWER, screenHeight: Number.NaN })).toBeNull();
    });
});
